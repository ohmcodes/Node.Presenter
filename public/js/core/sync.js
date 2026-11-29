// Client-side live sync. Every screen (editor, presenter, view, live) uses this one module.
//   const sync = await connect({ role: 'live' });
//   sync.on('state', (state) => ...);  sync.on('deck', ({deck}) => ...);  sync.on('presence', list => ...)
//   sync.emit('nav:next')  → Promise<ack>
// Reconnects automatically and re-joins; the server then re-sends full state + deck.
import { io } from '/socket.io/socket.io.esm.min.js';

export function tokenFromPath() { return location.pathname.split('/').filter(Boolean)[0] || ''; }

export function connect({ role, token = tokenFromPath(), key, pin, name } = {}) {
  const listeners = new Map();
  const fire = (ev, data) => (listeners.get(ev) || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  const socket = io({ transports: ['websocket', 'polling'], withCredentials: true });
  const ctx = { socket, token, role, access: 'public', deck: null, state: null, deckVersion: 0, connected: false, clockOffset: 0 };
  let creds = { key, pin: pin || new URLSearchParams(location.search).get('pin') || sessionStorage.getItem(`ss_pin_${token}`) || undefined };

  const join = () => new Promise((resolve) => {
    // Cookies carry the key/pin for page loads; the socket handshake can't read httpOnly cookies,
    // so the server echoes access via the REST pin/key endpoints. We fall back to sessionStorage.
    const k = creds.key || sessionStorage.getItem(`ss_key_${token}`) || undefined;
    socket.emit('join', { token, role, key: k, pin: creds.pin, name }, (ack) => {
      if (!ack?.ok) { fire('denied', ack); return resolve(ack); }
      Object.assign(ctx, { access: ack.access, deck: ack.deck, deckVersion: ack.deckVersion, state: ack.state, clockOffset: ack.serverTime - Date.now() });
      fire('deck', { deck: ack.deck, version: ack.deckVersion, initial: true });
      fire('state', ack.state);
      fire('joined', ack);
      resolve(ack);
    });
  });

  socket.on('connect', () => { ctx.connected = true; fire('connection', true); join(); });
  socket.on('disconnect', () => { ctx.connected = false; fire('connection', false); });
  socket.on('state', (s) => { if (!ctx.state || s.version >= ctx.state.version || s.version === 0) { ctx.state = s; fire('state', s); } });
  socket.on('deck', (p) => { ctx.deck = p.deck; ctx.deckVersion = p.version; fire('deck', p); });
  socket.on('presence', (list) => fire('presence', list));
  socket.on('metrics:ping', (p) => socket.emit('metrics:pong', p));

  ctx.on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); return ctx; };
  ctx.emit = (ev, payload = {}) => new Promise((resolve) => socket.timeout(8000).emit(ev, payload, (err, ack) => resolve(err ? { ok: false, error: 'timeout' } : ack)));
  ctx.setCreds = (c) => { creds = { ...creds, ...c }; if (c.key) sessionStorage.setItem(`ss_key_${token}`, c.key); if (c.pin) sessionStorage.setItem(`ss_pin_${token}`, c.pin); socket.disconnect().connect(); };
  ctx.serverNow = () => Date.now() + ctx.clockOffset;
  return ctx;
}

// Find a slide by position {slideId, temp}.
export function slideAt(deck, pos) {
  if (!deck || !pos?.slideId) return null;
  return (pos.temp ? deck.tempSlides : deck.slides).find((s) => s.id === pos.slideId) || null;
}
