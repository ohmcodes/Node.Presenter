// Shared helpers for importers: errors, XML tree, zip safety, media refs, mime lookup.
import path from 'node:path';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { newId } from '../tokens.js';
import { escapeHtml } from '../deckModel.js';

export { escapeHtml };

// Error with an HTTP status the routes pass straight through.
export class ImportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export const LIMITS = {
  maxSlides: 1000,
  maxZipEntries: 5000,
  // Uncompressed ceiling guards against zip bombs (the upload itself is capped by multer). Counted
  // while inflating, not from the (forgeable) zip headers.
  maxUnzippedBytes: 300 * 1024 * 1024,
};

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', mpg: 'video/mpeg', mpeg: 'video/mpeg',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', aac: 'audio/aac', wma: 'audio/x-ms-wma', flac: 'audio/flac',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf',
};
export const extOf = (name) => path.extname(String(name || '')).slice(1).toLowerCase();
export const mimeOf = (name) => MIME[extOf(name)] || 'application/octet-stream';
export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'];

// ---- Media references ------------------------------------------------------
// Importers put `ssref://<id>` placeholders into element src / background values. The route
// stores the files (needs the deck token) and swaps placeholders for real /media urls.
export class MediaBag {
  constructor() { this.items = []; this.byKey = new Map(); }
  add(buffer, name, mime, key = null) {
    if (key && this.byKey.has(key)) return this.byKey.get(key).ref;
    const item = { buffer, name: path.basename(String(name || 'file')), mime: mime || mimeOf(name), ref: `ssref://${newId()}` };
    this.items.push(item);
    if (key) this.byKey.set(key, item);
    return item.ref;
  }
}

// Deep-replace every ssref:// placeholder in strings using refMap (ref → url).
export function remapRefs(value, refMap) {
  const re = /ssref:\/\/[a-z0-9]+/g;
  const walk = (v) => {
    if (typeof v === 'string') return v.includes('ssref://') ? v.replace(re, (r) => refMap.get(r) ?? '') : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x); return o; }
    return v;
  };
  return walk(value);
}

// ---- Zip safety ------------------------------------------------------------
// Header sizes can lie, so the uncompressed ceiling is enforced while inflating: every entry read
// through the returned zip (f.async('string' | 'nodebuffer' | …)) adds its real byte count to a
// running total, and inflation stops as soon as the total passes LIMITS.maxUnzippedBytes.
export async function loadZip(buffer) {
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch { throw new ImportError('The file is not a valid zip-based document.'); }
  const files = Object.values(zip.files);
  if (files.length > LIMITS.maxZipEntries) throw new ImportError('Archive has too many entries.');
  let declared = 0;
  for (const f of files) declared += f._data?.uncompressedSize || 0;
  if (declared > LIMITS.maxUnzippedBytes) throw new ImportError(tooBigMsg(), 413);
  const budget = { used: 0 };
  for (const f of files) if (!f.dir) guardEntry(f, budget);
  return zip;
}

const tooBigMsg = () => `Archive expands to more than ${Math.round(LIMITS.maxUnzippedBytes / 1024 / 1024)} MB.`;

// Replace entry.async with a streaming read that counts inflated bytes and aborts over budget.
function guardEntry(entry, budget) {
  entry.async = (type = 'nodebuffer') => new Promise((resolve, reject) => {
    const chunks = [];
    let done = false;
    const stream = entry.internalStream('uint8array');
    stream.on('data', (chunk) => {
      if (done) return;
      budget.used += chunk.length;
      if (budget.used > LIMITS.maxUnzippedBytes) { done = true; stream.pause(); reject(new ImportError(tooBigMsg(), 413)); return; }
      chunks.push(chunk);
    });
    stream.on('error', (e) => { if (!done) { done = true; reject(e); } });
    stream.on('end', () => {
      if (done) return;
      done = true;
      const buf = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
      switch (type) {
        case 'string': case 'text': return resolve(buf.toString('utf8'));
        case 'base64': return resolve(buf.toString('base64'));
        case 'uint8array': return resolve(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        case 'arraybuffer': return resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        default: return resolve(buf); // nodebuffer
      }
    });
    stream.resume();
  });
}

// Normalise a path inside a zip; null if it tries to escape the archive root (zip-slip).
export function safeZipPath(p) {
  const norm = path.posix.normalize(String(p || '').replace(/\\/g, '/')).replace(/^\/+/, '');
  if (!norm || norm.startsWith('..') || norm.includes('\0')) return null;
  return norm;
}

// Resolve an OOXML relationship target relative to the part that owns the .rels.
export function resolvePart(fromPart, target) {
  if (!target) return null;
  if (target.startsWith('/')) return safeZipPath(target);
  return safeZipPath(path.posix.join(path.posix.dirname(fromPart), target));
}

// ---- XML → small DOM-like tree --------------------------------------------
// fast-xml-parser's preserveOrder output keeps sibling order (z-order, run order), which
// OOXML/ODF need; we wrap it in { name, attrs, children } nodes for readable traversal.
const parser = new XMLParser({
  preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseAttributeValue: false,
  parseTagValue: false, trimValues: false, processEntities: true, htmlEntities: true,
});

export function parseXml(text) {
  const raw = parser.parse(text);
  const conv = (arr) => {
    const out = [];
    for (const item of arr || []) {
      const attrs = item[':@'] || {};
      for (const [k, v] of Object.entries(item)) {
        if (k === ':@') continue;
        if (k === '#text') out.push({ name: '#text', attrs: {}, children: [], text: String(v) });
        else out.push({ name: k, attrs, children: conv(v) });
      }
    }
    return out;
  };
  return { name: '#doc', attrs: {}, children: conv(raw) };
}

export const kids = (n, name) => (n?.children || []).filter((c) => !name || c.name === name);
export const kid = (n, name) => (n?.children || []).find((c) => c.name === name) || null;
// Follow a path of child names: q(node, 'p:cSld', 'p:spTree').
export const q = (n, ...names) => names.reduce((cur, nm) => (cur ? kid(cur, nm) : null), n);
export const attr = (n, name, d = undefined) => (n?.attrs?.[name] ?? d);
export const textOf = (n) => (n ? (n.name === '#text' ? n.text : n.children.map(textOf).join('')) : '');
// Depth-first search for all descendants with a given name.
export function findAll(n, name, out = []) {
  for (const c of n?.children || []) { if (c.name === name) out.push(c); findAll(c, name, out); }
  return out;
}
export const findFirst = (n, name) => {
  for (const c of n?.children || []) { if (c.name === name) return c; const f = findFirst(c, name); if (f) return f; }
  return null;
};

export async function readZipText(zip, p) {
  const f = p && zip.file(p);
  return f ? f.async('string') : null;
}
export async function readZipXml(zip, p) {
  const t = await readZipText(zip, p);
  return t == null ? null : parseXml(t);
}

// ---- Colour helpers --------------------------------------------------------
export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
export function hslToRgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const f = (p, qq, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (qq - p) * 6 * t; if (t < 1 / 2) return qq; if (t < 2 / 3) return p + (qq - p) * (2 / 3 - t) * 6; return p; };
  const qq = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - qq;
  return [f(p, qq, h + 1 / 3) * 255, f(p, qq, h) * 255, f(p, qq, h - 1 / 3) * 255];
}

// Strip HTML to plain text (notes, pptx export).
export function htmlToText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// Convert a length like "2.5cm" / "10mm" / "1in" / "12pt" to CSS pixels (96 dpi).
export function lengthToPx(v) {
  const m = /^(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)?$/.exec(String(v || '').trim());
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return n * ({ cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] || 'px']);
}
