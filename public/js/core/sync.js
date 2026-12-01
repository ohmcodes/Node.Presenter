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

// kickedScreen: show the built-in "You were removed by the crew" screen on `kicked` (or a join refused
// with `blocked: true`). Screens can pass false and listen to the 'kicked' event themselves.
export function connect({ role, token = tokenFromPath(), key, pin, name, kickedScreen = true } = {}) {
  const listeners = new Map();
  const fire = (ev, data) => (listeners.get(ev) || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  const socket = io({ transports: ['websocket', 'polling'], withCredentials: true });
  // ready: joined on the current connection (events sent before that would be refused with "join first").
  // messages / msgSupported: the addressed message log (contract §1); presence: last presence list.
  // kicked: null, or { blocked, minutes } once the crew removed this screen.
  const ctx = { socket, token, role, access: 'public', deck: null, state: null, deckVersion: 0, connected: false, ready: false, clockOffset: 0, messages: [], msgSupported: false, presence: [], kicked: null };
  let creds = { key, pin: pin || new URLSearchParams(location.search).get('pin') || sessionStorage.getItem(`ss_pin_${token}`) || undefined };

  const join = () => new Promise((resolve) => {
    // Cookies carry the key/pin for page loads; the socket handshake can't read httpOnly cookies,
    // so the server echoes access via the REST pin/key endpoints. We fall back to sessionStorage.
    const k = creds.key || sessionStorage.getItem(`ss_key_${token}`) || undefined;
    socket.emit('join', { token, role, key: k, pin: creds.pin, name }, (ack) => {
      if (!ack?.ok) {
        if (ack?.blocked) kick({ blocked: true, minutes: ack.minutes ?? (ack.retryAfter ? Math.ceil(ack.retryAfter / 60) : null), error: ack.error });
        fire('denied', ack); return resolve(ack);
      }
      Object.assign(ctx, { access: ack.access, deck: ack.deck, deckVersion: ack.deckVersion, state: ack.state, clockOffset: ack.serverTime - Date.now(), ready: true });
      // Message log (crew / presenter only). An array here also tells us the server speaks msg:send.
      ctx.msgSupported = Array.isArray(ack.messages);
      if (ctx.msgSupported) { ctx.messages = ack.messages.slice(-200); fire('messages', ctx.messages); }
      fire('deck', { deck: ack.deck, version: ack.deckVersion, initial: true });
      fire('state', ack.state);
      fire('joined', ack);
      resolve(ack);
    });
  });

  // Note the deck version the server reported (event or ack). Versions only grow.
  ctx.noteVersion = (v) => { if (Number.isFinite(v) && v > ctx.deckVersion) ctx.deckVersion = v; };

  socket.on('connect', () => {
    if (ctx.kicked) { socket.disconnect(); return; } ctx.connected = true; ctx.ready = false; fire('connection', true); join(); });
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
  socket.on('presence', (list) => { ctx.presence = Array.isArray(list) ? list : []; fire('presence', ctx.presence); });
  socket.on('metrics:ping', (p) => socket.emit('metrics:pong', p));
  // Addressed messages: { id, text, at, from: { id, role, name }, to }. Kept newest-last, max 200.
  socket.on('msg', (m) => {
    if (!m?.id || ctx.messages.some((x) => x.id === m.id)) return;
    ctx.msgSupported = true;
    ctx.messages = [...ctx.messages, m].slice(-200);
    fire('msg', m);
    fire('messages', ctx.messages);
  });
  // Removed by the crew: show the full-screen notice and stop reconnecting.
  socket.on('kicked', (p) => kick(p || {}));
  // The deck was deleted (owner or admin): stop reconnecting and say so.
  socket.on('deck:deleted', () => kick({ deleted: true }));

  function kick(p) {
    if (ctx.kicked) return;
    ctx.kicked = { blocked: !!p.blocked, minutes: Number(p.minutes) || null, deleted: !!p.deleted };
    try { socket.io.reconnection(false); } catch { /* old client */ }
    socket.disconnect();
    fire('kicked', ctx.kicked);
    if (kickedScreen) showKicked(ctx.kicked);
  }

  ctx.on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); return ctx; };
  ctx.emit = (ev, payload = {}) => new Promise((resolve) => socket.timeout(8000).emit(ev, payload, (err, ack) => resolve(err ? { ok: false, error: 'timeout' } : ack)));
  // Re-read the message log (msg:history). Resolves to the list, or null on an older server.
  ctx.loadMessages = async () => {
    const r = await ctx.emit('msg:history', {});
    if (!r?.ok || !Array.isArray(r.messages)) return null;
    ctx.msgSupported = true;
    ctx.messages = r.messages.slice(-200);
    fire('messages', ctx.messages);
    return ctx.messages;
  };
  ctx.setCreds = (c) => { creds = { ...creds, ...c }; if (c.key) sessionStorage.setItem(`ss_key_${token}`, c.key); if (c.pin) sessionStorage.setItem(`ss_pin_${token}`, c.pin); socket.disconnect().connect(); };
  ctx.serverNow = () => Date.now() + ctx.clockOffset;
  // Server timestamp → this client's clock (e.g. state.programSince for live countdowns).
  ctx.toLocalTime = (serverMs) => (Number.isFinite(serverMs) ? serverMs - ctx.clockOffset : null);
  return ctx;
}

// Full-screen "removed by the crew" notice. Inline styles, so it works on every page (editor included)
// whatever CSS is loaded. "Try again" reloads the page (a block expires on the server).
// deleted: the deck itself was deleted; the button goes to the home page instead.
export function showKicked({ blocked = false, minutes = null, deleted = false } = {}) {
  if (typeof document === 'undefined' || document.getElementById('ssKicked')) return;
  const el = document.createElement('div');
  el.id = 'ssKicked';
  el.className = 'kicked-screen';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-modal', 'true');
  el.dataset.noHotkey = '';
  el.dataset.noGesture = '';
  Object.assign(el.style, {
    position: 'fixed', inset: '0', zIndex: '100000', display: 'grid', placeItems: 'center', padding: '24px',
    background: 'rgba(4, 6, 12, .97)', color: '#fff', textAlign: 'center', font: '500 16px/1.5 system-ui, sans-serif', touchAction: 'manipulation',
  });
  const title = deleted ? 'This presentation was deleted' : blocked ? 'You were blocked by the crew' : 'You were removed by the crew';
  const sub = deleted ? 'Its owner deleted it, so there is nothing more to show here.' : blocked
    ? (minutes ? `This screen is blocked for ${minutes} min. Ask the crew if you think this is a mistake.` : 'This screen is blocked for a while. Ask the crew if you think this is a mistake.')
    : 'This screen was disconnected and will not reconnect on its own.';
  el.innerHTML = `<div style="max-width:520px;display:grid;gap:14px;justify-items:center">
    <div style="font-size:52px;line-height:1" aria-hidden="true">${deleted ? '🗑' : '⛔'}</div>
    <h1 style="margin:0;font:800 clamp(22px,4vw,34px)/1.2 system-ui,sans-serif"></h1>
    <p style="margin:0;color:#aab3cc"></p>
    <button type="button" style="min-height:44px;min-width:44px;padding:10px 20px;border-radius:10px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer">${deleted ? 'Go to the home page' : 'Try again'}</button>
  </div>`;
  el.querySelector('h1').textContent = title;
  el.querySelector('p').textContent = sub;
  el.querySelector('button').addEventListener('click', () => { if (deleted) location.href = '/'; else location.reload(); });
  // Swallow keys so screen hotkeys stop doing anything behind the notice.
  window.addEventListener('keydown', (e) => { if (document.getElementById('ssKicked')) { e.stopImmediatePropagation(); } }, true);
  document.body.appendChild(el);
}

// Find a slide by position {slideId, temp}.
export function slideAt(deck, pos) {
  if (!deck || !pos?.slideId) return null;
  return (pos.temp ? deck.tempSlides : deck.slides).find((s) => s.id === pos.slideId) || null;
}
