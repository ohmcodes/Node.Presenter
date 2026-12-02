// Presenter annotations shared to the projector. The presenter console owns the drawing; the server only
// validates, bounds and relays it as state.annotation = { key, items, at }. Coordinates are normalized
// (0..1 of the 16:9 slide). The client module public/js/screens/annotate.js draws the items.
export const ANNOT_TOOLS = ['pen', 'highlighter', 'line', 'arrow', 'rect', 'ellipse'];
export const MAX_ANNOT_ITEMS = 400;
export const MAX_ANNOT_POINTS = 20000; // across all items

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 10000) / 10000)) : 0; };
const pt = (q) => (Array.isArray(q) ? [num(q[0]), num(q[1])] : [0, 0]);

/** Validate a client payload. Returns { key, items } or null (clear). Throws on an invalid shape. */
export function sanitizeAnnotation(p) {
  if (!p || p.shared === false || !Array.isArray(p.items) || !p.items.length) return null;
  const key = String(p.key || '').slice(0, 120);
  if (!key) throw new Error('annotation key required');
  let points = 0;
  const items = [];
  for (const it of p.items.slice(-MAX_ANNOT_ITEMS)) {
    if (!it || !ANNOT_TOOLS.includes(it.tool)) continue;
    const base = {
      tool: it.tool,
      color: /^#[0-9a-f]{6}$/i.test(it.color || '') ? it.color : '#ffffff',
      size: Math.min(48, Math.max(1, Math.round(Number(it.size) || 4))),
    };
    if (it.tool === 'pen' || it.tool === 'highlighter') {
      if (!Array.isArray(it.pts) || !it.pts.length) continue;
      const pts = it.pts.slice(0, 4000).map((q) => (it.tool === 'pen' && Array.isArray(q) && q[2] != null ? [...pt(q), Math.round(Math.min(1, Math.max(0, Number(q[2]) || 0)) * 100) / 100] : pt(q)));
      points += pts.length;
      items.push({ ...base, pts });
    } else {
      points += 2;
      items.push({ ...base, a: pt(it.a), b: pt(it.b) });
    }
    if (points > MAX_ANNOT_POINTS) throw new Error('annotation too large');
  }
  return items.length ? { key, items } : null;
}
