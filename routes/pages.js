// HTML screens. The client reads the token from location.pathname, so pages are plain static files.
//   /                      landing (create / import / templates)
//   /:token/editor         back-crew studio + slide editor (edit key)
//   /:token/presenter      presenter console (PIN or edit key)
//   /:token/view           optional preview/confidence monitor
//   /:token/live           projector / TV program output
import path from 'node:path';
import { Router } from 'express';
import { ROOT, config } from '../libs/config.js';
import { isValidToken } from '../functions/tokens.js';
import { exists, checkEditKey, checkPin } from '../functions/deckStore.js';
import { keyCookie, pinCookie } from '../libs/auth.js';

export const router = Router();
const screen = (name) => path.join(ROOT, 'screens', `${name}.html`);
const cookieOpts = { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 90, secure: config.publicUrl.startsWith('https') };

router.get('/', (req, res) => res.sendFile(screen('landing')));

for (const name of ['editor', 'presenter', 'view', 'live']) {
  router.get(`/:token/${name}`, (req, res) => {
    const { token } = req.params;
    if (!isValidToken(token) || !exists(token)) return res.status(404).sendFile(screen('notfound'));
    // Move secrets out of the address bar into an httpOnly cookie, then redirect to the clean URL.
    if (req.query.k && checkEditKey(token, req.query.k)) { res.cookie(keyCookie(token), String(req.query.k), cookieOpts); return res.redirect(`/${token}/${name}`); }
    if (req.query.pin && checkPin(token, req.query.pin)) { res.cookie(pinCookie(token), String(req.query.pin), cookieOpts); return res.redirect(`/${token}/${name}`); }
    res.sendFile(screen(name));
  });
}
// /:token alone → live output
router.get('/:token', (req, res, next) => (isValidToken(req.params.token) && exists(req.params.token) ? res.redirect(`/${req.params.token}/live`) : next()));
