// HTML screens. The client reads the token from location.pathname, so pages are plain static files.
//   /                      landing (create / import / templates)
//   /admin                 site admin (only when ADMIN_KEY is set)
//   /help                  help / tutorial (static; "help" is never a valid token: tokens are 6-32 chars)
//   /:token/editor         back-crew studio + slide editor (edit key)
//   /:token/presenter      presenter console (PIN or edit key)
//   /:token/view           optional preview/confidence monitor
//   /:token/live           projector / TV program output
import path from 'node:path';
import { Router } from 'express';
import { ROOT, config } from '../libs/config.js';
import { isValidToken } from '../functions/tokens.js';
import { exists } from '../functions/deckStore.js';
import { keyCookie, pinCookie, checkCreds } from '../libs/auth.js';
import { adminEnabled } from '../functions/admin.js';

export const router = Router();
const screen = (name) => path.join(ROOT, 'screens', `${name}.html`);
const cookieOpts = { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 90, secure: config.publicUrl.startsWith('https') };

// Content-Security-Policy for the HTML screens. Scripts only from our origin (every page loads its
// code from /public/js, no inline scripts or inline event handlers). Slides embed user content from
// anywhere, so frames, images and media stay open; pdf.js runs its worker from /vendor (or a blob:).
// Inline styles are needed: the renderer positions every element with style attributes.
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src * data: blob:",
  "media-src * data: blob:",
  "font-src 'self' data:",
  'frame-src *',
  "worker-src 'self' blob:",
  "connect-src 'self' ws: wss: data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

function sendPage(res, name, status = 200) {
  res.set('Content-Security-Policy', PAGE_CSP);
  return res.status(status).sendFile(screen(name));
}

router.get('/', (req, res) => sendPage(res, 'landing'));
// Registered before the /:token routes, so /help is never looked up as a deck.
router.get('/help', (req, res) => sendPage(res, 'help'));
// Admin page: only when ADMIN_KEY is set (otherwise a plain 404, the feature stays invisible). The page
// itself is static; the API (routes/admin.js) checks the key. "admin" is never a token (tokens are 6-32 chars).
router.get('/admin', (req, res) => (adminEnabled() ? sendPage(res, 'admin') : sendPage(res, 'notfound', 404)));

for (const name of ['editor', 'presenter', 'view', 'live']) {
  router.get(`/:token/${name}`, (req, res) => {
    const { token } = req.params;
    if (!isValidToken(token) || !exists(token)) return sendPage(res, 'notfound', 404);
    // Move secrets out of the address bar into an httpOnly cookie, then redirect to the clean URL.
    // Wrong keys/PINs count towards the per-(token, IP) lockout like every other credential check.
    const k = req.query.k ? String(req.query.k) : '';
    const pin = req.query.pin ? String(req.query.pin) : '';
    if (k || pin) {
      const c = checkCreds(token, { key: k, pin }, req.ip);
      if (c.locked) { res.set('Retry-After', String(Math.ceil(c.retryAfterMs / 1000))); return res.status(429).type('text/plain').send('Too many wrong PIN / key attempts. Try again in a few minutes.'); }
      if (c.access === 'crew' && k) { res.cookie(keyCookie(token), k, cookieOpts); return res.redirect(`/${token}/${name}`); }
      if (c.access !== 'public' && pin) { res.cookie(pinCookie(token), pin, cookieOpts); return res.redirect(`/${token}/${name}`); }
    }
    sendPage(res, name);
  });
}
// /:token alone → live output
router.get('/:token', (req, res, next) => (isValidToken(req.params.token) && exists(req.params.token) ? res.redirect(`/${req.params.token}/live`) : next()));
