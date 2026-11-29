// Deck persistence + in-memory cache. All deck reads/writes go through here.
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../libs/db.js';
import { config } from '../libs/config.js';
import { newToken, newEditKey, newPin, hashKey, safeEqual, isValidToken } from './tokens.js';
import { newDeck, normalizeDeck } from './deckModel.js';

const cache = new Map(); // token -> { deck, version, meta }

export function createDeck(init = {}) {
  const token = newToken();
  const editKey = newEditKey();
  const pin = newPin();
  const deck = init.deck ? normalizeDeck(init.deck) : newDeck(init);
  if (init.title) deck.title = init.title;
  const now = Date.now();
  getDb().prepare('INSERT INTO decks (token, edit_key_hash, pin, title, data, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(token, hashKey(editKey), pin, deck.title, JSON.stringify(deck), 1, now, now);
  cache.set(token, { deck, version: 1, pin, editKeyHash: hashKey(editKey), createdAt: now, updatedAt: now });
  return { token, editKey, pin, deck, version: 1 };
}

function load(token) {
  if (!isValidToken(token)) return null;
  if (cache.has(token)) return cache.get(token);
  const row = getDb().prepare('SELECT * FROM decks WHERE token = ?').get(token);
  if (!row) return null;
  const entry = { deck: normalizeDeck(JSON.parse(row.data)), version: row.version, pin: row.pin, editKeyHash: row.edit_key_hash, createdAt: row.created_at, updatedAt: row.updated_at };
  cache.set(token, entry);
  return entry;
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

export function upsertSlide(token, slide, { temp = false } = {}) {
  return updateDeck(token, (d) => {
    const list = temp ? d.tempSlides : d.slides;
    const i = list.findIndex((s) => s.id === slide.id);
    if (i >= 0) list[i] = slide; else list.push(slide);
  });
}

export function deleteDeck(token) {
  getDb().prepare('DELETE FROM decks WHERE token = ?').run(token);
  getDb().prepare('DELETE FROM live_state WHERE token = ?').run(token);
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

export function countDecks() { return getDb().prepare('SELECT COUNT(*) AS n FROM decks').get().n; }

export function _resetCache() { cache.clear(); }
