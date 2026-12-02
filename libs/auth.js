// Access levels:
//   'crew'      – editKey: everything (edit deck, studio, overlays, nav)
//   'presenter' – PIN: navigate, timer, read notes/messages, message the crew, and the screen
//                 toggles blackout / freeze / hold (PRESENTER_SET_KEYS)
//   'public'    – read-only program / preview output (/live, /view)
import { checkEditKey, checkPin, exists } from '../functions/deckStore.js';
import { isValidToken } from '../functions/tokens.js';
import { authLocked, authFailed } from './ratelimit.js';

export const keyCookie = (token) => `ss_key_${token}`;
export const pinCookie = (token) => `ss_pin_${token}`;

export function accessFor(token, { key, pin } = {}) {
  if (key && checkEditKey(token, key)) return 'crew';
  if (pin && checkPin(token, pin)) return 'presenter';
  return 'public';
}

// REST credentials: headers, body PIN or the httpOnly cookies. `?k=` is accepted only by the page routes
// (once, to move the key into the cookie), never by the API, so keys don't end up in API access logs.
export function credsFromReq(req, token) {
  return {
    key: req.get('x-edit-key') || req.cookies?.[keyCookie(token)],
    pin: req.get('x-pin') || req.query.pin || req.body?.pin || req.cookies?.[pinCookie(token)],
  };
}

// Check supplied credentials with brute-force protection. Wrong PINs/keys count per (token, ip); after
// AUTH_MAX_FAILS the pair is locked out. Returns { access, locked, retryAfterMs }.
export function checkCreds(token, { key, pin } = {}, ip) {
  const supplied = !!(key || pin);
  if (supplied) {
    const left = authLocked(token, ip);
    if (left) return { access: 'public', locked: true, retryAfterMs: left };
  }
  const keyOk = !!key && checkEditKey(token, key);
  const pinOk = !!pin && checkPin(token, pin);
  let r = null;
  if ((key && !keyOk) || (pin && !pinOk)) r = authFailed(token, ip);
  const access = keyOk ? 'crew' : pinOk ? 'presenter' : 'public';
  return { access, locked: false, failed: !!r, retryAfterMs: 0 };
}

export function tooMany(res, retryAfterMs) {
  res.set('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
  return res.status(429).json({ error: 'Too many wrong PIN / key attempts. Try again in a few minutes.' });
}

// Express middleware: loads req.token / req.access, 404s unknown decks.
export function deckParam(req, res, next) {
  const { token } = req.params;
  if (!isValidToken(token) || !exists(token)) return res.status(404).json({ error: 'Deck not found' });
  req.token = token;
  const c = checkCreds(token, credsFromReq(req, token), req.ip);
  if (c.locked) return tooMany(res, c.retryAfterMs);
  req.access = c.access;
  next();
}

export const requireAccess = (...levels) => (req, res, next) =>
  levels.includes(req.access) ? next() : res.status(403).json({ error: 'Not allowed — open the editor link with its key, or enter the PIN.' });

// studio:set keys a presenter may change. followMode / holdEdits / onAir stay crew-only.
export const PRESENTER_SET_KEYS = ['blackout', 'freeze', 'hold'];

export const can = {
  edit: (a) => a === 'crew',
  studio: (a) => a === 'crew',
  screen: (a) => a === 'crew' || a === 'presenter',
  setKey: (a, key) => a === 'crew' || (a === 'presenter' && PRESENTER_SET_KEYS.includes(key)),
  crewMessage: (a) => a === 'crew' || a === 'presenter',
  nav: (a) => a === 'crew' || a === 'presenter',
  timer: (a) => a === 'crew' || a === 'presenter',
  notes: (a) => a === 'crew' || a === 'presenter',
  tempAdd: (a) => a === 'crew' || a === 'presenter', // temp:add — scripture slides from the presenter console
};
