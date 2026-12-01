// Scripture REST API (public, read-only; contract §7). Logic lives in functions/bible.js.
//   GET /api/bible/versions                         → [{ id, name, language, offline, online }]
//   GET /api/bible/books?version=                   → [{ id, name, chapters, abbr }]
//   GET /api/bible/passage?version=&ref=John 3:16   → { reference, version, verses: [{ book, chapter, verse, text }] }
//   GET /api/bible/search?version=&q=&limit=        → { version, query, total, results } (offline versions only)
// Per-IP limit: RATE_LIMIT_BIBLE_PER_MIN (default 60, 0 = off). Off when NODE_ENV=test unless set explicitly.
import { Router } from 'express';
import { listVersions, listBooks, getPassage, searchBible } from '../functions/bible.js';
import { WindowLimiter } from '../libs/ratelimit.js';

export const router = Router();

const limiter = new WindowLimiter({ max: Number(process.env.RATE_LIMIT_BIBLE_PER_MIN ?? 60), windowMs: 60 * 1000 });
setInterval(() => limiter.sweep(), 5 * 60 * 1000).unref?.();
function limitBible(req, res, next) {
  const max = Number(process.env.RATE_LIMIT_BIBLE_PER_MIN ?? 60);
  if (!(max > 0) || (process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_BIBLE_PER_MIN == null)) return next();
  limiter.max = max;
  const r = limiter.hit(req.ip || '?');
  if (r.ok) return next();
  res.set('Retry-After', String(Math.ceil(r.retryAfterMs / 1000)));
  return res.status(429).json({ error: 'Too many scripture lookups from this address. Try again in a minute.' });
}

const send = (res, err) => res.status(err.status || 500).json({ error: err.message || 'Scripture lookup failed' });

router.get('/api/bible/versions', (req, res) => res.json(listVersions()));

router.get('/api/bible/books', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json(listBooks());
});

router.get('/api/bible/passage', limitBible, async (req, res) => {
  try {
    const out = await getPassage({ version: String(req.query.version || 'kjv'), ref: String(req.query.ref || '') });
    res.set('Cache-Control', 'public, max-age=3600');
    res.json(out);
  } catch (e) { send(res, e); }
});

router.get('/api/bible/search', limitBible, (req, res) => {
  try {
    res.json(searchBible({ version: String(req.query.version || 'kjv'), q: String(req.query.q || ''), limit: req.query.limit }));
  } catch (e) { send(res, e); }
});
