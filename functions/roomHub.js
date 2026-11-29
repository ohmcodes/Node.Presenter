// Room hub: one LiveRoom per deck token, shared by REST routes and the socket layer.
// REST writes (save deck, import, media) call notifyDeckChanged() so every connected screen updates.
import { LiveRoom } from './liveState.js';
import { getDeck } from './deckStore.js';
import { getDb } from '../libs/db.js';
import { m } from '../libs/metrics.js';

const rooms = new Map();
let io = null;
const persistTimers = new Map();

export function attachIo(server) { io = server; }
export const room = (token) => `deck:${token}`;
export const crewRoom = (token) => `deck:${token}:crew`;     // editKey holders
export const notesRoom = (token) => `deck:${token}:notes`;   // crew + presenter

export function getRoom(token) {
  if (rooms.has(token)) return rooms.get(token);
  const d = getDeck(token);
  if (!d) return null;
  const row = getDb().prepare('SELECT data FROM live_state WHERE token = ?').get(token);
  const live = new LiveRoom(d.deck, row ? JSON.parse(row.data) : null);
  live.onSlideChange = (pos, ms) => {
    getDb().prepare('INSERT INTO slide_views (token, slide_id, temp, started_at, ms) VALUES (?,?,?,?,?)').run(token, pos.slideId, pos.temp ? 1 : 0, Date.now() - ms, ms);
  };
  rooms.set(token, live);
  return live;
}

export function dropRoom(token) { rooms.delete(token); }
export function activeRoomCount() { return rooms.size; }

export function persistSoon(token) {
  clearTimeout(persistTimers.get(token));
  const t = setTimeout(() => {
    persistTimers.delete(token);
    const r = rooms.get(token);
    if (r) getDb().prepare('INSERT INTO live_state (token, data, updated_at) VALUES (?,?,?) ON CONFLICT(token) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(token, JSON.stringify(r.persistable()), Date.now());
  }, 500);
  t.unref?.();
  persistTimers.set(token, t);
}

// Public screens never see speaker notes or crew messages.
export function publicState(s) { const { message, ...rest } = s; return { ...rest, programSlide: stripNotes(s.programSlide) }; }
export function stripNotes(slide) { if (!slide) return slide; const { notes, ...rest } = slide; return rest; }
export function publicDeck(deck) {
  return { ...deck, slides: deck.slides.map(stripNotes), tempSlides: deck.tempSlides.map(stripNotes) };
}

// Send live state to everyone in the deck room, with notes/messages only for crew + presenter.
export function broadcastState(token, snapshot) {
  if (!io) return;
  persistSoon(token);
  const kind = snapshot.lastChange?.kind;
  if (snapshot.lastChange?.changedSlide) m.slideChanges.inc({ kind: kind || 'other' });
  io.to(notesRoom(token)).emit('state', snapshot);
  io.to(room(token)).except(notesRoom(token)).emit('state', publicState(snapshot));
}

export function broadcastDeck(token, deck, version, { slideId = null, by = null } = {}) {
  if (!io) return;
  io.to(notesRoom(token)).emit('deck', { deck, version, slideId, by });
  io.to(room(token)).except(notesRoom(token)).emit('deck', { deck: publicDeck(deck), version, slideId, by });
}

// Call after any persisted deck change (REST or socket).
export function notifyDeckChanged(token, deck, version, { slideId = null, by = null } = {}) {
  broadcastDeck(token, deck, version, { slideId, by });
  const r = rooms.get(token);
  if (!r) return;
  r.deckChanged(deck, slideId);
  broadcastState(token, r.snapshot());
}
