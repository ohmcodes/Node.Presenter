// Tiny in-memory rate limiters (one process, no dependency). Two kinds:
//
//   Credential lockout (PIN / edit key guessing), per (deck token, client IP):
//     authLocked(token, ip)   → ms left on the lockout, 0 when not locked
//     authFailed(token, ip)   → count one wrong PIN/key; 10 failures lock the pair for 15 minutes
//
//   Fixed-window counters (e.g. deck creation per IP): new WindowLimiter({ max, windowMs }).hit(key)
//
// State is process-local and lost on restart, which is fine for abuse throttling. Maps are swept
// periodically and capped so a flood of distinct IPs can't grow them without bound.
import crypto from 'node:crypto';
import { config } from './config.js';

export const AUTH_MAX_FAILS = 10;
export const AUTH_LOCK_MS = 15 * 60 * 1000;
const MAX_ENTRIES = 50_000;

const fails = new Map(); // `${token}|${ip}` -> { n, first, until }
const authKey = (token, ip) => `${token}|${ip || '?'}`;

function capMap(map) {
  // Maps iterate in insertion order: drop the oldest entries first.
  while (map.size > MAX_ENTRIES) map.delete(map.keys().next().value);
}

export function authLocked(token, ip, now = Date.now()) {
  const e = fails.get(authKey(token, ip));
  if (!e?.until) return 0;
  if (e.until <= now) { fails.delete(authKey(token, ip)); return 0; }
  return e.until - now;
}

// Count a wrong PIN / edit key. Failures older than the lock window are forgotten.
// Returns { locked, fails, retryAfterMs }.
export function authFailed(token, ip, now = Date.now()) {
  const k = authKey(token, ip);
  let e = fails.get(k);
  if (!e || (!e.until && now - e.first > AUTH_LOCK_MS) || (e.until && e.until <= now)) e = { n: 0, first: now, until: 0 };
  e.n += 1;
  if (e.n >= AUTH_MAX_FAILS && !e.until) e.until = now + AUTH_LOCK_MS;
  fails.delete(k); fails.set(k, e); // refresh insertion order for capMap
  capMap(fails);
  return { locked: !!e.until, fails: e.n, retryAfterMs: e.until ? e.until - now : 0 };
}

export function _resetAuthFailures() { fails.clear(); }

// ---- Crew blocks (crew:kick with block) -------------------------------------------------------
// The crew can refuse joins from one (deck token, client IP) for a while. Entries are opaque to
// clients: they see a hash id, the blocked person's name and role, and the expiry, never the IP.
export const BLOCK_MAX_MINUTES = 7 * 24 * 60;
const blocks = new Map(); // `${token}|${ip}` -> { id, token, name, role, until }
const blockId = (token, ip) => crypto.createHash('sha256').update(`${token}|${ip || '?'}`).digest('hex').slice(0, 16);

export function blockJoin(token, ip, { minutes = 60, name = '', role = '' } = {}, now = Date.now()) {
  const min = Math.max(1, Math.min(BLOCK_MAX_MINUTES, Math.round(Number(minutes) || 60)));
  const e = { id: blockId(token, ip), token, name: String(name || '').slice(0, 40), role: String(role || ''), until: now + min * 60e3 };
  const k = authKey(token, ip);
  blocks.delete(k); blocks.set(k, e);
  capMap(blocks);
  return e;
}

// ms left on a block of this (token, ip), 0 when not blocked.
export function joinBlocked(token, ip, now = Date.now()) {
  const k = authKey(token, ip);
  const e = blocks.get(k);
  if (!e) return 0;
  if (e.until <= now) { blocks.delete(k); return 0; }
  return e.until - now;
}

export function listBlocks(token, now = Date.now()) {
  const out = [];
  for (const [k, e] of blocks) {
    if (e.until <= now) { blocks.delete(k); continue; }
    if (e.token === token) out.push({ id: e.id, name: e.name, role: e.role, until: e.until });
  }
  return out.sort((a, b) => a.until - b.until);
}

export function unblock(token, id) {
  for (const [k, e] of blocks) if (e.token === token && e.id === id) { blocks.delete(k); return true; }
  return false;
}

export function _resetBlocks() { blocks.clear(); }

export class WindowLimiter {
  constructor({ max, windowMs }) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }

  // Count one hit for `key`. Returns { ok, remaining, retryAfterMs }.
  hit(key, now = Date.now()) {
    let e = this.hits.get(key);
    if (!e || now - e.start >= this.windowMs) { e = { start: now, n: 0 }; this.hits.delete(key); }
    e.n += 1;
    this.hits.set(key, e);
    capMap(this.hits);
    const ok = e.n <= this.max;
    return { ok, remaining: Math.max(0, this.max - e.n), retryAfterMs: ok ? 0 : e.start + this.windowMs - now };
  }

  sweep(now = Date.now()) { for (const [k, e] of this.hits) if (now - e.start >= this.windowMs) this.hits.delete(k); }
}

// Express middleware: per-IP limit on endpoints that create decks (POST /api/decks, POST /api/import).
// RATE_LIMIT_CREATE_PER_HOUR (default 30, 0 = off); always off when NODE_ENV=test.
const createLimiter = new WindowLimiter({ max: config.rateLimitCreatePerHour, windowMs: 60 * 60 * 1000 });
export function limitCreate(req, res, next) {
  if (process.env.NODE_ENV === 'test' || !(config.rateLimitCreatePerHour > 0)) return next();
  const r = createLimiter.hit(req.ip || '?');
  if (r.ok) return next();
  res.set('Retry-After', String(Math.ceil(r.retryAfterMs / 1000)));
  return res.status(429).json({ error: 'Too many new decks from this address. Try again later.' });
}

// Sweep expired entries every 5 minutes.
const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [k, e] of fails) if ((e.until && e.until <= now) || (!e.until && now - e.first > AUTH_LOCK_MS)) fails.delete(k);
  for (const [k, e] of blocks) if (e.until <= now) blocks.delete(k);
  createLimiter.sweep(now);
}, 5 * 60 * 1000);
sweeper.unref?.();
