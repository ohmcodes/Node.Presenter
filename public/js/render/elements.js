// Element builders: one function per element type. Every element becomes
//   div.ss-el[data-id]  (position, size, rotation, z, opacity)
//     div.ss-anim       (target of entrance/exit/motion animations, so they compose with rotation)
//       …type content…
// ctx: { thumb, interactive, edit, live: [], catalog }
import { sanitizeHtml, sanitizeSvg, safeUrl, safeColor, escapeHtml } from './sanitize.js';
import { applyTextEffect } from './effects.js';
import { chartSvg } from './charts.js';
import { highlight } from './code.js';
import { fontStack } from './deckTheme.js';
import { catalogSync } from './catalog.js';

const px = (v) => (v == null || v === '' ? '' : (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v)) ? `${v}px` : String(v)));
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : d);

// Element style merged on top of its text-style preset (if any).
export function effectiveStyle(el) {
  const preset = el.style?.textStyle ? catalogSync()?.byId.textStyles.get(el.style.textStyle)?.style : null;
  return { ...(preset || {}), ...(el.style || {}) };
}

export function buildElement(el, ctx) {
  const node = document.createElement('div');
  node.className = `ss-el ss-${el.type}`;
  node.dataset.id = el.id;
  placeElement(node, el);
  // element.hidden: kept on the editor canvas (faded, see editor.css) but skipped by every other render
  // (live, presenter, monitors, thumbnails, export).
  if (el.hidden) {
    node.dataset.elHidden = '1';
    if (!ctx?.edit || ctx?.thumb) node.style.display = 'none';
  }
  const anim = document.createElement('div');
  anim.className = 'ss-anim';
  node.appendChild(anim);
  const style = effectiveStyle(el);
  try {
    (BUILDERS[el.type] || buildText)(anim, el, style, ctx);
  } catch (e) {
    console.warn('element render failed', el.type, e);
    anim.innerHTML = '<div class="ss-placeholder">⚠</div>';
  }
  return node;
}

export function placeElement(node, el) {
  const s = node.style;
  s.left = `${num(el.x, 0)}px`;
  s.top = `${num(el.y, 0)}px`;
  s.width = `${Math.max(1, num(el.w, 100))}px`;
  s.height = `${Math.max(1, num(el.h, 100))}px`;
  s.transform = el.rotate ? `rotate(${Number(el.rotate)}deg)` : '';
  s.zIndex = String(10 + num(el.z, 1));
  s.opacity = String(num(el.opacity, 1));
}

// Shared box styling (fill/stroke/radius/shadow) for containers.
function boxStyle(target, style, { shadowAsText = false } = {}) {
  const s = target.style;
  if (style.fill) s.background = style.fill;
  if (style.stroke) s.border = `${num(style.strokeWidth, 2)}px solid ${style.stroke}`;
  if (style.radius != null) s.borderRadius = px(style.radius);
  if (style.shadow && !shadowAsText) s.boxShadow = style.shadow;
  if (style.padding != null) s.padding = px(style.padding);
}

function textStyle(target, style) {
  const s = target.style;
  if (style.fontFamily) s.fontFamily = fontStack(style.fontFamily);
  if (style.fontSize) s.fontSize = px(style.fontSize);
  if (style.fontWeight) s.fontWeight = String(style.fontWeight);
  if (style.italic) s.fontStyle = 'italic';
  if (style.underline) s.textDecoration = 'underline';
  if (style.color) s.color = style.color;
  if (style.align) s.textAlign = style.align;
  if (style.lineHeight) s.lineHeight = String(style.lineHeight);
  if (style.letterSpacing != null && style.letterSpacing !== '') s.letterSpacing = px(style.letterSpacing);
  if (style.textTransform) s.textTransform = style.textTransform;
}

function buildText(anim, el, style, ctx) {
  const box = document.createElement('div');
  box.className = 'ss-textbox';
  boxStyle(box, style, { shadowAsText: true });
  textStyle(box, style);
  box.style.justifyContent = { top: 'flex-start', bottom: 'flex-end', middle: 'center' }[style.valign] || 'flex-start';
  const body = document.createElement('div');
  body.className = 'ss-text-body';
  if (style.shadow && !style.effect) body.style.textShadow = style.shadow;
  body.innerHTML = sanitizeHtml(el.content);
  if (el.props?.live) liveText(body, el, ctx);
  applyTextEffect(body, style, { animate: !ctx.thumb && !ctx.edit, w: num(el.w, 100), h: num(el.h, 100) });
  box.appendChild(body);
  anim.appendChild(box);
}

// Live clock / countdown text (temp slides like "Break"). Updated by the stage ticker.
// ctx.startedAt is when the slide went on air (server state.programSince, already converted to this
// client's clock), so every screen counts down from the same moment.
function liveText(body, el, ctx) {
  body.dataset.live = String(el.props.live);
  ctx.live?.push({ body, el, startedAt: Number.isFinite(ctx.startedAt) ? ctx.startedAt : Date.now() });
}

// ---- shapes ------------------------------------------------------------------------------------
function shapeGeometry(kind, w, h, i, props) {
  const W = w - i, H = h - i;
  switch (kind) {
    case 'ellipse': return `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${Math.max(0, w / 2 - i)}" ry="${Math.max(0, h / 2 - i)}"/>`;
    case 'triangle': return `<path d="M${w / 2} ${i} L${W} ${H} L${i} ${H}Z"/>`;
    case 'star': {
      let d = '';
      for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.4 : 1; const a = -Math.PI / 2 + (Math.PI / 5) * k; d += `${k ? 'L' : 'M'}${w / 2 + (w / 2 - i) * r * Math.cos(a)} ${h / 2 + 0.06 * h + (h / 2 - i) * r * Math.sin(a)}`; }
      return `<path d="${d}Z"/>`;
    }
    case 'arrow': return `<path d="M${i} ${h * 0.3} H${w * 0.62} V${i} L${W} ${h / 2} L${w * 0.62} ${H} V${h * 0.7} H${i}Z"/>`;
    case 'line': return `<line x1="${i}" y1="${h / 2}" x2="${W}" y2="${h / 2}"/>`;
    case 'callout': { const r = Math.min(w, h) * 0.12; const b = h * 0.78; return `<path d="M${i + r} ${i} H${W - r} Q${W} ${i} ${W} ${i + r} V${b - r} Q${W} ${b} ${W - r} ${b} H${w * 0.42} L${w * 0.22} ${H} L${w * 0.26} ${b} H${i + r} Q${i} ${b} ${i} ${b - r} V${i + r} Q${i} ${i} ${i + r} ${i}Z"/>`; }
    case 'hexagon': return `<path d="M${w * 0.25} ${i} H${w * 0.75} L${W} ${h / 2} L${w * 0.75} ${H} H${w * 0.25} L${i} ${h / 2}Z"/>`;
    case 'polygon': {
      const pts = String(props?.points || '0.5,0 1,1 0,1').trim().split(/\s+/).map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
      return `<polygon points="${pts.map(([x, y]) => `${i + x * (w - 2 * i)},${i + y * (h - 2 * i)}`).join(' ')}"/>`;
    }
    default: { const r = Math.min(num(props?.radius, 0), w / 2, h / 2); return `<rect x="${i}" y="${i}" width="${Math.max(0, w - 2 * i)}" height="${Math.max(0, h - 2 * i)}" rx="${r}"/>`; }
  }
}

function buildShape(anim, el, style, ctx) {
  const w = num(el.w, 100), h = num(el.h, 100);
  const kind = el.props?.shape || 'rect';
  const sw = style.stroke || kind === 'line' ? num(style.strokeWidth, kind === 'line' ? 6 : 2) : 0;
  // fill/stroke go into SVG markup: only valid CSS colours (or deck vars) get through.
  const fillColor = safeColor(style.fill, 'var(--deck-accent)');
  const fill = kind === 'line' ? 'none' : fillColor;
  const stroke = style.stroke ? safeColor(style.stroke, 'none') : (kind === 'line' ? fillColor : 'none');
  const geo = shapeGeometry(kind, w, h, sw / 2, { ...el.props, radius: style.radius });
  anim.innerHTML = `<svg class="ss-shape-svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="none" overflow="visible"><g style="fill:${escapeHtml(fill)};stroke:${escapeHtml(stroke)}" stroke-width="${Number(sw) || 0}" stroke-linecap="round" stroke-linejoin="round">${geo}</g></svg>`;
  if (style.shadow) anim.style.filter = `drop-shadow(${style.shadow.replace(/^(\s*-?[\d.]+px\s+-?[\d.]+px\s+[\d.]+px)\s+-?[\d.]+px/, '$1')})`;
  if (el.content) { // optional label inside the shape
    const label = document.createElement('div');
    label.className = 'ss-textbox ss-shape-label';
    textStyle(label, { color: '#fff', align: 'center', ...style });
    label.style.justifyContent = { top: 'flex-start', bottom: 'flex-end' }[style.valign] || 'center';
    const body = document.createElement('div');
    body.className = 'ss-text-body';
    body.innerHTML = sanitizeHtml(el.content);
    applyTextEffect(body, style, { animate: !ctx.thumb && !ctx.edit, w, h });
    label.appendChild(body);
    anim.appendChild(label);
  }
}

// ---- media -------------------------------------------------------------------------------------
function placeholder(anim, icon, label) {
  anim.innerHTML = `<div class="ss-placeholder"><span class="ss-ph-icon">${icon}</span><span>${escapeHtml(label)}</span></div>`;
}

function buildImage(anim, el, style) {
  const src = safeUrl(el.props?.src, { allowData: true });
  boxStyle(anim, { ...style, fill: style.fill }, {});
  anim.classList.add('ss-clip');
  if (!src) return placeholder(anim, '🖼', 'Image');
  const img = document.createElement('img');
  img.src = src;
  img.alt = el.props?.alt || '';
  img.draggable = false;
  img.decoding = 'async';
  img.style.objectFit = el.props?.fit || 'cover';
  anim.appendChild(img);
}

function buildVideo(anim, el, style, ctx) {
  const p = el.props || {};
  const src = safeUrl(p.src);
  boxStyle(anim, style);
  anim.classList.add('ss-clip');
  if (!src) return placeholder(anim, '🎬', 'Video');
  const v = document.createElement('video');
  v.playsInline = true;
  v.style.objectFit = p.fit || 'contain';
  v.muted = ctx.thumb || ctx.edit || !!p.muted;
  v.loop = !!p.loop;
  if (ctx.thumb) { v.preload = 'metadata'; v.src = `${src}#t=${num(p.start, 0) + 0.5}`; } else {
    v.preload = 'auto';
    v.src = src;
    v.controls = !!p.controls && !ctx.edit;
    v.dataset.autoplay = p.autoplay === false ? '0' : '1';
    wireRange(v, p);
  }
  anim.appendChild(v);
}

function buildAudio(anim, el, style, ctx) {
  const p = el.props || {};
  const src = safeUrl(p.src);
  if (ctx.thumb || !src) return placeholder(anim, '🔊', src ? 'Audio' : 'Audio (no file)');
  const a = document.createElement('audio');
  a.preload = 'auto';
  a.src = src;
  a.loop = !!p.loop;
  a.muted = ctx.edit || !!p.muted;
  a.controls = !!p.controls;
  a.dataset.autoplay = p.autoplay === false ? '0' : '1';
  wireRange(a, p);
  anim.appendChild(a);
  if (!p.controls) anim.classList.add(ctx.edit ? 'ss-audio-badge' : 'ss-audio-hidden');
  if (!p.controls && ctx.edit) anim.insertAdjacentHTML('beforeend', '<div class="ss-placeholder"><span class="ss-ph-icon">🔊</span></div>');
}

// start/end trimming for media (seconds).
function wireRange(m, p) {
  const start = num(p.start, 0), end = num(p.end, 0);
  if (start) m.addEventListener('loadedmetadata', () => { m.currentTime = start; }, { once: true });
  if (end > start) m.addEventListener('timeupdate', () => { if (m.currentTime >= end) { if (m.loop) m.currentTime = start; else m.pause(); } });
}

// Play/pause every media node inside `node`. Unmuted autoplay may be refused by the browser; then we
// retry muted so at least the picture moves.
export function syncMedia(node, playing) {
  node.querySelectorAll('video, audio').forEach((m) => {
    if (m.dataset.autoplay !== '1') return;
    if (!playing) { m.pause(); return; }
    const p = m.play();
    if (p?.catch) p.catch(() => { if (!m.muted && m.tagName === 'VIDEO') { m.muted = true; m.play().catch(() => {}); } });
  });
}

// YouTube / Vimeo share links → embeddable URLs.
export function embedUrl(u) {
  const s = safeUrl(u);
  if (!/^https?:/i.test(s)) return '';
  let m = s.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/i);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0`;
  m = s.match(/vimeo\.com\/(\d+)/i);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return s;
}

function buildEmbed(anim, el, style, ctx) {
  boxStyle(anim, style);
  anim.classList.add('ss-clip');
  const src = embedUrl(el.props?.src);
  if (!src || ctx.thumb) { let host = ''; try { host = new URL(src).hostname; } catch { /* empty */ } return placeholder(anim, '🌐', host || 'Embed'); }
  const f = document.createElement('iframe');
  f.src = src;
  f.loading = 'lazy';
  f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-forms');
  anim.appendChild(f);
}

function buildCode(anim, el, style) {
  const pre = document.createElement('pre');
  pre.className = 'ss-code-block';
  boxStyle(pre, { fill: 'rgba(5,8,18,.82)', radius: 16, padding: 32, ...style });
  textStyle(pre, { fontFamily: 'JetBrains Mono', fontSize: 28, color: '#e6edf3', lineHeight: 1.45, ...style });
  pre.innerHTML = `<code>${highlight(el.content, el.props?.language)}</code>`;
  anim.appendChild(pre);
}

function buildChart(anim, el, style) {
  boxStyle(anim, style);
  if (style.fontFamily) anim.style.fontFamily = fontStack(style.fontFamily);
  anim.innerHTML += chartSvg(el.props, num(el.w, 400), num(el.h, 300), style);
}

export function parseTable(content) {
  try {
    const v = typeof content === 'string' ? JSON.parse(content || '[]') : content;
    const rows = Array.isArray(v) ? v : v?.rows;
    return Array.isArray(rows) ? rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [String(r ?? '')])) : [];
  } catch { return String(content || '').split('\n').filter(Boolean).map((l) => l.split(/\t|\s*\|\s*|,/)); }
}

function buildTable(anim, el, style) {
  const rows = parseTable(el.content);
  const t = document.createElement('table');
  t.className = 'ss-table';
  textStyle(t, { fontFamily: 'var(--deck-font-body)', fontSize: 28, color: 'var(--deck-text)', ...style });
  t.innerHTML = rows.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${escapeHtml(c)}</th>` : `<td>${escapeHtml(c)}</td>`)).join('')}</tr>`).join('');
  boxStyle(anim, style);
  anim.appendChild(t);
}

function insertSvg(anim, markup, { stretch = false, strokeWidth } = {}) {
  const svg = sanitizeSvg(markup);
  if (!svg) return placeholder(anim, '◇', 'Graphic');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('preserveAspectRatio', stretch ? 'none' : 'xMidYMid meet');
  if (strokeWidth) svg.setAttribute('stroke-width', String(strokeWidth));
  anim.appendChild(svg);
}

function buildIcon(anim, el, style) {
  anim.style.color = style.color || 'var(--deck-accent)';
  if (style.shadow) anim.style.filter = `drop-shadow(${style.shadow})`;
  const name = String(el.props?.name || 'star');
  const g = catalogSync()?.byId.graphics.get(name.startsWith('icon-') ? name : `icon-${name}`);
  if (g) insertSvg(anim, g.svg, { strokeWidth: style.strokeWidth });
  else anim.dataset.pendingIcon = name; // filled after the catalogue loads (stage re-renders)
}

function buildSvg(anim, el, style) {
  anim.style.color = style.color || 'var(--deck-accent)';
  if (style.shadow) anim.style.filter = `drop-shadow(${style.shadow})`;
  const g = el.props?.graphic ? catalogSync()?.byId.graphics.get(el.props.graphic) : null;
  if (g) insertSvg(anim, g.svg, { stretch: !!el.props?.stretch });
  else if (el.content) insertSvg(anim, el.content, { stretch: !!el.props?.stretch });
}

const BUILDERS = { text: buildText, shape: buildShape, image: buildImage, video: buildVideo, audio: buildAudio, embed: buildEmbed, code: buildCode, chart: buildChart, table: buildTable, icon: buildIcon, svg: buildSvg };
