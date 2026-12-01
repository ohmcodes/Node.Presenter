// Template catalogue for the gallery (themes, backgrounds, layouts, temp slides, text styles, graphics, fonts,
// demos, blank) plus user templates (save a deck as a template, community list, share link, delete).
import { Router } from 'express';
import { listTemplates } from '../functions/templates.js';
import {
  createUserTemplate, listCommunityTemplates, listDeckTemplates, getUserTemplate, templateOwner, checkDeleteKey, deleteUserTemplate,
} from '../functions/userTemplates.js';
import { getDeck } from '../functions/deckStore.js';
import { deckParam, requireAccess, checkCreds, credsFromReq, tooMany } from '../libs/auth.js';
import { WindowLimiter } from '../libs/ratelimit.js';

export const router = Router();
router.get('/api/templates', (req, res) => { res.set('Cache-Control', 'public, max-age=300'); res.json(listTemplates()); });

// Per-IP limit on saving templates: RATE_LIMIT_TEMPLATES_PER_HOUR (default 20, 0 = off). Off when
// NODE_ENV=test unless the variable is set explicitly.
const templateLimiter = new WindowLimiter({ max: Number(process.env.RATE_LIMIT_TEMPLATES_PER_HOUR ?? 20), windowMs: 60 * 60 * 1000 });
setInterval(() => templateLimiter.sweep(), 5 * 60 * 1000).unref?.();
function limitTemplates(req, res, next) {
  const max = Number(process.env.RATE_LIMIT_TEMPLATES_PER_HOUR ?? 20);
  if (!(max > 0) || (process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_TEMPLATES_PER_HOUR == null)) return next();
  templateLimiter.max = max;
  const r = templateLimiter.hit(req.ip || '?');
  if (r.ok) return next();
  res.set('Retry-After', String(Math.ceil(r.retryAfterMs / 1000)));
  return res.status(429).json({ error: 'Too many templates saved from this address. Try again later.' });
}

// Save the deck (as stored on the server) as a template. Crew only.
// Body: { name, category?, description?, author?, public?: bool } → 201 { id, ..., deleteKey, shareUrl }
router.post('/api/decks/:token/templates', deckParam, requireAccess('crew'), limitTemplates, (req, res) => {
  const b = req.body || {};
  const { deck } = getDeck(req.token);
  const t = createUserTemplate({ ownerToken: req.token, deck, name: b.name, category: b.category, description: b.description, author: b.author, isPublic: b.public === true || b.public === 'true' });
  res.status(201).json({ ...t, shareUrl: `/?template=${t.id}` });
});

// Templates saved from this deck (public and private-link). Crew only.
router.get('/api/decks/:token/templates', deckParam, requireAccess('crew'), (req, res) => {
  res.json({ items: listDeckTemplates(req.token) });
});

// Public community gallery: ?q=&category=&page=&limit=
router.get('/api/templates/community', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json(listCommunityTemplates({ q: req.query.q, category: req.query.category, page: req.query.page, limit: req.query.limit }));
});

// One template by id (public or private-link): metadata, first-slide preview and the deck.
router.get('/api/templates/user/:id', (req, res) => {
  const t = getUserTemplate(req.params.id);
  if (!t) return res.status(404).json({ error: 'Template not found' });
  res.json(t);
});

// Delete: the template's delete key (x-delete-key header or body.deleteKey), or crew access to the deck it
// was saved from (x-edit-key header or the editor cookie of that deck).
router.delete('/api/templates/user/:id', (req, res) => {
  const owner = templateOwner(req.params.id);
  if (!owner) return res.status(404).json({ error: 'Template not found' });
  const dk = req.get('x-delete-key') || req.body?.deleteKey;
  let ok = !!dk && checkDeleteKey(req.params.id, dk);
  if (!ok) {
    const creds = credsFromReq(req, owner);
    if (creds.key) {
      const c = checkCreds(owner, { key: creds.key }, req.ip);
      if (c.locked) return tooMany(res, c.retryAfterMs);
      ok = c.access === 'crew';
    }
  }
  if (!ok) return res.status(403).json({ error: 'Not allowed: use the delete key, or the editor of the deck the template was saved from.' });
  deleteUserTemplate(req.params.id);
  res.json({ ok: true });
});
