// Rotate a deck's presenter PIN or edit key (socket deck:rotate, crew only).
// The new value is written to SQLite and the deck cache is dropped, so the next credential check
// reads it back. (deckStore keeps the hash/PIN on its cached entry; clearing the cache is the only
// way to refresh it from outside deckStore. Decks reload lazily from SQLite, nothing is lost.)
import { getDb } from '../libs/db.js';
import { exists, _resetCache } from './deckStore.js';
import { newPin, newEditKey, hashKey } from './tokens.js';

export function rotatePin(token) {
  if (!exists(token)) throw Object.assign(new Error('Deck not found'), { status: 404 });
  const pin = newPin();
  getDb().prepare('UPDATE decks SET pin = ? WHERE token = ?').run(pin, token);
  _resetCache();
  return pin;
}

export function rotateEditKey(token) {
  if (!exists(token)) throw Object.assign(new Error('Deck not found'), { status: 404 });
  const editKey = newEditKey();
  getDb().prepare('UPDATE decks SET edit_key_hash = ? WHERE token = ?').run(hashKey(editKey), token);
  _resetCache();
  return editKey;
}
