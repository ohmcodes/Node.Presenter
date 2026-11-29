// DECK_TTL_DAYS housekeeping: every hour, delete decks (rows, live state, slide stats and the media
// folder) that nobody edited or presented for longer than the TTL. Decks with a screen connected
// right now are always kept. DECK_TTL_DAYS=0 (default) keeps decks forever.
import { config } from '../libs/config.js';
import { logger } from '../libs/logger.js';
import { getDb } from '../libs/db.js';
import { staleDeckTokens, deleteDeck } from './deckStore.js';
import { peekRoom, dropRoom, disconnectDeck } from './roomHub.js';

export function purgeExpiredDecks(days = config.deckTtlDays, now = Date.now()) {
  let n = 0;
  for (const token of staleDeckTokens(days, now)) {
    if (peekRoom(token)) continue; // in use
    try {
      dropRoom(token);
      deleteDeck(token);
      getDb().prepare('DELETE FROM slide_views WHERE token = ?').run(token);
      disconnectDeck(token);
      n++;
    } catch (e) { logger.warn(`deck cleanup failed for ${token}:`, e.message); }
  }
  if (n) logger.info(`deck cleanup: removed ${n} deck(s) idle for more than ${days} day(s)`);
  return n;
}

// Returns the interval handle (or null when the TTL is off).
export function startDeckCleanup({ everyMs = 60 * 60 * 1000 } = {}) {
  if (!(config.deckTtlDays > 0)) return null;
  const run = () => { try { purgeExpiredDecks(); } catch (e) { logger.warn('deck cleanup failed:', e.message); } };
  const t = setInterval(run, everyMs);
  t.unref?.();
  setTimeout(run, 30 * 1000).unref?.(); // first pass shortly after start-up
  return t;
}
