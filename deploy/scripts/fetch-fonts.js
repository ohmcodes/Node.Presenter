#!/usr/bin/env node
// Downloads the self-hosted SIL OFL font set used by StageSync slides.
//   npm run fonts:fetch          (node deploy/scripts/fetch-fonts.js)
//
// Why self-host: projector/TV screens at events often sit on locked-down networks, and decks must
// look identical offline (Electron/Android builds). Every family here is SIL Open Font License.
//
// How: ask the Google Fonts CSS2 API for each family with a modern browser User-Agent (so it answers
// with woff2), pick the `/* latin */` subset block and download its URL to assets/fonts/<File>.woff2.
// Variable families request a weight range so one file covers every weight.
// Outputs: assets/fonts/*.woff2, assets/fonts/fonts.css, assets/templates/fonts.json.
// If the network is unavailable, fonts.json is still written (with `available:false`) and the renderer
// falls back to system fonts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONT_DIR = path.join(ROOT, 'assets', 'fonts');
const JSON_OUT = path.join(ROOT, 'assets', 'templates', 'fonts.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// axes: CSS2 axis spec. A range ("400..900") → one variable file; a single weight → static file.
export const FONTS = [
  { family: 'Orbitron', axes: 'wght@400..900', category: 'display', fallback: 'sans-serif' },
  { family: 'Audiowide', category: 'display', fallback: 'sans-serif' },
  { family: 'Monoton', category: 'display', fallback: 'sans-serif' },
  { family: 'Bungee', category: 'display', fallback: 'sans-serif' },
  { family: 'Bungee Shade', category: 'display', fallback: 'sans-serif' },
  { family: 'Righteous', category: 'display', fallback: 'sans-serif' },
  { family: 'Bebas Neue', category: 'display', fallback: 'sans-serif' },
  { family: 'Anton', category: 'display', fallback: 'sans-serif' },
  { family: 'Russo One', category: 'display', fallback: 'sans-serif' },
  { family: 'Press Start 2P', category: 'display', fallback: 'monospace' },
  { family: 'Major Mono Display', category: 'display', fallback: 'monospace' },
  { family: 'Black Ops One', category: 'display', fallback: 'sans-serif' },
  { family: 'Rubik Glitch', category: 'display', fallback: 'sans-serif' },
  { family: 'Exo 2', axes: 'wght@100..900', category: 'sans-serif', fallback: 'sans-serif' },
  { family: 'Rajdhani', axes: 'wght@600', category: 'sans-serif', fallback: 'sans-serif' },
  { family: 'Pacifico', category: 'handwriting', fallback: 'cursive' },
  { family: 'Lobster', category: 'handwriting', fallback: 'cursive' },
  { family: 'Permanent Marker', category: 'handwriting', fallback: 'cursive' },
  { family: 'Caveat', axes: 'wght@400..700', category: 'handwriting', fallback: 'cursive' },
  { family: 'Dancing Script', axes: 'wght@400..700', category: 'handwriting', fallback: 'cursive' },
  { family: 'Playfair Display', axes: 'wght@400..900', category: 'serif', fallback: 'serif' },
  { family: 'Cinzel', axes: 'wght@400..900', category: 'serif', fallback: 'serif' },
  { family: 'Abril Fatface', category: 'serif', fallback: 'serif' },
  { family: 'Inter', axes: 'wght@100..900', category: 'sans-serif', fallback: 'sans-serif' },
  { family: 'Poppins', axes: 'wght@400', extraWeights: [700], category: 'sans-serif', fallback: 'sans-serif' },
  { family: 'JetBrains Mono', axes: 'wght@100..800', category: 'monospace', fallback: 'monospace' },
];

const fileBase = (family) => family.replace(/[^A-Za-z0-9]/g, '');
const weightRange = (axes) => (axes ? axes.split('@')[1].replace('..', ' ') : '400');

async function cssFor(family, axes) {
  const q = `family=${encodeURIComponent(family).replace(/%20/g, '+')}${axes ? `:${axes}` : ''}&display=swap`;
  const res = await fetch(`https://fonts.googleapis.com/css2?${q}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`CSS ${res.status} for ${family}`);
  return res.text();
}

// The CSS lists one @font-face per unicode subset, each preceded by a /* subset */ comment.
function latinUrl(css) {
  const blocks = css.split(/\/\*\s*([a-z0-9-]+)\s*\*\//i);
  for (let i = 1; i < blocks.length; i += 2) {
    if (blocks[i] === 'latin') {
      const m = blocks[i + 1].match(/url\((https:[^)]+\.woff2)\)/);
      if (m) return m[1];
    }
  }
  return css.match(/url\((https:[^)]+\.woff2)\)/)?.[1] || null; // single-subset fonts have no comments
}

async function download(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`download ${res.status}`);
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

async function fetchOne(font) {
  const base = fileBase(font.family);
  const files = [];
  const css = await cssFor(font.family, font.axes);
  const url = latinUrl(css);
  if (!url) throw new Error('no latin woff2 url');
  await download(url, path.join(FONT_DIR, `${base}.woff2`));
  files.push({ file: `${base}.woff2`, weight: weightRange(font.axes) });
  for (const w of font.extraWeights || []) {
    const u = latinUrl(await cssFor(font.family, `wght@${w}`));
    if (u) { await download(u, path.join(FONT_DIR, `${base}-${w}.woff2`)); files.push({ file: `${base}-${w}.woff2`, weight: String(w) }); }
  }
  return files;
}

async function main() {
  fs.mkdirSync(FONT_DIR, { recursive: true });
  const out = [];
  const faces = [];
  let ok = 0;
  for (const font of FONTS) {
    const base = fileBase(font.family);
    let files = [];
    try {
      files = await fetchOne(font);
      ok++;
      console.log(`  ✓ ${font.family}`);
    } catch (e) {
      // Keep an existing file from an earlier run; otherwise mark unavailable.
      if (fs.existsSync(path.join(FONT_DIR, `${base}.woff2`))) files = [{ file: `${base}.woff2`, weight: weightRange(font.axes) }];
      console.warn(`  ✗ ${font.family}: ${e.message}${files.length ? ' (keeping existing file)' : ''}`);
    }
    for (const f of files) faces.push(`@font-face { font-family: '${font.family}'; src: url('/assets/fonts/${f.file}') format('woff2'); font-weight: ${f.weight}; font-display: swap; }`);
    out.push({
      family: font.family,
      file: `${base}.woff2`,
      files: files.map((f) => ({ file: f.file, weight: f.weight })),
      category: font.category,
      fallback: font.fallback,
      license: 'OFL',
      available: files.length > 0,
    });
  }
  fs.writeFileSync(path.join(FONT_DIR, 'fonts.css'), `/* Generated by deploy/scripts/fetch-fonts.js. All fonts: SIL Open Font License 1.1. */\n${faces.join('\n')}\n`);
  fs.writeFileSync(JSON_OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`StageSync fonts: ${ok}/${FONTS.length} downloaded → assets/fonts, list → assets/templates/fonts.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
