// HTML / SVG sanitizers for user content. Slides are shared with every screen (including public /live),
// so anything a crew member types must never be able to run script in someone else's browser.
// Allowlist approach: unknown tags are unwrapped (text kept), unknown attributes dropped.

const TAGS = new Set(['B', 'I', 'U', 'S', 'STRONG', 'EM', 'SPAN', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI', 'A', 'SUB', 'SUP', 'FONT', 'MARK', 'SMALL']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH', 'LINK', 'META', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'BUTTON', 'INPUT', 'FORM', 'IMG', 'VIDEO', 'AUDIO']);
const STYLE_PROPS = new Set(['color', 'background-color', 'background', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'font-size', 'font-family', 'letter-spacing', 'line-height', 'text-align', 'text-transform', 'opacity']);

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function safeUrl(u, { allowData = false } = {}) {
  const s = String(u ?? '').trim();
  if (!s) return '';
  if (/^(https?:|mailto:|tel:)/i.test(s) || /^[/#.]/.test(s)) return s;
  if (allowData && /^data:(image|video|audio)\//i.test(s)) return s;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) return s; // relative path like "media/x.png"
  return '';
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
      if (n === 'style') { const s = safeStyle(attr.value); if (s) child.setAttribute('style', s); else child.removeAttribute('style'); } else if (n === 'href' && tag === 'A') { const u = safeUrl(attr.value); if (u) child.setAttribute('href', u); else child.removeAttribute('href'); } else if (n === 'color' && tag === 'FONT' && /^[#a-z0-9(),.\s%]+$/i.test(attr.value)) { /* keep execCommand foreColor output */ } else if (n === 'class' && /^[\w\s-]+$/.test(attr.value)) { /* harmless */ } else child.removeAttribute(attr.name);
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

// Sanitize an SVG snippet (graphics / svg elements). Strips script, event handlers, foreignObject and
// javascript: links. Returns an SVGElement or null.
const SVG_DROP = new Set(['script', 'foreignobject', 'iframe', 'handler', 'listener']);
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
