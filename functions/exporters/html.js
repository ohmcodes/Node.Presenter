// Offline HTML player export: a zip with index.html (deck JSON inline), media/, the shared renderer
// (public/js/render/* read at export time + any public/ modules it imports), render/theme CSS,
// the fonts the deck uses and the template backgrounds it references.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { ROOT } from '../../libs/config.js';
import { listTemplates } from '../templates.js';
import { mediaRefs, relativizeMedia, themeVars, templateBackground, resolveAsset } from './common.js';
import { playerHtml } from './htmlPlayer.js';

const PUBLIC = path.join(ROOT, 'public');

function walkDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walkDir(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

// Collect renderer modules: every .js under public/js/render plus public/ files they import.
export function collectRendererModules() {
  const modules = {};
  const queue = walkDir(path.join(PUBLIC, 'js', 'render')).filter((f) => f.endsWith('.js'));
  while (queue.length) {
    const file = queue.shift();
    const key = path.relative(PUBLIC, file).split(path.sep).join('/');
    if (modules[key] != null || !file.startsWith(PUBLIC) || !fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    modules[key] = src;
    for (const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1/g)) {
      const spec = m[2];
      let target = null;
      if (spec.startsWith('/public/')) target = path.join(PUBLIC, spec.slice(8));
      else if (spec.startsWith('.')) target = path.resolve(path.dirname(file), spec);
      if (target && target.startsWith(PUBLIC) && target.endsWith('.js')) queue.push(target);
    }
  }
  return modules;
}

// Font families the deck uses (settings, element styles, inline font-family in rich text).
function fontsUsed(deck) {
  const set = new Set([deck.settings?.fontHeading, deck.settings?.fontBody]);
  const text = JSON.stringify(deck.slides) + JSON.stringify(deck.tempSlides || []);
  for (const m of text.matchAll(/font(?:Family|-family)\\?"?\s*:\s*\\?"?\s*(?:\\?['"])?([A-Za-z0-9 ]+)/g)) set.add(m[1].trim());
  return [...set].filter(Boolean);
}

export async function exportHtml(deck) {
  const zip = new JSZip();
  const warnings = [];

  // Media → media/<file>; template/asset urls stay absolute (the player maps /assets → assets/).
  for (const { file, path: p } of mediaRefs(deck).values()) zip.file(`media/${file}`, fs.readFileSync(p), { compression: 'STORE' });
  const portable = relativizeMedia(deck, 'media/');

  // Renderer + CSS.
  const modules = collectRendererModules();
  if (!modules['js/render/renderer.js']) warnings.push('Renderer not found; the player uses its built-in fallback renderer.');
  for (const [k, src] of Object.entries(modules)) zip.file(k, src);
  const styles = [];
  for (const css of ['theme.css', 'render.css']) {
    const p = path.join(PUBLIC, 'css', css);
    if (fs.existsSync(p)) { zip.file(`css/${css}`, fs.readFileSync(p, 'utf8').replace(/url\((['"]?)\/assets\//g, 'url($1../assets/')); styles.push(`css/${css}`); }
  }

  // Fonts: filtered fonts.css (urls relative to the css file) + the woff2 files.
  const fontsCss = path.join(ROOT, 'assets', 'fonts', 'fonts.css');
  if (fs.existsSync(fontsCss)) {
    const used = new Set(fontsUsed(deck).map((f) => f.toLowerCase()));
    const rules = fs.readFileSync(fontsCss, 'utf8').split('\n').filter((l) => {
      const fam = /font-family:\s*'([^']+)'/.exec(l)?.[1];
      return fam && used.has(fam.toLowerCase());
    });
    for (const r of rules) {
      const f = /url\('\/assets\/fonts\/([A-Za-z0-9._-]+)'\)/.exec(r)?.[1];
      const p = f && path.join(ROOT, 'assets', 'fonts', f);
      if (p && fs.existsSync(p)) zip.file(`assets/fonts/${f}`, fs.readFileSync(p), { compression: 'STORE' });
    }
    zip.file('assets/fonts/fonts.css', rules.map((r) => r.replace(/url\('\/assets\/fonts\//g, "url('")).join('\n'));
    styles.unshift('assets/fonts/fonts.css');
  }

  // Template catalogue + the background SVG/image files the deck references, embedded for fetch().
  const text = {};
  let catalog = {};
  try { catalog = listTemplates(); } catch { /* templates optional */ }
  text['/api/templates'] = JSON.stringify(catalog);
  const bgIds = new Set();
  const addBg = (bg) => { if (bg?.type === 'template' && bg.value) bgIds.add(bg.value); };
  addBg(deck.settings?.background);
  for (const s of [...deck.slides, ...(deck.tempSlides || [])]) addBg(s.background);
  for (const id of bgIds) {
    const t = templateBackground(id);
    const file = t?.src && resolveAsset(t.src);
    if (!file) continue;
    const rel = t.src.replace(/^\//, '');
    zip.file(rel, fs.readFileSync(file));
    if (file.endsWith('.svg')) text[t.src] = fs.readFileSync(file, 'utf8');
  }
  // Plain /assets/ files referenced directly by slides (images, audio from the asset library).
  for (const m of JSON.stringify(deck).matchAll(/\/assets\/[A-Za-z0-9._/-]+\.[a-z0-9]{2,5}/g)) {
    const file = resolveAsset(m[0]);
    if (file) zip.file(m[0].slice(1), fs.readFileSync(file));
  }

  zip.file('index.html', playerHtml({ title: deck.title, deck: portable, modules, text, vars: themeVars(deck), styles }));
  zip.file('README.txt', `${deck.title}\n\nOpen index.html in a browser (Chrome, Edge, Firefox, Safari).\nKeys: Right/Space/D/click = next, Left/A/right-click = previous, F = fullscreen, B = blackout, Home/End.\nIf fonts or backgrounds look off when opened from disk, serve the folder instead, e.g. "npx serve" or "python -m http.server".\n\nExported from StageSync.\n`);
  return { buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), warnings };
}
