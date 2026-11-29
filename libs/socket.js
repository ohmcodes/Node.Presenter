// Socket.IO wiring. Event contract: docs/ARCHITECTURE.md → "Socket events".
// Every client event returns an ack { ok, error? } so callers can show failures.
import { Server } from 'socket.io';
import { config } from './config.js';
import { logger } from './logger.js';
import { m } from './metrics.js';
import { accessFor, can, keyCookie, pinCookie } from './auth.js';
import { exists, getDeck, saveDeck, upsertSlide, updateDeck } from '../functions/deckStore.js';
import { isValidToken } from '../functions/tokens.js';
import { normalizeSlide } from '../functions/deckModel.js';
import {
  attachIo, getRoom, room, crewRoom, notesRoom, broadcastState, notifyDeckChanged, publicState, publicDeck, activeRoomCount,
} from '../functions/roomHub.js';

const ROLES = ['editor', 'presenter', 'view', 'live'];
const presence = new Map(); // token -> Map(socketId -> {id, role, name, access, rtt, joinedAt})

function presenceList(token) { return [...(presence.get(token)?.values() || [])]; }
function emitPresence(io, token) { io.to(notesRoom(token)).emit('presence', presenceList(token)); }

export function attachSockets(httpServer) {
  const io = new Server(httpServer, {
    cors: config.corsOrigins.length ? { origin: config.corsOrigins, credentials: true } : undefined,
    maxHttpBufferSize: 8e6,
    pingInterval: 10000,
  });
  attachIo(io);

  io.on('connection', (socket) => {
    let token = null;
    let access = 'public';
    let role = 'live';
    const who = () => ({ id: socket.id, role, name: socket.data.name || role });

    const guard = (event, check, fn) => socket.on(event, async (payload = {}, ack = () => {}) => {
      if (typeof payload === 'function') { ack = payload; payload = {}; }
      m.events.inc({ event });
      if (!token) return ack({ ok: false, error: 'join first' });
      if (check && !check(access)) return ack({ ok: false, error: 'not allowed' });
      try { const r = await fn(payload, getRoom(token)); ack({ ok: true, ...(r || {}) }); }
      catch (e) { logger.warn(`socket ${event} failed:`, e.message); ack({ ok: false, error: e.message }); }
    });

    socket.on('join', (p = {}, ack = () => {}) => {
      m.events.inc({ event: 'join' });
      if (!isValidToken(p.token) || !exists(p.token)) return ack({ ok: false, error: 'Deck not found' });
      if (token) return ack({ ok: false, error: 'already joined' });
      token = p.token;
      role = ROLES.includes(p.role) ? p.role : 'live';
      // Credentials: explicit payload first, then the httpOnly cookies set by the page routes.
      const cookies = parseCookies(socket.handshake.headers.cookie);
      access = accessFor(token, { key: p.key || cookies[keyCookie(token)], pin: p.pin || cookies[pinCookie(token)] });
      if ((role === 'editor') && access !== 'crew') { token = null; return ack({ ok: false, error: 'Edit key required', needKey: true }); }
      if (role === 'presenter' && access === 'public') { token = null; return ack({ ok: false, error: 'PIN required', needPin: true }); }
      socket.data.name = String(p.name || '').slice(0, 40);
      socket.join(room(token));
      if (access !== 'public') socket.join(notesRoom(token));
      if (access === 'crew') socket.join(crewRoom(token));
      if (!presence.has(token)) presence.set(token, new Map());
      presence.get(token).set(socket.id, { ...who(), access, rtt: null, joinedAt: Date.now() });
      m.connections.inc({ role });
      m.activeRooms.set(activeRoomCount());
      const live = getRoom(token);
      const { deck, version } = getDeck(token);
      const full = access !== 'public';
      ack({ ok: true, access, role, deck: full ? deck : publicDeck(deck), deckVersion: version, state: full ? live.snapshot() : publicState(live.snapshot()), serverTime: Date.now() });
      emitPresence(io, token);
    });

    // ---- navigation (crew + presenter) --------------------------------------------------
    const nav = (event, fn) => guard(event, can.nav, (p, live) => { broadcastState(token, fn(p, live)); });
    nav('nav:next', (p, l) => l.next(who()));
    nav('nav:prev', (p, l) => l.prev(who()));
    nav('nav:first', (p, l) => l.first(who()));
    nav('nav:last', (p, l) => l.last(who()));
    nav('nav:goto', (p, l) => l.goto(p.slideId, Number(p.step) || 0, who(), { temp: !!p.temp }));

    // ---- studio (crew) -----------------------------------------------------------------
    const studio = (event, fn) => guard(event, can.studio, (p, live) => { broadcastState(token, fn(p, live)); });
    studio('studio:preview', (p, l) => l.setPreview(p.slideId, Number(p.step) || 0, who(), { temp: !!p.temp }));
    studio('studio:previewNext', (p, l) => l.previewNext(who()));
    studio('studio:previewPrev', (p, l) => l.previewPrev(who()));
    studio('studio:take', (p, l) => l.take(who(), p.transition));
    studio('studio:temp', (p, l) => l.takeTemp(p.slideId, who(), p.transition));
    studio('studio:pushEdits', (p, l) => l.pushEdits(who()));
    studio('studio:set', (p, l) => l.set(p.key, p.value, who()));
    studio('studio:transition', (p, l) => l.setTransition(p.transition, who()));
    studio('overlay:set', (p, l) => l.setOverlay(p.name, p.data, who()));
    studio('message:send', (p, l) => l.sendMessage(p.text, who()));
    guard('timer', can.timer, (p, live) => { broadcastState(token, live.timer(p.action, who())); });

    // ---- deck edits (crew) --------------------------------------------------------------
    guard('deck:slide', can.edit, (p) => {
      if (!p.slide?.id) throw new Error('slide.id required');
      const { deck, version } = upsertSlide(token, normalizeSlide(p.slide), { temp: !!p.temp });
      notifyDeckChanged(token, deck, version, { slideId: p.slide.id, by: who() });
      return { version };
    });
    guard('deck:replace', can.edit, (p) => {
      const { deck, version } = saveDeck(token, p.deck);
      notifyDeckChanged(token, deck, version, { by: who() });
      return { version };
    });
    guard('deck:settings', can.edit, (p) => {
      const { deck, version } = updateDeck(token, (d) => { d.settings = { ...d.settings, ...(p.settings || {}) }; if (p.title) d.title = String(p.title); });
      notifyDeckChanged(token, deck, version, { by: who() });
      return { version };
    });

    // ---- metrics: clients answer server pings so we can show per-screen latency ----------
    socket.on('metrics:pong', (p = {}) => {
      const rtt = Date.now() - Number(p.t);
      if (!token || !Number.isFinite(rtt) || rtt < 0 || rtt > 60000) return;
      m.latency.observe({ role }, rtt);
      const entry = presence.get(token)?.get(socket.id);
      if (entry) entry.rtt = rtt;
    });

    socket.on('disconnect', () => {
      if (!token) return;
      m.connections.dec({ role });
      presence.get(token)?.delete(socket.id);
      if (!presence.get(token)?.size) presence.delete(token);
      emitPresence(io, token);
    });
  });

  // Latency probe + presence refresh every 5 s.
  const probe = setInterval(() => {
    io.emit('metrics:ping', { t: Date.now() });
    for (const token of presence.keys()) emitPresence(io, token);
  }, 5000);
  probe.unref();

  return io;
}

export function presenceFor(token) { return presenceList(token); }

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore bad cookie */ } }
  }
  return out;
}
