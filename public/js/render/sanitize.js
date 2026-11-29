// HTML / SVG sanitizers for user content. Slides are shared with every screen (including public /live),
// so anything a crew member types must never be able to run script in someone else's browser.
// Allowlist approach: unknown tags are unwrapped (text kept), unknown attributes dropped.

const TAGS = new Set(['B', 'I', 'U', 'S', 'STRONG', 'EM', 'SPAN', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI', 'A', 'SUB', 'SUP', 'FONT', 'MARK', 'SMALL']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'LINK', 'META', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'BUTTON', 'INPUT', 'FORM', 'IMG', 'VIDEO', 'AUDIO']);
const STYLE_PROPS = new Set(['color', 'background-color', 'background', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'font-size', 'font-family', 'letter-spacing', 'line-height', 'text-align', 'text-transform', 'opacity']);

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Decode the HTML entities a scheme can hide behind (`jav&#x61;script:`), so the scheme check sees
// what the browser will see.
function decodeEntities(s) {
  const named = { colon: ':', tab: '\t', newline: '\n', lpar: '(', rpar: ')', sol: '/', period: '.', amp: '&' };
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (m, h) => { const n = parseInt(h, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&#(\d+);?/g, (m, d) => { const n = Number(d); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&(colon|tab|newline|lpar|rpar|sol|period|amp);?/gi, (m, n) => named[n.toLowerCase()]);
}
const CTRL_WS = /[\u0000-\u0020\u007f]+/g;

export function safeUrl(u, { allowData = false } = {}) {
  // Browsers ignore control characters and whitespace inside a scheme ("java\tscript:"), so strip them
  // before looking at it. URLs never legitimately contain raw whitespace (spaces are %20).
  const s = String(u ?? '').replace(CTRL_WS, '');
  if (!s) return '';
  const probe = decodeEntities(s).replace(CTRL_WS, '').toLowerCase();
  if (/^(javascript|vbscript):/.test(probe) || /^data:text\//.test(probe)) return '';
  if (/^(https?:|mailto:|tel:)/i.test(s) || /^[/#.]/.test(s)) return s;
  if (allowData && /^data:(image|video|audio)\//i.test(s)) return s;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(probe)) return s; // relative path like "media/x.png"
  return '';
}

// Colour values that end up inside SVG/HTML markup. Anything that is not a valid CSS colour (or one of
// the deck theme variables) falls back, so a colour can never smuggle markup or extra declarations.
const DECK_VAR = /^var\(--deck-[a-z0-9-]+\)$/i;
export function safeColor(c, fallback = 'var(--deck-text)') {
  const s = String(c ?? '').trim();
  if (!s) return fallback;
  if (DECK_VAR.test(s)) return s;
  if (/[<>"'`;{}\\]/.test(s) ||/url\s*\(|expression|var\s*\(/i.test(s)) return fallback;
  if (typeof CSS !== 'undefined' && CSS.supports) return CSS.supports('color', s) ? s : fallback;
  return /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([\d\s.,%/a-z-]+\))$/i.test(s) ? s : fallback;
}

export function safeStyle(css) {
  const out = [];
  for (const decl of String(css || '').split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    if (!STYLE_PROPS.has(prop) || !val || /url\s*\(|expression|javascript:|[<>]|@import/i.test(val)) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join('; ');
}

let parser = null;
const doc = () => (parser ||= new DOMParser());

// Sanitize rich text (text elements). Returns an HTML string.
export function sanitizeHtml(html) {
  if (html == null || html === '') return '';
  const body = doc().parseFromString(`<body>${String(html)}</body>`, 'text/html').body;
  clean(body);
  return body.innerHTML;
}

function clean(node) {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === 3) continue;
    if (child.nodeType !== 1) { child.remove(); continue; }
    const tag = child.tagName;
    if (DROP.has(tag)) { child.remove(); continue; }
    clean(child);
    if (!TAGS.has(tag)) { child.replaceWith(...child.childNodes); continue; }
    for (const attr of [...child.attributes]) {
      const n = attr.name.toLowerCase();
      if (n === 'style') { const s = safeStyle(attr.value); if (s) child.setAttribute('style', s); else child.removeAttribute('style'); } else if (n === 'href' && tag === 'A') { const u = safeUrl(attr.value); if (u) child.setAttribute('href', u); else child.removeAttribute('href'); } else if (n === 'color' && tag === 'FONT' && /^[#a-z0-9(),.\s%]+$/i.test(attr.value)) { /* keep execCommand foreColor output */ } else if (n === 'class') { const c = attr.value.split(/\s+/).filter((x) => /^(ss|tk)-[\w-]+$/.test(x)).join(' '); if (c) child.setAttribute('class', c); else child.removeAttribute('class'); } else child.removeAttribute(attr.name);
    }
    if (tag === 'A') { child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noopener noreferrer'); }
  }
}

// Plain text of rich content (used by curved text, morph matching, thumbnails).
export function textOf(html) {
  const body = doc().parseFromString(`<body>${String(html ?? '')}</body>`, 'text/html').body;
  body.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  return body.textContent || '';
}

// Sanitize an SVG snippet (graphics / svg elements). Strips script, event handlers, foreignObject,
// SMIL animation (animate/set can rewrite href to javascript: after sanitizing), <style> and
// javascript: links. Returns an SVGElement or null.
const SVG_DROP = new Set(['script', 'foreignobject', 'iframe', 'handler', 'listener', 'animate', 'set', 'animatemotion', 'animatetransform', 'animatecolor', 'discard', 'style']);
export function sanitizeSvg(markup) {
  if (!markup) return null;
  const d = doc().parseFromString(String(markup), 'image/svg+xml');
  const svg = d.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || d.querySelector('parsererror')) return null;
  const walk = (el) => {
    for (const c of [...el.children]) {
      if (SVG_DROP.has(c.nodeName.toLowerCase())) { c.remove(); continue; }
      walk(c);
    }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on')) el.removeAttribute(a.name);
      else if ((n === 'href' || n === 'xlink:href') && !/^#/.test(a.value) && !safeUrl(a.value, { allowData: true })) el.removeAttribute(a.name);
      else if (n === 'style' && /url\s*\(\s*['"]?\s*javascript:|expression/i.test(a.value)) el.removeAttribute(a.name);
    }
  };
  walk(svg);
  return document.importNode(svg, true);
}

// Give ids inside an inlined SVG a unique suffix, so many copies on one page (thumbnails) don't
// resolve url(#id) to a hidden sibling.
let idSeq = 0;
export function uniquifySvgIds(svgText) {
  const suffix = `-s${++idSeq}`;
  const ids = new Set([...String(svgText).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  let out = svgText;
  for (const id of ids) {
    const re = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`id="${re}"`, 'g'), `id="${id}${suffix}"`)
      .replace(new RegExp(`url\\(#${re}\\)`, 'g'), `url(#${id}${suffix})`)
      .replace(new RegExp(`href="#${re}"`, 'g'), `href="#${id}${suffix}"`);
  }
  return out;
}
