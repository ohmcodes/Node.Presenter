// Admin (site operator) logic: key check with lockout, deck listing for the /admin page, and the one
// "remove a deck everywhere" routine shared by the owner delete (DELETE /api/decks/:token) and the
// admin delete (DELETE /api/admin/decks/:token).
//
// The admin key comes from ADMIN_KEY. Empty = admin disabled: every admin route answers 404, so the
// feature is invisible unless the operator turns it on. Wrong keys count towards the same per-IP lockout
// as wrong PINs / edit keys (libs/ratelimit.js), under the pseudo-token "admin".
import { getDb } from '../libs/db.js';
import { config } from '../libs/config.js';
import { authLocked, authFailed } from '../libs/ratelimit.js';
import { hashKey, safeEqual, isValidToken } from './tokens.js';
import { deleteDeck, exists } from './deckStore.js';
import { dropRoom, disconnectDeck } from './roomHub.js';

export const ADMIN_COOKIE = 'ss_admin';
const LOCK_TOKEN = 'admin';

export const adminEnabled = () => !!config.adminKey;

// Value stored in the admin cookie: a hash of the key (never the key itself).
export const adminCookieValue = (key) => hashKey(`stagesync-admin:${key}`);

// Check a supplied key (header / login body) or cookie value.
// Returns { ok, status, retryAfterMs }: 404 disabled, 401 nothing supplied, 403 wrong, 429 locked out.
export function checkAdmin({ key, cookie } = {}, ip) {
  if (!adminEnabled()) return { ok: false, status: 404 };
  if (!key && !cookie) return { ok: false, status: 401 };
  const left = authLocked(LOCK_TOKEN, ip);
  if (left) return { ok: false, status: 429, retryAfterMs: left };
  const expected = config.adminKey;
  const ok = key ? safeEqual(hashKey(String(key)), hashKey(expected)) : safeEqual(String(cookie), adminCookieValue(expected));
  if (ok) return { ok: true, status: 200 };
  const r = authFailed(LOCK_TOKEN, ip);
  return r.locked ? { ok: false, status: 429, retryAfterMs: r.retryAfterMs } : { ok: false, status: 403 };
}

// Delete a deck for good and tell everyone: unload its live room (no pending state write), delete the
// row, live state, stats and media, then disconnect every socket of that deck (screens show the
// "Deck not found" message when they try to rejoin). Returns false when the deck did not exist.
export function removeDeck(token) {
  if (!isValidToken(token) || !exists(token)) return false;
  dropRoom(token);
  deleteDeck(token);
  disconnectDeck(token);
  return true;
}

// Admin deck list. q matches title or token. sort: 'updated' (default) | 'created' | 'title' | 'size'.
// viewers(token) → number of connected screens (injected so this module does not import libs/socket.js).
export function listDecks({ q = '', page = 1, limit = 20, sort = 'updated' } = {}, viewers = () => 0) {
  const lim = Math.max(1, Math.min(100, Number(limit) || 20));
  const pg = Math.max(1, Math.floor(Number(page) || 1));
  const where = [];
  const args = [];
  const query = String(q || '').trim().slice(0, 100);
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR token LIKE ? ESCAPE '\\')");
    args.push(like, like);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = { created: 'created_at DESC', title: 'title COLLATE NOCASE ASC', size: 'length(data) DESC' }[sort] || 'updated_at DESC';
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM decks ${w}`).get(...args).n;
  const rows = db.prepare(`SELECT token, title, created_at, updated_at, version, length(data) AS size,
      json_array_length(data, '$.slides') AS slides, json_array_length(data, '$.tempSlides') AS temp_slides
    FROM decks ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, lim, (pg - 1) * lim);
  return {
    items: rows.map((r) => ({
      token: r.token,
      title: r.title,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      version: r.version,
      slides: r.slides ?? 0,
      tempSlides: r.temp_slides ?? 0,
      size: r.size,
      viewers: viewers(r.token) || 0,
    })),
    total, page: pg, limit: lim, pages: Math.max(1, Math.ceil(total / lim)),
  };
}

export function adminStats() {
  const db = getDb();
  return {
    decks: db.prepare('SELECT COUNT(*) AS n FROM decks').get().n,
    templates: db.prepare('SELECT COUNT(*) AS n FROM user_templates').get().n,
    publicTemplates: db.prepare('SELECT COUNT(*) AS n FROM user_templates WHERE is_public = 1').get().n,
  };
}
