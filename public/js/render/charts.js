// Minimal SVG charts (bar / line / pie). No library: slides must render identically on every screen
// and in the HTML export, and these three kinds cover what presenters actually use.
import { escapeHtml, safeColor } from './sanitize.js';

export const PALETTE = ['var(--deck-accent)', 'var(--deck-accent-2)', '#ff2bd6', '#ffb300', '#00e676', '#ff3d00', '#2979ff', '#c6ff00'];
const fmt = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v * 100) / 100));

export function normalizeData(data) {
  if (!Array.isArray(data)) return [];
  return data.map((r) => (Array.isArray(r) ? [String(r[0] ?? ''), Number(r[1]) || 0] : [String(r?.label ?? ''), Number(r?.value) || 0])).slice(0, 40);
}

export function chartSvg(props, w, h, style = {}) {
  const data = normalizeData(props?.data);
  w = Number(w) || 400; h = Number(h) || 300;
  const fs = Number(style.fontSize) || Math.max(16, Math.round(Math.min(w, h) / 22));
  // Every value below ends up in SVG markup inserted with innerHTML: colours are validated, text escaped.
  const color = escapeHtml(safeColor(style.color, 'var(--deck-text)'));
  const kind = ['bar', 'line', 'pie'].includes(props?.kind) ? props.kind : 'bar';
  let inner = '';
  if (!data.length) inner = `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" style="fill:${color};opacity:.6" font-size="${fs}">No data</text>`;
  else if (kind === 'pie') inner = pie(data, w, h, fs, color, !!props.donut);
  else inner = axes(data, w, h, fs, color, kind);
  return `<svg class="ss-chart" viewBox="0 0 ${w} ${h}" width="100%" height="100%" font-family="inherit">${inner}</svg>`;
}

function axes(data, w, h, fs, color, kind) {
  const left = fs * 3, bottom = fs * 2.2, top = fs * 1.6, right = fs;
  const cw = w - left - right, ch = h - top - bottom;
  const max = Math.max(...data.map((d) => d[1]), 0) || 1;
  const min = Math.min(0, ...data.map((d) => d[1]));
  const span = max - min || 1;
  const y = (v) => top + ch - ((v - min) / span) * ch;
  let out = '';
  for (let i = 0; i <= 4; i++) {
    const v = min + (span * i) / 4;
    out += `<line x1="${left}" x2="${w - right}" y1="${y(v)}" y2="${y(v)}" style="stroke:${color};opacity:.12"/>`;
    out += `<text x="${left - fs * 0.4}" y="${y(v) + fs * 0.35}" text-anchor="end" font-size="${fs * 0.8}" style="fill:${color};opacity:.6">${escapeHtml(fmt(v))}</text>`;
  }
  const step = cw / data.length;
  if (kind === 'line') {
    const pts = data.map((d, i) => [left + step * (i + 0.5), y(d[1])]);
    out += `<path d="M${pts[0][0]} ${y(min)} L${pts.map((p) => p.join(' ')).join(' L')} L${pts.at(-1)[0]} ${y(min)}Z" style="fill:var(--deck-accent);opacity:.15"/>`;
    out += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" style="stroke:var(--deck-accent)" stroke-width="${Math.max(3, fs / 6)}" stroke-linejoin="round"/>`;
    pts.forEach((p, i) => { out += `<circle cx="${p[0]}" cy="${p[1]}" r="${fs / 3.2}" style="fill:var(--deck-accent)"/><text x="${p[0]}" y="${p[1] - fs * 0.6}" text-anchor="middle" font-size="${fs * 0.8}" style="fill:${color}">${escapeHtml(fmt(data[i][1]))}</text>`; });
  } else {
    const bw = step * 0.62;
    data.forEach((d, i) => {
      const x = left + step * i + (step - bw) / 2;
      const y0 = y(Math.max(0, d[1])), y1 = y(Math.min(0, d[1]));
      out += `<rect x="${x}" y="${y0}" width="${bw}" height="${Math.max(1, y1 - y0)}" rx="${Math.min(10, bw / 6)}" style="fill:${PALETTE[i % 2 ? 1 : 0]}"/>`;
      out += `<text x="${x + bw / 2}" y="${y0 - fs * 0.4}" text-anchor="middle" font-size="${fs * 0.85}" style="fill:${color}">${escapeHtml(fmt(d[1]))}</text>`;
    });
  }
  data.forEach((d, i) => { out += `<text x="${left + step * (i + 0.5)}" y="${h - bottom + fs * 1.3}" text-anchor="middle" font-size="${fs}" style="fill:${color}">${escapeHtml(d[0])}</text>`; });
  return out;
}

function pie(data, w, h, fs, color, donut) {
  const total = data.reduce((a, d) => a + Math.max(0, d[1]), 0) || 1;
  const legendW = Math.min(w * 0.45, fs * 12);
  const r = Math.min((w - legendW) / 2, h / 2) * 0.9;
  const cx = (w - legendW) / 2, cy = h / 2;
  let a0 = -Math.PI / 2, out = '';
  data.forEach((d, i) => {
    const frac = Math.max(0, d[1]) / total;
    const a1 = a0 + frac * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`;
    out += frac >= 0.9999
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" style="fill:${PALETTE[i % PALETTE.length]}"/>`
      : `<path d="M${cx} ${cy} L${p(a0)} A${r} ${r} 0 ${large} 1 ${p(a1)}Z" style="fill:${PALETTE[i % PALETTE.length]};stroke:var(--deck-bg)" stroke-width="3"/>`;
    const mid = (a0 + a1) / 2;
    if (frac > 0.06) out += `<text x="${cx + r * 0.62 * Math.cos(mid)}" y="${cy + r * 0.62 * Math.sin(mid) + fs * 0.35}" text-anchor="middle" font-size="${fs * 0.9}" font-weight="700" fill="#fff">${Math.round(frac * 100)}%</text>`;
    a0 = a1;
  });
  if (donut) out += `<circle cx="${cx}" cy="${cy}" r="${r * 0.55}" style="fill:var(--deck-bg)"/>`;
  const lx = w - legendW + fs, ly = cy - (data.length * fs * 1.5) / 2;
  data.forEach((d, i) => {
    out += `<rect x="${lx}" y="${ly + i * fs * 1.5}" width="${fs}" height="${fs}" rx="3" style="fill:${PALETTE[i % PALETTE.length]}"/>`;
    out += `<text x="${lx + fs * 1.5}" y="${ly + i * fs * 1.5 + fs * 0.85}" font-size="${fs}" style="fill:${color}">${escapeHtml(d[0])}</text>`;
  });
  return out;
}
