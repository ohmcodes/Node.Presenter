// Room hub: one LiveRoom per deck token, shared by REST routes and the socket layer.
// REST writes (save deck, import, media) call notifyDeckChanged() so every connected screen updates.
// Single-slide edits (socket deck:slide) call notifySlideChanged(), which sends a small `deck:slide`
// patch instead of the whole deck.
//
// Rooms live in memory only while someone is connected: the socket layer evicts a room (after
// persisting it) when its last socket leaves, and REST reads of /state never create one.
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

function savedState(token) {
  const row = getDb().prepare('SELECT data FROM live_state WHERE token = ?').get(token);
  return row ? JSON.parse(row.data) : null;
}

export function getRoom(token) {
  if (rooms.has(token)) return rooms.get(token);
  const d = getDeck(token);
  if (!d) return null;
  const live = new LiveRoom(d.deck, savedState(token));
  live.onSlideChange = (pos, ms) => {
    getDb().prepare('INSERT INTO slide_views (token, slide_id, temp, started_at, ms) VALUES (?,?,?,?,?)').run(token, pos.slideId, pos.temp ? 1 : 0, Date.now() - ms, ms);
  };
  rooms.set(token, live);
  return live;
}

// The room if it is loaded, else null (never creates one).
export const peekRoom = (token) => rooms.get(token) || null;

// Live state for a REST read: the loaded room's snapshot, or a throwaway one built from the saved
// state, so polling /state doesn't keep rooms in memory.
export function snapshotFor(token) {
  const r = rooms.get(token);
  if (r) return r.snapshot();
  const d = getDeck(token);
  return d ? new LiveRoom(d.deck, savedState(token)).snapshot() : null;
}

export function dropRoom(token) {
  clearTimeout(persistTimers.get(token));
  persistTimers.delete(token);
  rooms.delete(token);
}
export function activeRoomCount() { return rooms.size; }

function writeState(token) {
  const r = rooms.get(token);
  if (r) getDb().prepare('INSERT INTO live_state (token, data, updated_at) VALUES (?,?,?) ON CONFLICT(token) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at').run(token, JSON.stringify(r.persistable()), Date.now());
}

export function persistSoon(token) {
  clearTimeout(persistTimers.get(token));
  const t = setTimeout(() => { persistTimers.delete(token); writeState(token); }, 500);
  t.unref?.();
  persistTimers.set(token, t);
}

// Write a room's live state now (if a save is pending).
export function flushRoom(token) {
  if (!persistTimers.has(token)) return;
  clearTimeout(persistTimers.get(token));
  persistTimers.delete(token);
  writeState(token);
}

// Write every pending live state now. Called on SIGINT/SIGTERM before the server closes.
export function flushAll() {
  for (const token of [...persistTimers.keys()]) {
    try { flushRoom(token); } catch { /* db may already be closed */ }
  }
}

// Persist and unload a room (its last socket left). The next getRoom() reloads it from SQLite.
export function evictRoom(token) {
  flushRoom(token);
  rooms.delete(token);
  m.activeRooms.set(rooms.size);
}

// Kick every socket of a deck (it was deleted). They are told first (`deck:deleted`, so screens show
// "This presentation was deleted" instead of looking disconnected), then dropped a moment later so
// the packet arrives before the disconnect.
export function disconnectDeck(token) {
  if (!io) return;
  io.in(room(token)).emit('deck:deleted', { token });
  const t = setTimeout(() => io?.in(room(token)).disconnectSockets(true), 150);
  t.unref?.();
}

// Public screens never see speaker notes (whole-slide or per-step), crew/presenter messages, staged
// preview overlays or hidden slides. Temp slides stay: /live may be told to show one.
export function publicState(s) { const { message, crewMessage, previewOverlays, ...rest } = s; return { ...rest, programSlide: stripNotes(s.programSlide) }; }
// Presenters get notes and messages, but not the crew's staged preview overlays.
export function presenterState(s) { const { previewOverlays, ...rest } = s; return rest; }
// The live state a socket / REST caller with `access` may see.
export function stateFor(access, s) { return access === 'crew' ? s : access === 'presenter' ? presenterState(s) : publicState(s); }
export function stripNotes(slide) { if (!slide) return slide; const { notes, stepNotes, ...rest } = slide; return rest; }
export function publicDeck(deck) {
  return { ...deck, slides: deck.slides.filter((s) => !s.hidden).map(stripNotes), tempSlides: deck.tempSlides.map(stripNotes) };
}

// Send live state to everyone in the deck room: crew get everything, presenters everything but the
// staged preview overlays, public screens no notes / messages / preview overlays.
export function broadcastState(token, snapshot) {
  if (!io) return;
  persistSoon(token);
  const kind = snapshot.lastChange?.kind;
  if (snapshot.lastChange?.changedSlide) m.slideChanges.inc({ kind: kind || 'other' });
  io.to(crewRoom(token)).emit('state', snapshot);
  io.to(notesRoom(token)).except(crewRoom(token)).emit('state', presenterState(snapshot));
  io.to(room(token)).except(notesRoom(token)).emit('state', publicState(snapshot));
}

// The room's message log changed (a new message): save it with the live state.
export function messagesChanged(token) { if (rooms.has(token)) persistSoon(token); }

export function broadcastDeck(token, deck, version, { slideId = null, by = null } = {}) {
  if (!io) return;
  io.to(notesRoom(token)).emit('deck', { deck, version, slideId, by });
  io.to(room(token)).except(notesRoom(token)).emit('deck', { deck: publicDeck(deck), version, slideId, by });
}

// Call after any persisted whole-deck change (REST, deck:replace, deck:settings).
export function notifyDeckChanged(token, deck, version, { slideId = null, by = null } = {}) {
  broadcastDeck(token, deck, version, { slideId, by });
  const r = rooms.get(token);
  if (!r) return;
  r.deckChanged(deck, slideId);
  broadcastState(token, r.snapshot());
}

// Call after a single-slide upsert (socket deck:slide). Crew + presenter get the full slide; public
// screens get it without notes, and only when it is visible (a slide that just became hidden is
// removed from their copy with a full public deck instead).
export function notifySlideChanged(token, deck, version, { slide, temp = false, prev = null, by = null } = {}) {
  if (io) {
    const patch = { slideId: slide.id, temp: !!temp, slide, version, by };
    io.to(notesRoom(token)).emit('deck:slide', patch);
    const pub = io.to(room(token)).except(notesRoom(token));
    if (temp || !slide.hidden) pub.emit('deck:slide', { ...patch, slide: stripNotes(slide) });
    else if (prev && !prev.hidden) pub.emit('deck', { deck: publicDeck(deck), version, slideId: slide.id, by });
  }
  const r = rooms.get(token);
  if (!r) return;
  const { changed } = r.deckChanged(deck, slide.id);
  if (changed) broadcastState(token, r.snapshot());
}
