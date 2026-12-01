// Socket.IO wiring. Event contract: docs/ARCHITECTURE.md → "Socket events".
// Every client event returns an ack { ok, error? } so callers can show failures.
import { Server } from 'socket.io';
import { config } from './config.js';
import { logger } from './logger.js';
import { m } from './metrics.js';
import { can, keyCookie, pinCookie, checkCreds } from './auth.js';
import { exists, getDeck, saveDeck, upsertSlide, updateDeck } from '../functions/deckStore.js';
import { isValidToken } from '../functions/tokens.js';
import { normalizeSlide } from '../functions/deckModel.js';
import {
  attachIo, getRoom, room, crewRoom, notesRoom, broadcastState, notifyDeckChanged, notifySlideChanged, publicState, publicDeck,
  activeRoomCount, evictRoom,
} from '../functions/roomHub.js';

const ROLES = ['editor', 'presenter', 'view', 'live'];
const MAX_JOIN_FAILS_PER_SOCKET = 5;
const presence = new Map(); // token -> Map(socketId -> {id, role, name, access, rtt, joinedAt})

function presenceList(token) { return [...(presence.get(token)?.values() || [])]; }
function emitPresence(io, token) { io.to(notesRoom(token)).emit('presence', presenceList(token)); }

// Client IP of a socket, honouring the Express `trust proxy` setting (same rules as req.ip).
function socketIp(socket, app) {
  try {
    if (app) {
      const req = Object.create(app.request, {
        app: { value: app }, headers: { value: socket.request.headers }, socket: { value: socket.request.socket }, connection: { value: socket.request.socket },
      });
      if (req.ip) return req.ip;
    }
  } catch { /* fall through */ }
  return socket.handshake.address || '?';
}

export function attachSockets(httpServer, { app } = {}) {
  const io = new Server(httpServer, {
    cors: config.corsOrigins.length ? { origin: config.corsOrigins, credentials: true } : undefined,
    maxHttpBufferSize: 25e6, // a whole deck (deck:replace) with inline data-URL images can be large
    pingInterval: 10000,
  });
  attachIo(io);

  io.on('connection', (socket) => {
    let token = null;
    let access = 'public';
    let role = 'live';
    let joinFails = 0;
    const ip = socketIp(socket, app);
    const who = () => ({ id: socket.id, role, name: socket.data.name || role });

    const guard = (event, check, fn) => socket.on(event, async (payload = {}, ack = () => {}) => {
      if (typeof payload === 'function') { ack = payload; payload = {}; }
      if (typeof ack !== 'function') ack = () => {};
      if (!payload || typeof payload !== 'object') payload = {};
      m.events.inc({ event });
      if (!token) return ack({ ok: false, error: 'join first' });
      if (check && !check(access)) return ack({ ok: false, error: 'not allowed' });
      const live = getRoom(token);
      if (!live) return ack({ ok: false, error: 'Deck deleted' });
      try { const r = await fn(payload, live); ack({ ok: true, ...(r || {}) }); }
      catch (e) { logger.warn(`socket ${event} failed:`, e.message); ack({ ok: false, error: e.message, ...(e.ack || {}) }); }
    });

    socket.on('join', (p = {}, ack = () => {}) => {
      if (typeof ack !== 'function') ack = () => {};
      if (!p || typeof p !== 'object') p = {};
      m.events.inc({ event: 'join' });
      if (!isValidToken(p.token) || !exists(p.token)) return ack({ ok: false, error: 'Deck not found' });
      if (token) return ack({ ok: false, error: 'already joined' });
      const reqRole = ROLES.includes(p.role) ? p.role : 'live';
      // Credentials: explicit payload first, then the httpOnly cookies set by the page routes.
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const creds = { key: p.key || cookies[keyCookie(p.token)], pin: p.pin || cookies[pinCookie(p.token)] };
      const c = checkCreds(p.token, creds, ip);
      const refuse = (r) => {
        ack({ ok: false, ...r });
        // Wrong PIN/key (or a locked-out pair): too many on one socket and it is dropped.
        if ((c.failed || c.locked) && ++joinFails >= MAX_JOIN_FAILS_PER_SOCKET) socket.disconnect(true);
      };
      if (c.locked) return refuse({ error: 'Too many wrong PIN / key attempts. Try again in a few minutes.', locked: true, retryAfter: Math.ceil(c.retryAfterMs / 1000) });
      if (reqRole === 'editor' && c.access !== 'crew') return refuse({ error: c.failed ? 'Wrong edit key' : 'Edit key required', needKey: true });
      if (reqRole === 'presenter' && c.access === 'public') return refuse({ error: c.failed ? 'Wrong PIN' : 'PIN required', needPin: true });
      if (c.failed) joinFails++; // e.g. a stale key cookie on /live: allowed in as public, still counted
      token = p.token;
      role = reqRole;
      access = c.access;
      socket.data.name = String(p.name || '').slice(0, 40);
      socket.join(room(token));
      if (access !== 'public') socket.join(notesRoom(token));
      if (access === 'crew') socket.join(crewRoom(token));
      if (!presence.has(token)) presence.set(token, new Map());
      presence.get(token).set(socket.id, { ...who(), access, rtt: null, joinedAt: Date.now() });
      m.connections.inc({ role });
      const live = getRoom(token);
      m.activeRooms.set(activeRoomCount());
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
    // Crew may set every key; the presenter only blackout / freeze / hold (auth.PRESENTER_SET_KEYS).
    guard('studio:set', can.screen, (p, live) => {
      if (!can.setKey(access, p.key)) throw new Error('not allowed');
      broadcastState(token, live.set(p.key, p.value, who()));
    });
    studio('studio:transition', (p, l) => l.setTransition(p.transition, who()));
    studio('overlay:set', (p, l) => l.setOverlay(p.name, p.data, who()));
    studio('message:send', (p, l) => l.sendMessage(p.text, who()));
    guard('timer', can.timer, (p, live) => { broadcastState(token, live.timer(p.action, who(), { target: p.target })); });
    // Presenter (or crew) → crew message. Empty text clears.
    guard('message:crew', can.crewMessage, (p, live) => { broadcastState(token, live.sendCrewMessage(p.text, who())); });

    // ---- deck edits (crew) --------------------------------------------------------------
    // One slide: everyone gets a small `deck:slide` patch, not the whole deck.
    guard('deck:slide', can.edit, (p) => {
      if (!p.slide || typeof p.slide !== 'object' || !p.slide.id) throw new Error('slide.id required');
      const slide = normalizeSlide(p.slide);
      const { deck, version, prev } = upsertSlide(token, slide, { temp: !!p.temp });
      notifySlideChanged(token, deck, version, { slide, temp: !!p.temp, prev, by: who() });
      return { version };
    });
    // Whole deck (structure). `baseVersion` = the deck version the client's copy is based on; when the
    // server has moved on, the replace is refused with { error: 'stale', version } so the client can
    // merge instead of clobbering someone else's edits. `media` is server-managed and always kept.
    guard('deck:replace', can.edit, (p) => {
      if (!p.deck || typeof p.deck !== 'object' || !Array.isArray(p.deck.slides)) throw new Error('deck.slides must be an array');
      const cur = getDeck(token);
      if (p.baseVersion != null && Number(p.baseVersion) !== cur.version) throw Object.assign(new Error('stale'), { ack: { version: cur.version } });
      const { deck, version } = saveDeck(token, { ...p.deck, media: cur.deck.media });
      notifyDeckChanged(token, deck, version, { by: who() });
      return { version };
    });
    guard('deck:settings', can.edit, (p) => {
      const { deck, version } = updateDeck(token, (d) => { d.settings = { ...d.settings, ...(p.settings && typeof p.settings === 'object' ? p.settings : {}) }; if (p.title) d.title = String(p.title); });
      notifyDeckChanged(token, deck, version, { by: who() });
      return { version };
    });

    // ---- metrics: clients answer server pings so we can show per-screen latency ----------
    socket.on('metrics:pong', (p = {}) => {
      const rtt = Date.now() - Number(p?.t);
      if (!token || !Number.isFinite(rtt) || rtt < 0 || rtt > 60000) return;
      m.latency.observe({ role }, rtt);
      const entry = presence.get(token)?.get(socket.id);
      if (entry) entry.rtt = rtt;
    });

    socket.on('disconnect', () => {
      if (!token) return;
      m.connections.dec({ role });
      presence.get(token)?.delete(socket.id);
      if (!presence.get(token)?.size) {
        // Last screen left: persist the live state and unload the room.
        presence.delete(token);
        evictRoom(token);
      } else emitPresence(io, token);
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
