// UI theme: dark/light + accent colour, stored per browser. Applies CSS variables on <html>.
// (This is the *app* chrome theme. Slide/deck themes live in deck.settings and assets/templates/themes.json.)
const KEY = 'ss_ui_theme';
// Kept for older callers: the preset hex values.
export const ACCENTS = ['#00e5ff', '#ff2bd6', '#39ff14', '#ffb300', '#7c4dff', '#ff3d00', '#2979ff', '#00bfa5', '#ff7a3d'];

export function loadTheme() {
  try { return { mode: 'dark', accent: ACCENTS[0], ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { mode: 'dark', accent: ACCENTS[0] }; }
}

export function applyTheme(t = loadTheme()) {
  const root = document.documentElement;
  root.dataset.theme = t.mode === 'light' ? 'light' : 'dark';
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent-rgb', hexToRgb(t.accent).join(','));
  return t;
}

export function saveTheme(t) { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* ignore */ } applyTheme(t); }
export function toggleMode() { const t = loadTheme(); t.mode = t.mode === 'light' ? 'dark' : 'light'; saveTheme(t); return t; }
export function setAccent(accent) { const t = loadTheme(); t.accent = accent; saveTheme(t); return t; }

export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Named accent presets for the UI chrome (theme switcher dropdown).
export const ACCENT_PRESETS = [
  { name: 'Cyan', hex: '#00e5ff' }, { name: 'Magenta', hex: '#ff2bd6' }, { name: 'Lime', hex: '#39ff14' },
  { name: 'Amber', hex: '#ffb300' }, { name: 'Violet', hex: '#7c4dff' }, { name: 'Red', hex: '#ff3d00' },
  { name: 'Blue', hex: '#2979ff' }, { name: 'Teal', hex: '#00bfa5' }, { name: 'Orange', hex: '#ff7a3d' },
];
const presetName = (hex) => ACCENT_PRESETS.find((p) => p.hex.toLowerCase() === String(hex).toLowerCase())?.name || 'Custom';

// Small theme switcher widget: dark/light toggle + accent preset dropdown (swatch + name; "Custom…"
// opens a colour input). Compact enough for every screen's top bar. Mount on any empty element.
export function mountThemeSwitcher(el) {
  if (!el) return;
  const t = loadTheme();
  el.classList.add('theme-switcher');
  el.innerHTML = `<button class="btn icon" data-act="mode" type="button" title="Dark / light">${t.mode === 'light' ? '☾' : '☀'}</button>
    <div class="accent-pick">
      <button class="btn accent-btn" type="button" aria-haspopup="listbox" aria-expanded="false" title="Accent colour">
        <span class="accent-sw"></span><span class="accent-name"></span><span class="accent-caret" aria-hidden="true">▾</span>
      </button>
      <div class="accent-menu hidden" role="listbox" aria-label="Accent colour">
        ${ACCENT_PRESETS.map((p) => `<button type="button" role="option" class="accent-opt" data-accent="${p.hex}"><span class="accent-sw" style="--c:${p.hex}"></span>${p.name}</button>`).join('')}
        <button type="button" role="option" class="accent-opt" data-act="custom"><span class="accent-sw accent-sw-custom"></span>Custom…</button>
      </div>
      <input type="color" class="accent-color" value="${t.accent}" tabindex="-1" aria-label="Custom accent colour">
    </div>`;
  const btn = el.querySelector('.accent-btn');
  const menu = el.querySelector('.accent-menu');
  const color = el.querySelector('.accent-color');
  const show = (hex) => {
    btn.querySelector('.accent-sw').style.setProperty('--c', hex);
    btn.querySelector('.accent-name').textContent = presetName(hex);
    menu.querySelectorAll('[data-accent]').forEach((o) => o.setAttribute('aria-selected', String(o.dataset.accent.toLowerCase() === hex.toLowerCase())));
  };
  const open = (on) => {
    menu.classList.toggle('hidden', !on);
    btn.setAttribute('aria-expanded', String(on));
    if (on) {
      // Keep the menu inside the viewport (the switcher sits at the right edge of most top bars).
      menu.style.left = ''; menu.style.right = '0';
      const r = menu.getBoundingClientRect();
      if (r.left < 8) { menu.style.right = 'auto'; menu.style.left = '0'; }
      (menu.querySelector('[aria-selected="true"]') || menu.firstElementChild)?.focus();
    }
  };
  show(t.accent);
  btn.addEventListener('click', () => open(menu.classList.contains('hidden')));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'mode') { const n = toggleMode(); b.textContent = n.mode === 'light' ? '☾' : '☀'; }
    if (b.dataset.accent) { setAccent(b.dataset.accent); show(b.dataset.accent); color.value = b.dataset.accent; open(false); btn.focus(); }
    if (b.dataset.act === 'custom') { open(false); color.click(); }
  });
  menu.addEventListener('keydown', (e) => {
    const opts = [...menu.querySelectorAll('.accent-opt')];
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); open(false); btn.focus(); }
  });
  document.addEventListener('mousedown', (e) => { if (!el.contains(e.target)) open(false); });
  color.addEventListener('input', () => { setAccent(color.value); show(color.value); });
}

applyTheme();
