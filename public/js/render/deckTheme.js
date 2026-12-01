// Deck theme: --deck-* CSS variables, font stacks, font loading and background resolution.
import { catalogSync, getSvgText, fetchSvgText } from './catalog.js';
import { uniquifySvgIds, safeUrl } from './sanitize.js';

const DEFAULT_VARS = {
  '--deck-bg': '#05060f', '--deck-text': '#eaf6ff', '--deck-muted': '#8ea4c8', '--deck-accent': '#00e5ff', '--deck-accent-2': '#7c4dff',
};
const GENERIC = { 'sans-serif': 'system-ui, "Segoe UI", Roboto, sans-serif', serif: 'Georgia, "Times New Roman", serif', monospace: 'ui-monospace, Consolas, monospace', cursive: '"Comic Sans MS", cursive', display: 'system-ui, sans-serif', handwriting: 'cursive' };

// "Orbitron" → "'Orbitron', system-ui, sans-serif". CSS var() values pass through (they already
// resolve to a stack). Unknown fonts still get a generic fallback so missing woff2 files degrade nicely.
export function fontStack(family) {
  if (!family) return '';
  const f = String(family).trim();
  if (f.startsWith('var(') || f.includes(',')) return f;
  const meta = catalogSync()?.byId.fonts.get(f);
  const fb = GENERIC[meta?.fallback] || GENERIC[meta?.category] || GENERIC['sans-serif'];
  return `'${f.replace(/'/g, '')}', ${fb}`;
}

export function themeVars(deck) {
  const s = deck?.settings || {};
  const theme = catalogSync()?.byId.themes.get(s.theme);
  const vars = { ...DEFAULT_VARS, ...(theme?.vars || {}) };
  if (s.accent) vars['--deck-accent'] = s.accent;
  if (s.accent2) vars['--deck-accent-2'] = s.accent2;
  vars['--deck-font-heading'] = fontStack(s.fontHeading || 'Orbitron');
  vars['--deck-font-body'] = fontStack(s.fontBody || 'Inter');
  return vars;
}

export function applyDeckTheme(el, deck) {
  if (!el) return;
  for (const [k, v] of Object.entries(themeVars(deck))) el.style.setProperty(k, v);
}

// One stylesheet with every @font-face; browsers only download the families actually used.
let fontsLinked = false;
export function ensureFontCss() {
  if (fontsLinked || typeof document === 'undefined') return;
  fontsLinked = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/assets/fonts/fonts.css';
  document.head.appendChild(link);
}

export function deckFonts(deck) {
  const set = new Set();
  const add = (f) => { if (f && !String(f).startsWith('var(')) set.add(String(f).split(',')[0].replace(/['"]/g, '').trim()); };
  add(deck?.settings?.fontHeading); add(deck?.settings?.fontBody);
  const styles = catalogSync()?.byId.textStyles;
  for (const s of [...(deck?.slides || []), ...(deck?.tempSlides || [])]) {
    for (const e of s.elements || []) { add(e.style?.fontFamily); if (e.style?.textStyle) add(styles?.get(e.style.textStyle)?.style?.fontFamily); }
  }
  return [...set];
}

// Inject the font CSS and wait (max 2.5 s) for the deck's families. Resolves even if fonts fail:
// slides then render with the fallback stack.
export function loadDeckFonts(deck) {
  ensureFontCss();
  if (!document.fonts?.load) return Promise.resolve();
  const loads = deckFonts(deck).map((f) => document.fonts.load(`400 48px '${f}'`).catch(() => null));
  return Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 2500))]);
}

// ---- backgrounds -----------------------------------------------------------------------------------
// Fills `layer` (absolutely positioned, full stage) for a Background object.
export function paintBackground(layer, bg, { thumb = false, muted = true } = {}) {
  layer.className = 'ss-bg';
  layer.innerHTML = '';
  layer.style.cssText = '';
  const b = bg || { type: 'color', value: 'var(--deck-bg)' };
  const fit = b.fit === 'contain' ? 'contain' : 'cover';
  switch (b.type) {
    case 'gradient': layer.style.background = String(b.value || ''); break;
    case 'image': { const u = safeUrl(b.value, { allowData: true }); layer.style.background = `var(--deck-bg) center / ${fit} no-repeat`; if (u) layer.style.backgroundImage = `url("${u.replace(/"/g, '%22')}")`; break; }
    case 'video': {
      const u = safeUrl(b.value);
      layer.style.background = 'var(--deck-bg)';
      if (u) {
        const v = document.createElement('video');
        Object.assign(v, { src: u, muted: true, loop: true, playsInline: true, autoplay: !thumb, preload: thumb ? 'metadata' : 'auto' });
        v.muted = true;
        v.style.objectFit = fit;
        layer.appendChild(v);
      }
      break;
    }
    case 'template': paintTemplate(layer, b.value, { thumb }); break;
    default: layer.style.background = String(b.value || 'var(--deck-bg)');
  }
  if (b.dim > 0) {
    const dim = document.createElement('div');
    dim.className = 'ss-bg-dim';
    dim.style.opacity = String(Math.min(1, Number(b.dim)));
    layer.appendChild(dim);
  }
  void muted;
}

// Animated template backgrounds (backgrounds.json `animated: true`, category "animated") are SVGs with
// internal CSS keyframes and/or SMIL. They are inlined like every template SVG, so both play. Thumbnails
// and prefers-reduced-motion hold them still: CSS animations are paused by render.css, SMIL here.
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function holdStill(layer) {
  layer.querySelectorAll('svg').forEach((svg) => { try { svg.pauseAnimations?.(); svg.setCurrentTime?.(0); } catch { /* not an SVGSVGElement */ } });
}

function paintTemplate(layer, id, { thumb = false } = {}) {
  layer.style.background = 'var(--deck-bg)';
  const meta = catalogSync()?.byId.backgrounds.get(id);
  if (meta?.animated) layer.classList.add('ss-bg-animated');
  if (meta?.kind === 'css') { layer.style.background = meta.src; return; }
  // Convention fallback lets the renderer work before the catalogue has loaded.
  const url = meta?.src || `/assets/templates/backgrounds/${String(id).replace(/[^a-z0-9_-]/gi, '')}.svg`;
  const put = (text) => {
    if (!text) return;
    layer.insertAdjacentHTML('afterbegin', uniquifySvgIds(text));
    if (thumb || reducedMotion()) holdStill(layer);
  };
  const cached = getSvgText(url);
  if (cached) put(cached);
  else fetchSvgText(url).then((t) => { if (layer.dataset.bgId === id) put(t); });
  layer.dataset.bgId = id;
}
