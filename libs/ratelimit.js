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
  createLimiter.sweep(now);
}, 5 * 60 * 1000);
sweeper.unref?.();
