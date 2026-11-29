// Rasterize the StageSync logo to PNG / ICO with zero dependencies.
//
//   node deploy/scripts/make-icons.js
//
// Why not convert the SVG? Rasterizing SVG needs a native lib (sharp/resvg) or a browser.
// The logo is pure geometry (two arcs + a bar on a rounded square), so we draw it here with
// signed-distance functions (analytic anti-aliasing) and encode PNGs with node:zlib.
// The geometry below MUST match assets/icons/logo.svg and maskable.svg (512x512 design space).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'assets', 'icons');

// ---------- colours ----------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG_A = hex('#121c34'), BG_B = hex('#05070d');
const NEON_A = hex('#00e5ff'), NEON_B = hex('#7c4dff');
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const neonAt = (x, y) => mix(NEON_A, NEON_B, clamp01(((x + y) / 2 - 100) / 312)); // matches SVG gradient 100→412
const bgAt = (x, y) => mix(BG_A, BG_B, clamp01((x + y) / 1024));

// ---------- signed distance functions (design units) ----------
const DEG = Math.PI / 180;
function sdRoundRect(x, y, half, r) {
  const qx = Math.abs(x - 256) - (half - r), qy = Math.abs(y - 256) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
// Arc centred at (cx,cy), radius r, covering angles [a0, a0+sweep] (deg, y-down, clockwise positive).
function sdArc(px, py, cx, cy, r, a0, sweep) {
  let a = Math.atan2(py - cy, px - cx) / DEG;
  a = (((a - a0) % 360) + 360) % 360;
  if (a <= sweep) return Math.abs(Math.hypot(px - cx, py - cy) - r);
  const e0x = cx + r * Math.cos(a0 * DEG), e0y = cy + r * Math.sin(a0 * DEG);
  const e1x = cx + r * Math.cos((a0 + sweep) * DEG), e1y = cy + r * Math.sin((a0 + sweep) * DEG);
  return Math.min(Math.hypot(px - e0x, py - e0y), Math.hypot(px - e1x, py - e1y)); // round caps
}
const STROKE = 22; // half of stroke-width 44
function sdS(x, y) {
  const upper = sdArc(x, y, 256, 180, 64, 90, 240);  // bottom → left → top → upper-right
  const lower = sdArc(x, y, 256, 308, 64, 270, 240); // top → right → bottom → lower-left
  return Math.min(upper, lower) - STROKE;
}
const sdBar = (x, y) => sdSegment(x, y, 160, 426, 352, 426) - 7;

// ---------- compositing ----------
function over(dst, rgb, a) {
  // straight-alpha "source over"
  const da = dst[3], oa = a + da * (1 - a);
  if (oa <= 0) return;
  for (let i = 0; i < 3; i++) dst[i] = (rgb[i] * a + dst[i] * da * (1 - a)) / oa;
  dst[3] = oa;
}

function render(size, { maskable = false } = {}) {
  const px = 512 / size; // design units per pixel
  const glyphScale = maskable ? 0.72 : 1;
  const buf = Buffer.alloc(size * size * 4);
  const c = [0, 0, 0, 0];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * px, y = (j + 0.5) * px;
      c[0] = c[1] = c[2] = c[3] = 0;
      // background
      const bgCov = maskable ? 1 : clamp01(0.5 - sdRoundRect(x, y, 256, 112) / px);
      if (bgCov > 0) over(c, bgAt(x, y), bgCov);
      // inner neon border (logo only)
      if (!maskable) {
        const db = Math.abs(sdRoundRect(x, y, 248.5, 105)) - 2.5;
        const cov = clamp01(0.5 - db / px) * bgCov;
        if (cov > 0) over(c, neonAt(x, y), 0.35 * cov);
      }
      // glyph in its own (possibly scaled) space
      const gx = (x - 256) / glyphScale + 256, gy = (y - 256) / glyphScale + 256;
      const gpx = px / glyphScale;
      const ds = sdS(gx, gy), dbar = sdBar(gx, gy);
      const col = neonAt(gx, gy);
      const dg = Math.max(Math.min(ds, dbar), 0);
      const glow = 0.45 * 0.5 * Math.exp(-(dg * dg) / (2 * 14 * 14));
      if (glow > 0.002) over(c, col, glow * bgCov);
      const barCov = clamp01(0.5 - dbar / gpx);
      if (barCov > 0) over(c, col, 0.85 * barCov);
      const sCov = clamp01(0.5 - ds / gpx);
      if (sCov > 0) over(c, col, sCov);
      const o = (j * size + i) * 4;
      buf[o] = Math.round(c[0]); buf[o + 1] = Math.round(c[1]); buf[o + 2] = Math.round(c[2]); buf[o + 3] = Math.round(c[3] * 255);
    }
  }
  return buf;
}

// ---------- PNG encoder ----------
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ICO with embedded PNGs (supported since Windows Vista; electron-builder and browsers accept it).
function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size;
    dir[o + 2] = 0; dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...images.map((im) => im.png)]);
}

// ---------- outputs ----------
const png = (size, opts) => encodePng(render(size, opts), size, size);
const outputs = {
  'favicon-32.png': [32],
  'favicon-64.png': [64],
  'icon-192.png': [192],
  'icon-512.png': [512],
  'icon-1024.png': [1024],
  'icon.png': [512],                              // Electron window / tray icon
  'maskable-192.png': [192, { maskable: true }],
  'maskable-512.png': [512, { maskable: true }],
  'apple-touch-icon.png': [180, { maskable: true }], // iOS rounds the corners itself
};

fs.mkdirSync(OUT, { recursive: true });
for (const [name, [size, opts]] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(OUT, name), png(size, opts));
  console.log('wrote', path.relative(ROOT, path.join(OUT, name)));
}
const ico = encodeIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: png(size) })));
fs.writeFileSync(path.join(OUT, 'icon.ico'), ico);
console.log('wrote', path.relative(ROOT, path.join(OUT, 'icon.ico')));
