// User templates: a crew member saves a copy of their deck as a template, either public (listed in the
// community gallery) or private-link (only reachable through its share link /?template=<id>).
//
// Stored in SQLite (libs/db.js → user_templates). The deck JSON keeps the speaker notes and keeps media
// URLs as they are (they point at the source deck's /media/<token>/ folder). Each template has a random
// delete key (only its hash is stored); the crew of the source deck can delete it too.
import { getDb } from '../libs/db.js';
import { newId, newEditKey, hashKey, safeEqual } from './tokens.js';
import { normalizeDeck } from './deckModel.js';

export const TEMPLATE_CATEGORIES = ['Business', 'Education', 'Events', 'Marketing', 'Tech', 'Personal', 'Creative', 'Worship', 'Other'];
// Max size of one template's deck JSON (bytes). Media should be uploaded, not inlined as data URLs.
export const MAX_TEMPLATE_BYTES = Number(process.env.MAX_TEMPLATE_KB || 2048) * 1024;
// Max templates one deck may save (keeps a single deck from flooding the table).
export const MAX_TEMPLATES_PER_DECK = Number(process.env.MAX_TEMPLATES_PER_DECK || 50);
// The list endpoint inlines the first slide for thumbnails only when it is small.
const PREVIEW_MAX_BYTES = 120 * 1024;

const fail = (status, message) => Object.assign(new Error(message), { status });

// Plain single-line text: no control characters, no markup brackets, collapsed whitespace, capped length.
export function cleanText(s, max) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function cleanCategory(c) {
  const v = String(c ?? '').trim().toLowerCase();
  return TEMPLATE_CATEGORIES.find((x) => x.toLowerCase() === v) || 'Other';
}

function previewOf(deck) {
  const slide = deck?.slides?.find((s) => !s.hidden) || deck?.slides?.[0];
  if (!slide) return null;
  const p = { settings: deck.settings, slide };
  return JSON.stringify(p).length <= PREVIEW_MAX_BYTES ? p : { settings: deck.settings, slide: null };
}

const rowMeta = (r) => ({
  id: r.id,
  name: r.name,
  category: r.category,
  description: r.description,
  author: r.author,
  isPublic: !!r.is_public,
  slides: r.slides,
  createdAt: r.created_at,
});

// Save `deck` as a template. Returns { ...meta, deleteKey } (the delete key is shown once).
export function createUserTemplate({ ownerToken, deck, name, category, description, author, isPublic }) {
  const n = cleanText(name, 80);
  if (!n) throw fail(400, 'Template name required');
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) AS n FROM user_templates WHERE owner_token = ?').get(ownerToken).n;
  if (count >= MAX_TEMPLATES_PER_DECK) throw fail(429, `This deck already saved ${MAX_TEMPLATES_PER_DECK} templates. Delete some first.`);
  const copy = normalizeDeck(structuredClone(deck));
  const data = JSON.stringify(copy);
  if (Buffer.byteLength(data) > MAX_TEMPLATE_BYTES) throw fail(413, `Deck too large for a template (max ${Math.round(MAX_TEMPLATE_BYTES / 1024)} KB). Upload images as media instead of pasting them.`);
  const id = newId();
  const deleteKey = newEditKey();
  const row = {
    id, name: n, category: cleanCategory(category), description: cleanText(description, 300), author: cleanText(author, 60),
    is_public: isPublic ? 1 : 0, slides: copy.slides.length, created_at: Date.now(),
  };
  db.prepare('INSERT INTO user_templates (id, name, category, description, author, is_public, slides, data, owner_token, delete_key_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(row.id, row.name, row.category, row.description, row.author, row.is_public, row.slides, data, ownerToken, hashKey(deleteKey), row.created_at);
  return { ...rowMeta(row), deleteKey };
}

// Public community list. q searches name/description/author; category filters (case-insensitive).
export function listCommunityTemplates({ q = '', category = '', page = 1, limit = 24 } = {}) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 24));
  const pg = Math.max(1, Math.floor(Number(page) || 1));
  const where = ['is_public = 1'];
  const args = [];
  const query = cleanText(q, 80);
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\')");
    args.push(like, like, like);
  }
  if (category && String(category).toLowerCase() !== 'all') { where.push('category = ?'); args.push(cleanCategory(category)); }
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM user_templates WHERE ${where.join(' AND ')}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM user_templates WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, lim, (pg - 1) * lim);
  return {
    items: rows.map((r) => ({ ...rowMeta(r), preview: previewOf(JSON.parse(r.data)) })),
    total, page: pg, limit: lim, pages: Math.max(1, Math.ceil(total / lim)),
  };
}

// Templates saved from one deck (crew view, includes private-link ones).
export function listDeckTemplates(ownerToken) {
  return getDb().prepare('SELECT * FROM user_templates WHERE owner_token = ? ORDER BY created_at DESC').all(ownerToken).map(rowMeta);
}

function rowById(id) {
  if (typeof id !== 'string' || !/^[a-z0-9]{6,32}$/.test(id)) return null;
  return getDb().prepare('SELECT * FROM user_templates WHERE id = ?').get(id) || null;
}

// One template (public or private-link), with its full deck. null when unknown.
export function getUserTemplate(id, { withDeck = true } = {}) {
  const r = rowById(id);
  if (!r) return null;
  const deck = JSON.parse(r.data);
  return { ...rowMeta(r), preview: previewOf(deck), ...(withDeck ? { deck } : {}) };
}

// Deck JSON of a template for deckFromTemplate(). null when unknown.
export function userTemplateDeck(id) {
  const r = rowById(id);
  return r ? JSON.parse(r.data) : null;
}

export const templateOwner = (id) => rowById(id)?.owner_token || null;

export function checkDeleteKey(id, key) {
  const r = rowById(id);
  return !!(r && key && safeEqual(hashKey(String(key)), r.delete_key_hash));
}

export function deleteUserTemplate(id) {
  return getDb().prepare('DELETE FROM user_templates WHERE id = ?').run(id).changes > 0;
}

// Admin moderation list: every template (public and private-link), newest first. q searches
// name/description/author/owner deck; visibility = 'all' | 'public' | 'private'.
export function listAllTemplates({ q = '', visibility = 'all', page = 1, limit = 20 } = {}) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 20));
  const pg = Math.max(1, Math.floor(Number(page) || 1));
  const where = ['1 = 1'];
  const args = [];
  const query = cleanText(q, 80);
  if (query) {
    const like = `%${query.replace(/[\%_]/g, (c) => `\${c}`)}%`;
    where.push("(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\' OR owner_token LIKE ? ESCAPE '\\')");
    args.push(like, like, like, like);
  }
  if (visibility === 'public') where.push('is_public = 1');
  if (visibility === 'private') where.push('is_public = 0');
  const db = getDb();
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM user_templates WHERE ${w}`).get(...args).n;
  const rows = db.prepare(`SELECT id, name, category, description, author, is_public, slides, created_at, owner_token, length(data) AS size
    FROM user_templates WHERE ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, lim, (pg - 1) * lim);
  return {
    items: rows.map((r) => ({ ...rowMeta(r), ownerToken: r.owner_token, size: r.size })),
    total, page: pg, limit: lim, pages: Math.max(1, Math.ceil(total / lim)),
  };
}
