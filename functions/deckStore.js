// Deck persistence + in-memory cache. All deck reads/writes go through here.
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../libs/db.js';
import { config } from '../libs/config.js';
import { newToken, newEditKey, newPin, hashKey, safeEqual, isValidToken } from './tokens.js';
import { newDeck, normalizeDeck } from './deckModel.js';

// token -> { deck, version, meta }. A small LRU: Map keeps insertion order, a hit moves the entry to the
// end and the oldest entries are dropped past CACHE_MAX (they reload from SQLite on the next read).
const cache = new Map();
export const CACHE_MAX = 500;
function remember(token, entry) {
  cache.delete(token);
  cache.set(token, entry);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return entry;
}

export function createDeck(init = {}) {
  const token = newToken();
  const editKey = newEditKey();
  const pin = newPin();
  const deck = init.deck ? normalizeDeck(init.deck) : newDeck(init);
  if (init.title) deck.title = init.title;
  const now = Date.now();
  getDb().prepare('INSERT INTO decks (token, edit_key_hash, pin, title, data, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(token, hashKey(editKey), pin, deck.title, JSON.stringify(deck), 1, now, now);
  remember(token, { deck, version: 1, pin, editKeyHash: hashKey(editKey), createdAt: now, updatedAt: now });
  return { token, editKey, pin, deck, version: 1 };
}

function load(token) {
  if (!isValidToken(token)) return null;
  if (cache.has(token)) return remember(token, cache.get(token));
  const row = getDb().prepare('SELECT * FROM decks WHERE token = ?').get(token);
  if (!row) return null;
  const entry = { deck: normalizeDeck(JSON.parse(row.data)), version: row.version, pin: row.pin, editKeyHash: row.edit_key_hash, createdAt: row.created_at, updatedAt: row.updated_at };
  return remember(token, entry);
}

export const exists = (token) => !!load(token);
export function getDeck(token) { const e = load(token); return e ? { deck: e.deck, version: e.version } : null; }
export function getMeta(token) { const e = load(token); return e ? { pin: e.pin, createdAt: e.createdAt, updatedAt: e.updatedAt, version: e.version, title: e.deck.title } : null; }

export function saveDeck(token, deck) {
  const e = load(token);
  if (!e) throw Object.assign(new Error('Deck not found'), { status: 404 });
  e.deck = normalizeDeck(deck);
  e.version += 1;
  e.updatedAt = Date.now();
  getDb().prepare('UPDATE decks SET data = ?, title = ?, version = ?, updated_at = ? WHERE token = ?')
    .run(JSON.stringify(e.deck), e.deck.title, e.version, e.updatedAt, token);
  return { deck: e.deck, version: e.version };
}

// Apply a mutator fn(deck) and persist. Returns the saved deck.
export function updateDeck(token, mutator) {
  const e = load(token);
  if (!e) throw Object.assign(new Error('Deck not found'), { status: 404 });
  const copy = structuredClone(e.deck);
  const res = mutator(copy) ?? copy;
  return saveDeck(token, res);
}

// Upsert one slide (the per-keystroke editing path). Mutates the cached deck in place instead of
// cloning it, then persists. `slide` must already be normalized. Returns { deck, version, prev }
// where prev is the slide it replaced (null for a new slide).
export function upsertSlide(token, slide, { temp = false } = {}) {
  const e = load(token);
  if (!e) throw Object.assign(new Error('Deck not found'), { status: 404 });
  const list = temp ? e.deck.tempSlides : e.deck.slides;
  const i = list.findIndex((s) => s.id === slide.id);
  const prev = i >= 0 ? list[i] : null;
  if (i >= 0) list[i] = slide; else list.push(slide);
  e.version += 1;
  e.updatedAt = Date.now();
  getDb().prepare('UPDATE decks SET data = ?, version = ?, updated_at = ? WHERE token = ?')
    .run(JSON.stringify(e.deck), e.version, e.updatedAt, token);
  return { deck: e.deck, version: e.version, prev };
}

export function deleteDeck(token) {
  getDb().prepare('DELETE FROM decks WHERE token = ?').run(token);
  getDb().prepare('DELETE FROM live_state WHERE token = ?').run(token);
  getDb().prepare('DELETE FROM slide_views WHERE token = ?').run(token);
  cache.delete(token);
  fs.rmSync(mediaDir(token), { recursive: true, force: true });
}

export function checkEditKey(token, key) {
  const e = load(token);
  return !!(e && key && safeEqual(e.editKeyHash, hashKey(key)));
}
export function checkPin(token, pin) {
  const e = load(token);
  return !!(e && pin && safeEqual(e.pin, String(pin)));
}

export function mediaDir(token) { return path.join(config.dataDir, 'media', token); }

// Tokens of decks idle for more than `days`: not edited and no live-state change (navigation) since.
export function staleDeckTokens(days, now = Date.now()) {
  if (!(days > 0)) return [];
  const cutoff = now - days * 86400e3;
  return getDb().prepare(`SELECT d.token FROM decks d LEFT JOIN live_state l ON l.token = d.token
    WHERE d.updated_at < ? AND (l.updated_at IS NULL OR l.updated_at < ?)`).all(cutoff, cutoff).map((r) => r.token);
}

export function countDecks() { return getDb().prepare('SELECT COUNT(*) AS n FROM decks').get().n; }

export function _resetCache() { cache.clear(); }
