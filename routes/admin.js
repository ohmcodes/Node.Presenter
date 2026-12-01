// Admin REST API (site operator). Disabled (404) unless ADMIN_KEY is set. See functions/admin.js.
//   POST   /api/admin/login { key }      → sets the httpOnly admin cookie
//   POST   /api/admin/logout
//   GET    /api/admin/me                 → { ok, stats }
//   GET    /api/admin/decks?q=&page=&limit=&sort=
//   DELETE /api/admin/decks/:token
//   GET    /api/admin/templates?q=&visibility=&page=&limit=
//   DELETE /api/admin/templates/:id
// Auth: header `x-admin-key: <key>` or the cookie from /login. No credentials → 401, wrong → 403,
// too many wrong attempts from one IP → 429 (same lockout as PINs).
import { Router } from 'express';
import { config } from '../libs/config.js';
import { presenceFor } from '../libs/socket.js';
import { ADMIN_COOKIE, adminCookieValue, checkAdmin, adminEnabled, listDecks, removeDeck, adminStats } from '../functions/admin.js';
import { listAllTemplates, deleteUserTemplate, templateOwner } from '../functions/userTemplates.js';
import { tooMany } from '../libs/auth.js';

export const router = Router();

const cookieOpts = () => ({ httpOnly: true, sameSite: 'strict', path: '/', maxAge: 1000 * 60 * 60 * 12, secure: config.publicUrl.startsWith('https') });

const deny = (res, r) => {
  if (r.status === 429) return tooMany(res, r.retryAfterMs);
  if (r.status === 404) return res.status(404).json({ error: 'Not found' });
  return res.status(r.status).json({ error: r.status === 401 ? 'Admin key required' : 'Wrong admin key' });
};

function requireAdmin(req, res, next) {
  const r = checkAdmin({ key: req.get('x-admin-key'), cookie: req.cookies?.[ADMIN_COOKIE] }, req.ip);
  if (!r.ok) return deny(res, r);
  res.set('Cache-Control', 'no-store');
  next();
}

router.post('/api/admin/login', (req, res) => {
  if (!adminEnabled()) return res.status(404).json({ error: 'Not found' });
  const key = String(req.body?.key || '');
  const r = checkAdmin({ key }, req.ip);
  if (!r.ok) return deny(res, r);
  res.cookie(ADMIN_COOKIE, adminCookieValue(config.adminKey), cookieOpts());
  res.json({ ok: true });
});

router.post('/api/admin/logout', (req, res) => {
  if (!adminEnabled()) return res.status(404).json({ error: 'Not found' });
  res.clearCookie(ADMIN_COOKIE, { path: '/' });
  res.json({ ok: true });
});

router.get('/api/admin/me', requireAdmin, (req, res) => res.json({ ok: true, stats: adminStats() }));

router.get('/api/admin/decks', requireAdmin, (req, res) => {
  const { q, page, limit, sort } = req.query;
  res.json(listDecks({ q, page, limit, sort }, (token) => presenceFor(token)?.length || 0));
});

router.delete('/api/admin/decks/:token', requireAdmin, (req, res) => {
  if (!removeDeck(req.params.token)) return res.status(404).json({ error: 'Deck not found' });
  res.json({ ok: true });
});

router.get('/api/admin/templates', requireAdmin, (req, res) => {
  const { q, visibility, page, limit } = req.query;
  res.json(listAllTemplates({ q, visibility, page, limit }));
});

router.delete('/api/admin/templates/:id', requireAdmin, (req, res) => {
  if (!templateOwner(req.params.id)) return res.status(404).json({ error: 'Template not found' });
  deleteUserTemplate(req.params.id);
  res.json({ ok: true });
});
