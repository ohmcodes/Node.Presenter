// Socket.IO wiring. Event contract: docs/ARCHITECTURE.md → "Socket events".
// Every client event returns an ack { ok, error? } so callers can show failures.
import { Server } from 'socket.io';
import { config } from './config.js';
import { logger } from './logger.js';
import { m } from './metrics.js';
import { can, keyCookie, pinCookie, checkCreds } from './auth.js';
import { exists, getDeck, saveDeck, upsertSlide, updateDeck } from '../functions/deckStore.js';
import { isValidToken, newId } from '../functions/tokens.js';
import { normalizeSlide } from '../functions/deckModel.js';
import {
  attachIo, getRoom, room, crewRoom, notesRoom, broadcastState, notifyDeckChanged, notifySlideChanged, stateFor, publicDeck,
  activeRoomCount, evictRoom, messagesChanged,
} from '../functions/roomHub.js';
import { sanitizeAnnotation } from '../functions/annotations.js';
import { makeMessage, canSee, isGroup, MAX_TEXT } from '../functions/messages.js';
import { rotatePin, rotateEditKey } from '../functions/credentials.js';
import { blockJoin, joinBlocked, listBlocks, unblock, WindowLimiter } from './ratelimit.js';

const ROLES = ['editor', 'presenter', 'view', 'live'];
const MAX_JOIN_FAILS_PER_SOCKET = 5;
const presence = new Map(); // token -> Map(socketId -> {id, role, name, access, rtt, joinedAt})

function presenceList(token) { return [...(presence.get(token)?.values() || [])]; }
function emitPresence(io, token) { io.to(notesRoom(token)).emit('presence', presenceList(token)); }

// Deliver one message to every socket of the deck that may see it (functions/messages.js canSee).
function deliver(io, token, msg) {
  for (const p of presenceList(token)) if (canSee(msg, p)) io.to(p.id).emit('msg', msg);
}

// Remove a socket from the deck: tell it why, stop sending it anything, then drop the connection.
function kick(target, { blocked = false, minutes = 0, reason = 'kicked' } = {}) {
  if (!target || target.data.kicked) return;
  target.data.kicked = true;
  for (const r of [...target.rooms]) if (r !== target.id) target.leave(r);
  target.emit('kicked', { blocked: !!blocked, minutes: blocked ? minutes : 0, reason });
  // A short delay so the `kicked` packet arrives before the disconnect.
  setTimeout(() => target.disconnect(true), 150).unref?.();
}

const MAX_TEMP_ADD = 12;
const MAX_TEMP_SLIDES = 100;
const annotLimiter = new WindowLimiter({ max: 40, windowMs: 2_000 }); // per socket: shared drawing updates
const tempLimiter = new WindowLimiter({ max: 10, windowMs: 60_000 }); // per socket: temp:add
const msgLimiter = new WindowLimiter({ max: 20, windowMs: 10_000 }); // per socket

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
    const me = () => ({ ...who(), access });
    socket.data.ip = ip;

    const guard = (event, check, fn) => socket.on(event, async (payload = {}, ack = () => {}) => {
      if (typeof payload === 'function') { ack = payload; payload = {}; }
      if (typeof ack !== 'function') ack = () => {};
      if (!payload || typeof payload !== 'object') payload = {};
      m.events.inc({ event });
      if (!token || socket.data.kicked) return ack({ ok: false, error: 'join first' });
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
      // Blocked by the crew (crew:kick with block). Edit-key holders are trusted and get through, so a
      // block on a shared IP (venue wifi, NAT) never locks the crew out; rotate the edit key for a
      // rogue crew member.
      const blockedMs = c.access !== 'crew' ? joinBlocked(p.token, ip) : 0;
      if (blockedMs) return ack({ ok: false, blocked: true, error: 'Blocked by the crew', retryAfter: Math.ceil(blockedMs / 1000), minutes: Math.ceil(blockedMs / 60000) });
      if (c.locked) return refuse({ error: 'Too many wrong PIN / key attempts. Try again in a few minutes.', locked: true, retryAfter: Math.ceil(c.retryAfterMs / 1000) });
      if (reqRole === 'editor' && c.access !== 'crew') return refuse({ error: c.failed ? 'Wrong edit key' : 'Edit key required', needKey: true });
      if (reqRole === 'presenter' && c.access === 'public') return refuse({ error: c.failed ? 'Wrong PIN' : 'PIN required', needPin: true });
      if (c.failed) joinFails++; // e.g. a stale key cookie on /live: allowed in as public, still counted
      token = p.token;
      role = reqRole;
      access = c.access;
      socket.data.name = String(p.name || '').slice(0, 40);
      socket.data.token = token;
      socket.data.access = access;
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
      ack({
        ok: true, access, role, deck: full ? deck : publicDeck(deck), deckVersion: version, state: stateFor(access, live.snapshot()), serverTime: Date.now(),
        ...(full ? { messages: live.messages.visibleTo(me()) } : {}),
      });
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
    studio('overlay:set', (p, l) => l.setOverlay(p.name, p.data, who(), p.target === 'preview' ? 'preview' : 'program'));
    studio('overlay:take', (p, l) => l.takeOverlays(p.name || null, who()));
    // Presenter drawing shown on the projector: { key, items, shared }. shared:false or no items hides it.
    guard('annot:set', can.screen, (p, live) => {
      if (!annotLimiter.hit(socket.id).ok) throw new Error('Too many drawing updates: slow down');
      broadcastState(token, live.setAnnotation(sanitizeAnnotation(p), who()));
    });
    guard('timer', can.timer, (p, live) => { broadcastState(token, live.timer(p.action, who(), { target: p.target })); });

    // ---- messages (crew + presenter; functions/messages.js) -----------------------------
    // Log one message and deliver it to its recipients. Returns the message.
    const logMessage = (live, text, to) => {
      const msg = live.messages.add(makeMessage(text, me(), to));
      messagesChanged(token);
      deliver(io, token, msg);
      return msg;
    };
    const throttle = () => { if (!msgLimiter.hit(socket.id).ok) throw new Error('Too many messages: slow down'); };
    guard('msg:send', can.crewMessage, (p, live) => {
      const text = String(p.text ?? '').trim();
      if (!text) throw new Error('empty message');
      if (text.length > MAX_TEXT) throw new Error(`message too long (max ${MAX_TEXT})`);
      const to = p.to == null || p.to === '' ? 'all' : String(p.to);
      if (!isGroup(to)) {
        const target = presence.get(token)?.get(to);
        if (!target || target.access === 'public') throw new Error('recipient not found');
      }
      throttle();
      const message = logMessage(live, text, to);
      // Keep the existing banners working: crew -> presenter fills state.message, presenter -> crew
      // fills state.crewMessage.
      const fromRole = message.from.role;
      if (fromRole === 'crew' && (to === 'presenter' || to === 'all')) broadcastState(token, live.sendMessage(text, who()));
      if (fromRole === 'presenter' && (to === 'crew' || to === 'all')) broadcastState(token, live.sendCrewMessage(text, who()));
      return { message };
    });
    guard('msg:history', can.crewMessage, (p, live) => ({ messages: live.messages.visibleTo(me()) }));
    // Older events, kept: crew -> presenter banner and presenter -> crew banner. Empty text clears the
    // banner; a non-empty one is also logged.
    guard('message:send', can.studio, (p, live) => {
      const text = String(p.text ?? '').trim();
      if (text) { throttle(); logMessage(live, text, 'presenter'); }
      broadcastState(token, live.sendMessage(text, who()));
    });
    guard('message:crew', can.crewMessage, (p, live) => {
      const text = String(p.text ?? '').trim();
      if (text) { throttle(); logMessage(live, text, 'crew'); }
      broadcastState(token, live.sendCrewMessage(text, who()));
    });

    // ---- crew safety: kick / block / rotate credentials (crew only) ---------------------
    guard('crew:kick', can.studio, (p) => {
      const id = String(p.id || '');
      if (id === socket.id) throw new Error('You cannot remove yourself');
      const entry = presence.get(token)?.get(id);
      const target = io.sockets.sockets.get(id);
      if (!entry || !target || target.data.token !== token) throw new Error('Not connected');
      const minutes = Math.max(1, Math.min(7 * 24 * 60, Math.round(Number(p.minutes) || 60)));
      let block = null;
      if (p.block) block = blockJoin(token, target.data.ip, { minutes, name: entry.name, role: entry.role });
      kick(target, { blocked: !!block, minutes });
      logger.info(`crew ${socket.id} removed ${id} (${entry.role}) from ${token}${block ? ` and blocked it for ${minutes} min` : ''}`);
      return { blocked: !!block, ...(block ? { block: { id: block.id, until: block.until } } : {}) };
    });
    guard('crew:blocks', can.studio, () => ({ blocks: listBlocks(token) }));
    guard('crew:unblock', can.studio, (p) => {
      if (!unblock(token, String(p.id || ''))) throw new Error('Not blocked');
      return { blocks: listBlocks(token) };
    });
    // New PIN: presenter-access sockets (they joined with the old PIN) are removed. New edit key:
    // every other crew socket is removed; the caller stays connected and reloads its editor link
    // with the new key (the page route moves it into the cookie).
    guard('deck:rotate', can.studio, (p) => {
      const what = p.what === 'editKey' ? 'editKey' : p.what === 'pin' ? 'pin' : null;
      if (!what) throw new Error("what must be 'pin' or 'editKey'");
      const value = what === 'pin' ? rotatePin(token) : rotateEditKey(token);
      for (const entry of presenceList(token)) {
        const s = io.sockets.sockets.get(entry.id);
        if (!s || s.id === socket.id) continue;
        if (what === 'pin' && s.data.access === 'presenter') kick(s, { reason: 'pin-rotated' });
        if (what === 'editKey' && s.data.access === 'crew') kick(s, { reason: 'key-rotated' });
      }
      logger.info(`crew ${socket.id} rotated the ${what} of ${token}`);
      return { [what]: value };
    });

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

    // Presenter (or crew) adds ready-made text slides to the Temp bin without the editor: the scripture picker
    // on the presenter console. Text/shape elements and plain colour/template backgrounds only; no media.
    guard('temp:add', can.tempAdd, (p) => {
      if (!tempLimiter.hit(socket.id).ok) throw new Error('Too many additions: wait a minute');
      const list = Array.isArray(p.slides) ? p.slides : [];
      if (!list.length || list.length > MAX_TEMP_ADD) throw new Error(`Add 1 to ${MAX_TEMP_ADD} slides at a time`);
      const clean = list.map((raw) => {
        if (!raw || typeof raw !== 'object' || !Array.isArray(raw.elements) || raw.elements.length > 16) throw new Error('Invalid slide');
        if (raw.elements.some((e) => !e || !['text', 'shape'].includes(e.type))) throw new Error('Only text and shape elements can be added');
        const bg = raw.background;
        const okBg = bg == null || (typeof bg === 'object' && ['color', 'template'].includes(bg.type) && typeof bg.value === 'string');
        return normalizeSlide({ ...raw, background: okBg ? bg : null, hidden: false, stepNotes: null, notesMode: 'slide', notes: String(raw.notes || '').slice(0, 500), title: String(raw.title || '').slice(0, 120) });
      });
      const { deck, version } = updateDeck(token, (d) => {
        if (d.tempSlides.length + clean.length > MAX_TEMP_SLIDES) throw new Error(`The temp bin is full (${MAX_TEMP_SLIDES} slides)`);
        const used = new Set([...d.slides, ...d.tempSlides].map((s) => s.id));
        for (const s of clean) { if (used.has(s.id)) s.id = newId(); used.add(s.id); d.tempSlides.push(s); }
      });
      notifyDeckChanged(token, deck, version, { by: who() });
      return { version, ids: clean.map((s) => s.id) };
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
