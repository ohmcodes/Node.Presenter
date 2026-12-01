// Deck REST API. See docs/API.md.
import { Router } from 'express';
import QRCode from 'qrcode';
import { config } from '../libs/config.js';
import { deckParam, requireAccess, keyCookie, pinCookie } from '../libs/auth.js';
import { createDeck, getDeck, getMeta, saveDeck } from '../functions/deckStore.js';
import { notifyDeckChanged, publicDeck, snapshotFor, stateFor } from '../functions/roomHub.js';
import { removeDeck } from '../functions/admin.js';
import { limitCreate } from '../libs/ratelimit.js';
import { deckFromTemplate } from '../functions/templates.js';
import { slideStats } from '../functions/stats.js';
import { presenceFor } from '../libs/socket.js';

export const router = Router();

export function shareLinks(token, { editKey, pin } = {}) {
  const base = `${config.publicUrl}/${token}`;
  return {
    live: `${base}/live`,
    view: `${base}/view`,
    presenter: pin ? `${base}/presenter?pin=${pin}` : `${base}/presenter`,
    editor: editKey ? `${base}/editor?k=${editKey}` : `${base}/editor`,
  };
}

const cookieOpts = { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 90, secure: config.publicUrl.startsWith('https') };

// Create a deck → { token, editKey, pin, urls }. Body: { title?, template? }
router.post('/api/decks', limitCreate, (req, res) => {
  const { title, template } = req.body || {};
  const init = template ? { deck: deckFromTemplate(template, title) } : { title };
  const { token, editKey, pin } = createDeck(init);
  res.cookie(keyCookie(token), editKey, cookieOpts);
  res.status(201).json({ token, editKey, pin, urls: shareLinks(token, { editKey, pin }) });
});

router.get('/api/decks/:token', deckParam, (req, res) => {
  const { deck, version } = getDeck(req.token);
  res.json({ deck: req.access === 'public' ? publicDeck(deck) : deck, version, access: req.access });
});

router.put('/api/decks/:token', deckParam, requireAccess('crew'), (req, res) => {
  if (!req.body?.deck) return res.status(400).json({ error: 'deck required' });
  const { deck, version } = saveDeck(req.token, req.body.deck);
  notifyDeckChanged(req.token, deck, version);
  res.json({ version });
});

// Owner delete (edit key). removeDeck unloads the live room, deletes the deck, its live state, stats and
// media, and kicks every open screen of the deck (they show "Deck not found" on rejoin).
router.delete('/api/decks/:token', deckParam, requireAccess('crew'), (req, res) => {
  removeDeck(req.token);
  res.clearCookie(keyCookie(req.token));
  res.json({ ok: true });
});

// Light summary for the landing page's "Continue presentation" card and recent list: title, slide count,
// last update, the caller's access level (so the page knows whether it may offer Delete) and the first
// visible slide for a thumbnail (never notes / step notes).
router.get('/api/decks/:token/summary', deckParam, (req, res) => {
  const { deck } = getDeck(req.token);
  const meta = getMeta(req.token);
  const first = deck.slides.find((s) => !s.hidden) || null;
  let slide = null;
  if (first) { const { notes, stepNotes, ...rest } = first; slide = rest; }
  const preview = JSON.stringify(slide || '').length <= 300_000 ? slide : null; // skip huge inline images
  res.set('Cache-Control', 'no-store');
  res.json({ token: req.token, title: deck.title, access: req.access, slides: deck.slides.length, updatedAt: meta.updatedAt, preview: { settings: deck.settings, slide: preview } });
});

router.get('/api/decks/:token/state', deckParam, (req, res) => {
  const s = snapshotFor(req.token); // never loads a room just for a REST read
  res.json(stateFor(req.access, s));
});

// Share info for the editor's Share panel (QR codes as data URLs).
router.get('/api/decks/:token/share', deckParam, requireAccess('crew'), async (req, res) => {
  const meta = getMeta(req.token);
  const urls = shareLinks(req.token, { pin: meta.pin });
  const qr = {};
  for (const [k, u] of Object.entries(urls)) qr[k] = await QRCode.toDataURL(u, { margin: 1, width: 256 });
  res.json({ token: req.token, pin: meta.pin, urls, qr });
});

// Presenter PIN login → sets cookie so the presenter page reconnects without the query string.
router.post('/api/decks/:token/pin', deckParam, (req, res) => {
  if (req.access === 'public') return res.status(403).json({ error: 'Wrong PIN' });
  if (req.body?.pin) res.cookie(pinCookie(req.token), String(req.body.pin), cookieOpts);
  res.json({ ok: true, access: req.access });
});

router.get('/api/decks/:token/stats', deckParam, requireAccess('crew'), (req, res) => {
  res.json({ ...slideStats(req.token, getDeck(req.token).deck), presence: presenceFor(req.token) });
});

router.get('/api/decks/:token/stats.csv', deckParam, requireAccess('crew'), (req, res) => {
  const { slides } = slideStats(req.token, getDeck(req.token).deck);
  const rows = [['slide', 'title', 'temp', 'views', 'total_seconds', 'avg_seconds']];
  for (const s of slides) rows.push([s.index ?? '', s.title, s.temp ? 1 : 0, s.views, (s.totalMs / 1000).toFixed(1), (s.avgMs / 1000).toFixed(1)]);
  res.type('text/csv').attachment(`stagesync-${req.token}-stats.csv`).send(rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'));
});

export { notifyDeckChanged };
