// UI theme: dark/light + accent colour, stored per browser. Applies CSS variables on <html>.
// (This is the *app* chrome theme. Slide/deck themes live in deck.settings and assets/templates/themes.json.)
const KEY = 'ss_ui_theme';
export const ACCENTS = ['#00e5ff', '#7c4dff', '#ff2bd6', '#39ff14', '#ffb300', '#ff3d00', '#2979ff', '#00e676'];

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

// Small theme switcher widget: <div data-theme-switcher></div>
export function mountThemeSwitcher(el) {
  if (!el) return;
  const t = loadTheme();
  el.classList.add('theme-switcher');
  el.innerHTML = `<button class="btn icon" data-act="mode" title="Dark / light">${t.mode === 'light' ? '☾' : '☀'}</button>
    <div class="accent-row">${ACCENTS.map((a) => `<button class="accent-dot" data-accent="${a}" style="--c:${a}" title="${a}"></button>`).join('')}
    <input type="color" value="${t.accent}" title="Custom accent"></div>`;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'mode') { const n = toggleMode(); b.textContent = n.mode === 'light' ? '☾' : '☀'; }
    if (b.dataset.accent) setAccent(b.dataset.accent);
  });
  el.querySelector('input[type=color]').addEventListener('input', (e) => setAccent(e.target.value));
}

applyTheme();
