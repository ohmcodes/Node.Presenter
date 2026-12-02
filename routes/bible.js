// Scripture REST API (public, read-only; contract §7). Logic lives in functions/bible.js.
//   GET /api/bible/versions                         → [{ id, name, language, offline, online }]
//   GET /api/bible/books?version=                   → [{ id, name, chapters, abbr }]
//   GET /api/bible/passage?version=&ref=John 3:16   → { reference, version, verses: [{ book, chapter, verse, text }] }
//   GET /api/bible/search?version=&q=&limit=        → { version, query, total, results } (offline / bank versions)
//   POST /api/decks/:token/scripture                 (crew) body { text, version?, ref?, save? = true }
//        → { version, reference, verses, saved: { added, updated } | null }  Parses typed/pasted verse text and stores it in the
//        scripture bank (functions/scriptureBank.js). save:false only parses. 400 when it can't be understood.
// Per-IP limit: RATE_LIMIT_BIBLE_PER_MIN (default 60, 0 = off). Off when NODE_ENV=test unless set explicitly.
import { Router } from 'express';
import { listVersions, listBooks, getPassage, searchBible, ensureCatalog } from '../functions/bible.js';
import { parseScripture, addToBank } from '../functions/scriptureBank.js';
import { deckParam, requireAccess } from '../libs/auth.js';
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

router.get('/api/bible/versions', async (req, res) => { await ensureCatalog(); res.json(listVersions()); });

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

router.get('/api/bible/search', limitBible, async (req, res) => {
  try {
    res.json(await searchBible({ version: String(req.query.version || 'kjv'), q: String(req.query.q || ''), limit: req.query.limit }));
  } catch (e) { send(res, e); }
});

router.post('/api/decks/:token/scripture', deckParam, requireAccess('crew'), limitBible, (req, res) => {
  try {
    const b = req.body || {};
    const r = parseScripture(b.text, { version: b.version, ref: b.ref });
    if (!r.version && b.save !== false) throw Object.assign(new Error('Which Bible version is this? Choose one (for example NIV).'), { status: 400 });
    const saved = b.save === false ? null : addToBank({ version: r.version, bookId: r.parsed.book.id, verses: r.verses });
    res.status(saved ? 201 : 200).json({ version: r.version, book: r.parsed.book.id, reference: r.reference, verses: r.verses, saved });
  } catch (e) { send(res, e); }
});
