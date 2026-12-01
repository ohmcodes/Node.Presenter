// Text effects (element.style.effect). Pure CSS where possible so they cost nothing at runtime and
// survive scaling; curved text swaps the body for an SVG textPath.
import { escapeHtml, textOf, safeColor } from './sanitize.js';

export const EFFECTS = ['neon', 'gradient', 'outline', 'extrude', 'chrome', 'glitch', 'long-shadow', 'curved', 'typewriter', 'highlight',
  'rainbow', 'shimmer', 'neon-flicker', 'glow-pulse'];
// Effects that use effectColor2 (the inspector shows a second colour for these).
export const TWO_COLOR_EFFECTS = ['gradient', 'glitch', 'shimmer'];

const c1 = (s) => safeColor(s.effectColor, 'var(--deck-accent)');
const c2 = (s) => safeColor(s.effectColor2, 'var(--deck-accent-2)');

// Builds stacked text-shadows: n copies offset by (dx,dy)·i.
const stack = (n, dx, dy, color, blur = 0) => Array.from({ length: n }, (_, i) => `${dx * (i + 1)}px ${dy * (i + 1)}px ${blur}px ${color}`).join(',');

// body: the element that holds the (sanitized) rich text. style: effective element style.
// opts.animate=false for thumbs/editing, so typewriter shows full text.
export function applyTextEffect(body, style, { animate = true, w = 0, h = 0 } = {}) {
  const fx = style.effect;
  if (!fx) return;
  body.classList.add('ss-fx', `ss-fx-${fx}`);
  const s = body.style;
  switch (fx) {
    case 'neon': {
      const c = c1(style);
      s.textShadow = `0 0 .04em #fff, 0 0 .12em ${c}, 0 0 .3em ${c}, 0 0 .6em ${c}, 0 0 1.1em ${c}`;
      break;
    }
    case 'gradient':
      s.backgroundImage = `linear-gradient(100deg, ${c1(style)}, ${c2(style)})`;
      break;
    case 'outline':
      s.webkitTextStroke = `max(2px, .035em) ${c1(style)}`;
      break;
    case 'extrude':
      s.textShadow = stack(10, 1, 1, c1(style));
      break;
    case 'long-shadow':
      s.textShadow = stack(48, 1, 1, c1(style));
      break;
    case 'chrome':
      break; // all CSS (render.css)
    case 'glitch':
      body.dataset.text = textOf(body.innerHTML);
      s.setProperty('--fx-c1', c1(style));
      s.setProperty('--fx-c2', c2(style));
      break;
    case 'highlight': {
      const hl = document.createElement('span');
      hl.className = 'ss-fx-hl';
      hl.style.setProperty('--fx-c1', c1(style));
      hl.append(...body.childNodes);
      body.appendChild(hl);
      break;
    }
    case 'typewriter': {
      const n = Math.max(1, textOf(body.innerHTML).length);
      s.setProperty('--tw-steps', String(n));
      s.setProperty('--tw-dur', `${Math.min(6, 0.06 * n + 0.3).toFixed(2)}s`);
      if (animate) body.classList.add('ss-fx-typing');
      break;
    }
    case 'curved':
      curved(body, style, w, h);
      break;
    // Animated effects: CSS keyframes in render.css (paused in thumbnails and for prefers-reduced-motion).
    case 'rainbow':
      break;
    case 'shimmer':
      s.setProperty('--fx-c1', safeColor(style.effectColor, 'var(--deck-text)'));
      s.setProperty('--fx-c2', safeColor(style.effectColor2, '#ffffff'));
      break;
    case 'neon-flicker':
    case 'glow-pulse': {
      const c = c1(style);
      s.setProperty('--fx-c1', c);
      if (fx === 'neon-flicker') s.textShadow = `0 0 .04em #fff, 0 0 .12em ${c}, 0 0 .3em ${c}, 0 0 .6em ${c}, 0 0 1.1em ${c}`;
      break;
    }
    default:
  }
}

// Replaces the body with an arc of text. style.curve (−1..1) bends up/down; default 0.35.
function curved(body, style, w, h) {
  const text = textOf(body.innerHTML).replace(/\s+/g, ' ').trim();
  w = Number(w) || 100; h = Number(h) || 100;
  const bend = Number.isFinite(Number(style.curve)) ? Math.max(-1, Math.min(1, Number(style.curve))) : 0.35;
  const size = Number.isFinite(Number(style.fontSize)) && Number(style.fontSize) > 0 ? Number(style.fontSize) : 48;
  const pad = size * 0.6;
  const y0 = bend >= 0 ? h - size * 0.4 : size * 1.1;
  const ctrl = y0 - bend * h * 1.6;
  const id = `arc-${Math.random().toString(36).slice(2, 9)}`;
  body.innerHTML = `<svg class="ss-curved" viewBox="0 0 ${w} ${h}" width="100%" height="100%" overflow="visible">
    <path id="${id}" d="M${pad} ${y0} Q${w / 2} ${ctrl} ${w - pad} ${y0}" fill="none"/>
    <text style="fill:currentColor" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${escapeHtml(text)}</textPath></text></svg>`;
}
