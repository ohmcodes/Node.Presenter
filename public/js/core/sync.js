// Client-side live sync. Every screen (editor, presenter, view, live) uses this one module.
//   const sync = await connect({ role: 'live' });
//   sync.on('state', (state) => ...);  sync.on('deck', ({deck}) => ...);  sync.on('presence', list => ...)
//   sync.emit('nav:next')  → Promise<ack>
// Reconnects automatically and re-joins; the server then re-sends full state + deck.
//
// Single-slide edits arrive as `deck:slide` patches ({ slideId, temp, slide, version, by }). They are
// applied to ctx.deck here and re-fired as a normal 'deck' event ({ deck, version, slideId, patch: true,
// temp, slide, by }), so screens that only read ctx.deck keep working unchanged. ctx.deck is replaced by
// a shallow copy on every patch, so `deck !== previousDeck` still signals a change.
import { io } from '/socket.io/socket.io.esm.min.js';

export function tokenFromPath() { return location.pathname.split('/').filter(Boolean)[0] || ''; }

export function connect({ role, token = tokenFromPath(), key, pin, name } = {}) {
  const listeners = new Map();
  const fire = (ev, data) => (listeners.get(ev) || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  const socket = io({ transports: ['websocket', 'polling'], withCredentials: true });
  // ready: joined on the current connection (events sent before that would be refused with "join first").
  const ctx = { socket, token, role, access: 'public', deck: null, state: null, deckVersion: 0, connected: false, ready: false, clockOffset: 0 };
  let creds = { key, pin: pin || new URLSearchParams(location.search).get('pin') || sessionStorage.getItem(`ss_pin_${token}`) || undefined };

  const join = () => new Promise((resolve) => {
    // Cookies carry the key/pin for page loads; the socket handshake can't read httpOnly cookies,
    // so the server echoes access via the REST pin/key endpoints. We fall back to sessionStorage.
    const k = creds.key || sessionStorage.getItem(`ss_key_${token}`) || undefined;
    socket.emit('join', { token, role, key: k, pin: creds.pin, name }, (ack) => {
      if (!ack?.ok) { fire('denied', ack); return resolve(ack); }
      Object.assign(ctx, { access: ack.access, deck: ack.deck, deckVersion: ack.deckVersion, state: ack.state, clockOffset: ack.serverTime - Date.now(), ready: true });
      fire('deck', { deck: ack.deck, version: ack.deckVersion, initial: true });
      fire('state', ack.state);
      fire('joined', ack);
      resolve(ack);
    });
  });

  // Note the deck version the server reported (event or ack). Versions only grow.
  ctx.noteVersion = (v) => { if (Number.isFinite(v) && v > ctx.deckVersion) ctx.deckVersion = v; };

  socket.on('connect', () => { ctx.connected = true; ctx.ready = false; fire('connection', true); join(); });
  socket.on('disconnect', () => { ctx.connected = false; ctx.ready = false; fire('connection', false); });
  socket.on('state', (s) => { if (!ctx.state || s.version >= ctx.state.version || s.version === 0) { ctx.state = s; fire('state', s); } });
  socket.on('deck', (p) => { ctx.deck = p.deck; ctx.deckVersion = p.version; fire('deck', p); });
  socket.on('deck:slide', (p) => {
    if (!ctx.deck || !p?.slide?.id) return;
    const listKey = p.temp ? 'tempSlides' : 'slides';
    const list = [...(ctx.deck[listKey] || [])];
    const i = list.findIndex((s) => s.id === p.slide.id);
    if (i >= 0) list[i] = p.slide; else list.push(p.slide);
    ctx.deck = { ...ctx.deck, [listKey]: list };
    ctx.noteVersion(p.version);
    fire('deck', { deck: ctx.deck, version: p.version, slideId: p.slide.id, temp: !!p.temp, slide: p.slide, by: p.by, patch: true });
  });
  socket.on('presence', (list) => fire('presence', list));
  socket.on('metrics:ping', (p) => socket.emit('metrics:pong', p));

  ctx.on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); return ctx; };
  ctx.emit = (ev, payload = {}) => new Promise((resolve) => socket.timeout(8000).emit(ev, payload, (err, ack) => resolve(err ? { ok: false, error: 'timeout' } : ack)));
  ctx.setCreds = (c) => { creds = { ...creds, ...c }; if (c.key) sessionStorage.setItem(`ss_key_${token}`, c.key); if (c.pin) sessionStorage.setItem(`ss_pin_${token}`, c.pin); socket.disconnect().connect(); };
  ctx.serverNow = () => Date.now() + ctx.clockOffset;
  // Server timestamp → this client's clock (e.g. state.programSince for live countdowns).
  ctx.toLocalTime = (serverMs) => (Number.isFinite(serverMs) ? serverMs - ctx.clockOffset : null);
  return ctx;
}

// Find a slide by position {slideId, temp}.
export function slideAt(deck, pos) {
  if (!deck || !pos?.slideId) return null;
  return (pos.temp ? deck.tempSlides : deck.slides).find((s) => s.id === pos.slideId) || null;
}
