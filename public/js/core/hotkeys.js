// Configurable hotkeys shared by editor, presenter, view and live.
// Bindings are stored per browser in localStorage ('ss_hotkeys'). Mouse buttons are 'Mouse0' (left)
// and 'Mouse2' (right). Presentation clickers send PageUp/PageDown, so they work out of the box.
export const ACTIONS = {
  next: 'Next slide / step',
  prev: 'Previous slide / step',
  first: 'First slide',
  last: 'Last slide',
  blackout: 'Toggle blackout',
  fullscreen: 'Toggle fullscreen',
  take: 'Take (Preview → Program)',
  hold: 'Toggle hold screen',
  freeze: 'Toggle freeze',
};

export const DEFAULT_BINDINGS = {
  next: ['ArrowRight', 'KeyD', 'Space', 'PageDown', 'Enter', 'Mouse0'],
  prev: ['ArrowLeft', 'KeyA', 'PageUp', 'Mouse2'],
  first: ['Home'],
  last: ['End'],
  blackout: ['KeyB', 'Period'],
  fullscreen: ['KeyF'],
  take: ['KeyT'],
  hold: ['KeyH'],
  freeze: ['KeyZ'],
};

const KEY = 'ss_hotkeys';
export function loadBindings() {
  try { return { ...DEFAULT_BINDINGS, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { ...DEFAULT_BINDINGS }; }
}
export function saveBindings(b) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode */ } }
export function resetBindings() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } return { ...DEFAULT_BINDINGS }; }

const isTyping = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// handlers: { next: fn, prev: fn, ... }. options.mouse = true enables click bindings (live/presenter);
// options.target restricts mouse bindings to clicks inside that element.
export function bindHotkeys(handlers, { mouse = false, target = document } = {}) {
  let bindings = loadBindings();
  const lookup = (code) => Object.keys(bindings).find((a) => bindings[a]?.includes(code) && handlers[a]);
  const onKey = (e) => {
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const action = lookup(e.code);
    if (!action) return;
    e.preventDefault();
    handlers[action](e);
  };
  const onMouse = (e) => {
    if (!mouse || isTyping(e.target) || e.target.closest?.('button, a, input, [data-no-hotkey]')) return;
    if (touchedRecently()) return; // emulated mouse event after a tap: touch gestures handle taps
    const action = lookup(`Mouse${e.button}`);
    if (!action) return;
    e.preventDefault();
    handlers[action](e);
  };
  const noMenu = (e) => { if (mouse && lookup('Mouse2')) e.preventDefault(); };
  window.addEventListener('keydown', onKey);
  target.addEventListener('mouseup', onMouse);
  target.addEventListener('contextmenu', noMenu);
  const onStorage = (e) => { if (e.key === KEY) bindings = loadBindings(); };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('keydown', onKey);
    target.removeEventListener('mouseup', onMouse);
    target.removeEventListener('contextmenu', noMenu);
    window.removeEventListener('storage', onStorage);
  };
}

export function prettyCode(code) {
  return ({ Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Space: 'Space', Period: '.' })[code]
    || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '→ ').replace('→ Left', '←').replace('→ Right', '→').replace('→ Up', '↑').replace('→ Down', '↓');
}

// Fullscreen helper (hides the browser UI on projectors).
export function toggleFullscreen(el = document.documentElement) {
  if (document.fullscreenElement) return document.exitFullscreen();
  return el.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

// ---------- Touch gestures (phones and tablets) ----------------------------------------------------
// Each gesture maps to one action (or 'none') and can be switched off. Stored per browser in
// localStorage ('ss_touch') as { gestures: { swipeLeft: { on, action }, ... }, bar: 'auto'|'on'|'off' }.
// 'bar' is the floating touch control bar on /live (auto = only on touch screens).
export const GESTURES = {
  swipeLeft: 'Swipe left',
  swipeRight: 'Swipe right',
  swipeUp: 'Swipe up',
  swipeDown: 'Swipe down',
  tapRight: 'Tap right third',
  tapLeft: 'Tap left third',
  twoFingerTap: 'Two-finger tap',
  longPress: 'Long press',
  doubleTap: 'Double tap',
};
export const TOUCH_ACTIONS = {
  none: '(nothing)', next: ACTIONS.next, prev: ACTIONS.prev, first: ACTIONS.first, last: ACTIONS.last,
  blackout: ACTIONS.blackout, freeze: ACTIONS.freeze, hold: ACTIONS.hold, fullscreen: ACTIONS.fullscreen,
};
export const DEFAULT_TOUCH = {
  gestures: {
    swipeLeft: { on: true, action: 'next' },
    swipeRight: { on: true, action: 'prev' },
    swipeUp: { on: false, action: 'none' },
    swipeDown: { on: true, action: 'freeze' },
    tapRight: { on: false, action: 'next' },
    tapLeft: { on: false, action: 'prev' },
    twoFingerTap: { on: true, action: 'blackout' },
    longPress: { on: true, action: 'hold' },
    doubleTap: { on: true, action: 'fullscreen' },
  },
  bar: 'auto',
};
const TOUCH_KEY = 'ss_touch';
const cloneTouch = (t) => JSON.parse(JSON.stringify(t));
export function normalizeTouch(v) {
  const out = cloneTouch(DEFAULT_TOUCH);
  for (const g of Object.keys(GESTURES)) {
    const s = v?.gestures?.[g];
    if (!s) continue;
    if (typeof s.on === 'boolean') out.gestures[g].on = s.on;
    if (Object.hasOwn(TOUCH_ACTIONS, s.action)) out.gestures[g].action = s.action;
  }
  if (['auto', 'on', 'off'].includes(v?.bar)) out.bar = v.bar;
  return out;
}
export function loadTouch() {
  try { return normalizeTouch(JSON.parse(localStorage.getItem(TOUCH_KEY))); } catch { return cloneTouch(DEFAULT_TOUCH); }
}
export function saveTouch(t) { try { localStorage.setItem(TOUCH_KEY, JSON.stringify(normalizeTouch(t))); } catch { /* private mode */ } }
export function resetTouch() { try { localStorage.removeItem(TOUCH_KEY); } catch { /* ignore */ } return cloneTouch(DEFAULT_TOUCH); }

// Recent touch: the browser follows a tap with emulated mouse events; bindHotkeys ignores those so a
// tap is not also a "Left click = Next".
let lastTouchAt = 0;
if (typeof window !== 'undefined') window.addEventListener('touchstart', () => { lastTouchAt = Date.now(); }, { passive: true, capture: true });
export const touchedRecently = (ms = 800) => Date.now() - lastTouchAt < ms;

// Pure classifier (exported for tests). Input { dx, dy, dt, maxTouches, moved }.
// Returns 'twoFingerTap' | 'swipeLeft' | 'swipeRight' | 'swipeUp' | 'swipeDown' | 'tap' | null.
export const SWIPE_MIN = 50;
export function classifyGesture({ dx = 0, dy = 0, dt = 0, maxTouches = 1, moved = false } = {}) {
  if (maxTouches >= 2) return !moved && dt < 500 ? 'twoFingerTap' : null;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) >= SWIPE_MIN && dt < 900) {
    if (ax > ay * 1.5) return dx < 0 ? 'swipeLeft' : 'swipeRight';
    if (ay > ax * 1.5) return dy > 0 ? 'swipeDown' : 'swipeUp';
    return null; // diagonal: ignore
  }
  if (!moved && dt < 400) return 'tap';
  return null;
}

// Tap x → zone of the surface box: 'tapLeft' (left third), 'tapRight' (right third) or null (middle).
export function tapZone(x, rect) {
  if (!rect?.width) return null;
  const f = (x - rect.left) / rect.width;
  return f < 1 / 3 ? 'tapLeft' : f > 2 / 3 ? 'tapRight' : null;
}

// Bind touch gestures on `target`. handlers: { next, prev, blackout, ... } (ACTIONS names).
//   allow(gesture, action) → false skips it (e.g. no nav access on a public screen).
//   zoneSelector: the element (closest to the touch) whose box defines the left/right thirds.
//   ignore: touches that start inside these elements are left alone (buttons, notes, menus).
//   onFire(gesture, action): feedback hook.
// Two-finger taps and swipes are only reliable where CSS `touch-action: none` is set on the surface.
export function bindTouch(handlers, { target = document.body, allow = () => true, zoneSelector = null, ignore = 'button, a, input, select, textarea, label, details, [data-no-gesture], [data-no-hotkey]', onFire = null } = {}) {
  let cfg = loadTouch();
  const LONG_MS = 600, DOUBLE_MS = 300, MOVE_PX = 12;
  let g = null;
  let longTimer = null;
  let pendingTap = null; // { timer, x, y, at }

  const enabled = (gesture) => {
    const s = cfg.gestures[gesture];
    return !!(s?.on && s.action !== 'none' && handlers[s.action] && allow(gesture, s.action));
  };
  const run = (gesture) => {
    if (!enabled(gesture)) return false;
    const action = cfg.gestures[gesture].action;
    try { handlers[action](); } catch (e) { console.error(e); }
    onFire?.(gesture, action);
    return true;
  };

  const onStart = (e) => {
    if (e.target.closest?.(ignore)) { g = null; clearTimeout(longTimer); return; }
    const t = e.touches[0];
    if (!g) {
      const zoneEl = (zoneSelector && e.target.closest?.(zoneSelector)) || target;
      g = { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, t0: Date.now(), max: e.touches.length, moved: false, fired: false, rect: zoneEl.getBoundingClientRect?.() };
    }
    g.max = Math.max(g.max, e.touches.length);
    clearTimeout(longTimer);
    if (g.max === 1) {
      longTimer = setTimeout(() => {
        if (g && !g.moved && !g.fired && g.max === 1 && run('longPress')) { g.fired = true; try { navigator.vibrate?.(30); } catch { /* ignore */ } }
      }, LONG_MS);
    }
  };
  const onMove = (e) => {
    if (!g) return;
    const t = e.touches[0];
    g.x = t.clientX; g.y = t.clientY;
    if (Math.hypot(g.x - g.x0, g.y - g.y0) > MOVE_PX) { g.moved = true; clearTimeout(longTimer); }
    if (e.cancelable) e.preventDefault(); // no page scroll / pull-to-refresh while gesturing on the slide
  };
  const onEnd = (e) => {
    if (!g) return;
    if (e.touches.length > 0) return; // wait until every finger is up
    clearTimeout(longTimer);
    const cur = g; g = null;
    if (cur.fired) { if (e.cancelable) e.preventDefault(); return; }
    const t = e.changedTouches[0];
    if (cur.max === 1 && t) { cur.x = t.clientX; cur.y = t.clientY; }
    const kind = classifyGesture({ dx: cur.x - cur.x0, dy: cur.y - cur.y0, dt: Date.now() - cur.t0, maxTouches: cur.max, moved: cur.moved });
    if (!kind) return;
    if (kind !== 'tap') { if (run(kind) && e.cancelable) e.preventDefault(); return; }
    // Taps: a double tap wins over the single-tap zones when both are on.
    const zone = tapZone(cur.x, cur.rect);
    const now = Date.now();
    if (pendingTap && now - pendingTap.at < DOUBLE_MS && Math.hypot(cur.x - pendingTap.x, cur.y - pendingTap.y) < 40) {
      clearTimeout(pendingTap.timer); pendingTap = null;
      run('doubleTap');
      return;
    }
    const single = () => { pendingTap = null; if (zone) run(zone); };
    if (enabled('doubleTap')) pendingTap = { timer: setTimeout(single, DOUBLE_MS), x: cur.x, y: cur.y, at: now };
    else single();
  };
  const onCancel = () => { clearTimeout(longTimer); g = null; };
  const noMenu = (e) => { if (touchedRecently(1500) && !e.target.closest?.(ignore) && enabled('longPress')) e.preventDefault(); };
  const onStorage = (e) => { if (e.key === TOUCH_KEY) cfg = loadTouch(); };

  target.addEventListener('touchstart', onStart, { passive: true });
  target.addEventListener('touchmove', onMove, { passive: false });
  target.addEventListener('touchend', onEnd, { passive: false });
  target.addEventListener('touchcancel', onCancel, { passive: true });
  target.addEventListener('contextmenu', noMenu);
  window.addEventListener('storage', onStorage);
  return {
    reload: () => { cfg = loadTouch(); },
    get config() { return cfg; },
    destroy() {
      clearTimeout(longTimer); clearTimeout(pendingTap?.timer);
      target.removeEventListener('touchstart', onStart);
      target.removeEventListener('touchmove', onMove);
      target.removeEventListener('touchend', onEnd);
      target.removeEventListener('touchcancel', onCancel);
      target.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('storage', onStorage);
    },
  };
}

// Small transient label ("▶ Next") so a gesture visibly did something.
const FEEDBACK = { next: '▶ Next', prev: '◀ Prev', first: '⏮ First', last: '⏭ Last', blackout: '■ Blackout', freeze: '❄ Freeze', hold: '⏸ Hold', fullscreen: '⛶ Fullscreen' };
export function gestureFeedback(_gesture, action) {
  if (typeof document === 'undefined') return;
  let el = document.querySelector('.gesture-fb');
  if (!el) { el = document.createElement('div'); el.className = 'gesture-fb'; el.setAttribute('aria-hidden', 'true'); document.body.appendChild(el); }
  el.textContent = FEEDBACK[action] || action;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
