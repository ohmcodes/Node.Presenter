// Self-contained HTML for the end viewer (GET /api/decks/:token/public/html in routes/export.js).
// No speaker notes, hidden slides, temp slides or media library. Media, fonts, CSS and template
// SVGs are inlined (media over a 60 MB budget is skipped and reported as a warning).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../libs/config.js';
import { publicDeck } from '../roomHub.js';
import { listTemplates } from '../templates.js';
import { collectRendererModules } from './html.js';
import { playerHtml } from './htmlPlayer.js';
import { mediaRefs, resolveAsset, themeVars, templateBackground } from './common.js';

const MAX_INLINE_BYTES = 60 * 1024 * 1024;   // media inlined as data URLs; bigger files are skipped
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
};
const mimeOf = (file) => MIME[String(file).split('.').pop().toLowerCase()] || 'application/octet-stream';
const dataUrl = (file) => `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`;

function fontsUsed(deck) {
  const set = new Set([deck.settings?.fontHeading, deck.settings?.fontBody]);
  for (const mt of JSON.stringify(deck.slides).matchAll(/font(?:Family|-family)\\?"?\s*:\s*\\?"?\s*(?:\\?['"])?([A-Za-z0-9 ]+)/g)) set.add(mt[1].trim());
  return new Set([...set].filter(Boolean).map((f) => f.toLowerCase()));
}

// The deck an anonymous viewer may take home.
export function downloadableDeck(deck) {
  const pub = publicDeck(deck);
  return { ...pub, tempSlides: [], media: [] };
}

export async function buildPublicHtml(deck) {
  const warnings = [];
  const pub = downloadableDeck(deck);
  let json = JSON.stringify(pub);
  let budget = MAX_INLINE_BYTES;
  const inline = (url, file) => {
    const size = fs.statSync(file).size;
    if (size > budget) { warnings.push(`Skipped ${path.basename(file)} (too large to embed)`); return; }
    budget -= size;
    json = json.split(url).join(dataUrl(file));
  };
  for (const [url, { path: p }] of mediaRefs(pub)) inline(url, p);
  for (const url of new Set([...json.matchAll(/\/assets\/[A-Za-z0-9._/-]+\.[a-z0-9]{2,5}/g)].map((x) => x[0]))) {
    const file = resolveAsset(url);
    if (file) inline(url, file);
  }
  const portable = JSON.parse(json);

  // CSS: fonts actually used (woff2 inlined) + theme + render styles, all in one <style>.
  const css = [];
  const fontsCss = path.join(ROOT, 'assets', 'fonts', 'fonts.css');
  if (fs.existsSync(fontsCss)) {
    const used = fontsUsed(portable);
    for (const rule of fs.readFileSync(fontsCss, 'utf8').split('\n')) {
      const fam = /font-family:\s*'([^']+)'/.exec(rule)?.[1];
      if (!fam || !used.has(fam.toLowerCase())) continue;
      css.push(rule.replace(/url\('(\/assets\/fonts\/[A-Za-z0-9._-]+)'\)/g, (all, u) => { const f = resolveAsset(u); return f ? `url('${dataUrl(f)}')` : all; }));
    }
  }
  for (const name of ['theme.css', 'render.css']) {
    const p = path.join(ROOT, 'public', 'css', name);
    if (!fs.existsSync(p)) continue;
    css.push(fs.readFileSync(p, 'utf8').replace(/url\((['"]?)(\/assets\/[A-Za-z0-9._/-]+)\1\)/g, (all, q, u) => { const f = resolveAsset(u); return f && fs.statSync(f).size < 2e6 ? `url(${q}${dataUrl(f)}${q})` : all; }));
  }

  // Template catalogue + background SVGs, answered by the player's fetch shim.
  const text = {};
  try { text['/api/templates'] = JSON.stringify(listTemplates()); } catch { text['/api/templates'] = '{}'; }
  const bgIds = new Set();
  const addBg = (bg) => { if (bg?.type === 'template' && bg.value) bgIds.add(bg.value); };
  addBg(portable.settings?.background);
  for (const s of portable.slides) addBg(s.background);
  for (const id of bgIds) {
    const t = templateBackground(id);
    const file = t?.kind !== 'css' && t?.src && resolveAsset(t.src);
    if (file && file.endsWith('.svg')) text[t.src] = fs.readFileSync(file, 'utf8');
  }

  const html = playerHtml({ title: portable.title, deck: portable, modules: collectRendererModules(), text, vars: themeVars(portable), styles: [] })
    .replace('</head>', () => `<style>\n${css.join('\n').replace(/<\/style/gi, '<\\/style')}\n</style>\n</head>`);
  return { html, warnings };
}
