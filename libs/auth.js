// Access levels:
//   'crew'      – editKey: everything (edit deck, studio, overlays, nav)
//   'presenter' – PIN: navigate, timer, read notes/messages
//   'public'    – read-only program / preview output (/live, /view)
import { checkEditKey, checkPin, exists } from '../functions/deckStore.js';
import { isValidToken } from '../functions/tokens.js';

export const keyCookie = (token) => `ss_key_${token}`;
export const pinCookie = (token) => `ss_pin_${token}`;

export function accessFor(token, { key, pin } = {}) {
  if (key && checkEditKey(token, key)) return 'crew';
  if (pin && checkPin(token, pin)) return 'presenter';
  return 'public';
}

export function credsFromReq(req, token) {
  return {
    key: req.get('x-edit-key') || req.query.k || req.cookies?.[keyCookie(token)],
    pin: req.get('x-pin') || req.query.pin || req.body?.pin || req.cookies?.[pinCookie(token)],
  };
}

// Express middleware: loads req.token / req.access, 404s unknown decks.
export function deckParam(req, res, next) {
  const { token } = req.params;
  if (!isValidToken(token) || !exists(token)) return res.status(404).json({ error: 'Deck not found' });
  req.token = token;
  req.access = accessFor(token, credsFromReq(req, token));
  next();
}

export const requireAccess = (...levels) => (req, res, next) =>
  levels.includes(req.access) ? next() : res.status(403).json({ error: 'Not allowed — open the editor link with its key, or enter the PIN.' });

export const can = {
  edit: (a) => a === 'crew',
  studio: (a) => a === 'crew',
  nav: (a) => a === 'crew' || a === 'presenter',
  timer: (a) => a === 'crew' || a === 'presenter',
  notes: (a) => a === 'crew' || a === 'presenter',
};
