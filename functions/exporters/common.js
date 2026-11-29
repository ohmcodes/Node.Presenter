// Shared exporter helpers: resolving deck urls to files on disk, theme colours, filenames.
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../../libs/config.js';

const MEDIA_RE = /\/media\/([a-z0-9]{6,32})\/([A-Za-z0-9._-]+)/g;

// "/media/<token>/<file>" or "/assets/..." → absolute file path (null if unsafe or missing).
export function resolveAsset(url) {
  const u = String(url || '').split(/[?#]/)[0];
  let m = /^\/media\/([a-z0-9]{6,32})\/([A-Za-z0-9._-]+)$/.exec(u);
  if (m) {
    const p = path.join(config.dataDir, 'media', m[1], m[2]);
    return fs.existsSync(p) ? p : null;
  }
  m = /^\/assets\/([A-Za-z0-9._/-]+)$/.exec(u);
  if (m && !m[1].split('/').includes('..')) {
    const p = path.join(ROOT, 'assets', m[1]);
    return p.startsWith(path.join(ROOT, 'assets')) && fs.existsSync(p) ? p : null;
  }
  return null;
}

// Every /media/<token>/<file> referenced anywhere in the deck (slides, backgrounds, library).
export function mediaRefs(deck) {
  const text = JSON.stringify(deck);
  const out = new Map(); // url → { file, path }
  for (const m of text.matchAll(MEDIA_RE)) {
    const url = m[0];
    if (out.has(url)) continue;
    const p = resolveAsset(url);
    if (p) out.set(url, { file: m[2], path: p });
  }
  return out;
}

// Rewrite every /media/<token>/<file> to `${prefix}<file>` (portable zips).
export function relativizeMedia(deck, prefix = 'media/') {
  return JSON.parse(JSON.stringify(deck).replace(MEDIA_RE, (m, tok, file) => `${prefix}${file}`));
}

const readJson = (rel, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'templates', rel), 'utf8')); } catch { return fallback; } };
export const themesJson = () => readJson('themes.json', []);
export const backgroundsJson = () => readJson('backgrounds.json', []);

// Theme CSS variables for the deck (fallbacks match the default neon theme).
export function themeVars(deck) {
  const t = themesJson().find((x) => x.id === deck?.settings?.theme);
  return {
    '--deck-bg': '#05060f', '--deck-text': '#eaf6ff', '--deck-muted': '#8ea4c8', '--deck-accent': deck?.settings?.accent || '#00e5ff', '--deck-accent-2': '#7c4dff',
    ...(t?.vars || {}),
    '--deck-font-heading': deck?.settings?.fontHeading || 'Inter', '--deck-font-body': deck?.settings?.fontBody || 'Inter',
  };
}

const NAMED = { white: 'FFFFFF', black: '000000', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080', transparent: null };

// CSS colour (hex, rgb[a], var(--deck-*), named, gradient) → { hex: 'RRGGBB', alpha } | null.
export function cssColor(value, vars = {}) {
  let v = String(value ?? '').trim();
  for (let i = 0; i < 4 && /^var\(/.test(v); i++) {
    const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/.exec(v);
    v = String(vars[m?.[1]] ?? m?.[2] ?? '').trim();
  }
  if (!v) return null;
  if (/gradient\(/.test(v)) { const c = /(#[0-9a-f]{3,8}|rgba?\([^)]+\))/i.exec(v); return c ? cssColor(c[1], vars) : null; }
  let m = /^#([0-9a-f]{3,8})$/i.exec(v);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
    return { hex: h.slice(0, 6).toUpperCase(), alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(v);
  if (m) {
    const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { hex: [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Math.round(+n))).toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: a };
  }
  const n = NAMED[v.toLowerCase()];
  return n ? { hex: n, alpha: 1 } : null;
}

// First family of a CSS font-family value, resolving var(--deck-font-*).
export function cssFont(value, vars = {}) {
  let v = String(value ?? '').trim();
  const m = /^var\(\s*(--[\w-]+)/.exec(v);
  if (m) v = String(vars[m[1]] || '');
  return v.split(',')[0].replace(/['"]/g, '').trim() || null;
}

export function slugify(s, fallback = 'presentation') {
  const slug = String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return slug || fallback;
}

// Resolve { type: 'template', value: id } → backgrounds.json entry (src or css).
export function templateBackground(id) {
  return backgroundsJson().find((b) => b.id === id) || null;
}
