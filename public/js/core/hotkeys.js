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
