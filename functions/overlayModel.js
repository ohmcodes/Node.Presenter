// Overlay state shapes and input cleaning (docs/ARCHITECTURE.md → "Live state" → overlays).
// state.overlays is on air; state.previewOverlays has the same shape and is crew-only (staged in the
// studio's Preview monitor until overlay:take copies it to program). New fields are optional with
// defaults that keep the original look.
export const POS9 = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
export const TICKER_POS = ['top', 'middle', 'bottom'];
export const OVERLAY_NAMES = ['lowerThird', 'ticker', 'clock', 'countdown', 'logo'];

export function defaultOverlays() {
  return {
    lowerThird: { visible: false, title: '', subtitle: '', image: null, position: 'bottom-left' },
    ticker: { visible: false, text: '', label: 'LIVE', showLabel: true, useLogo: false, position: 'bottom' },
    clock: { visible: false, position: 'top-right' },
    countdown: { visible: false, endsAt: null, label: '', position: 'center' },
    logo: { visible: false, image: null, position: 'top-left' },
  };
}

// Image URLs: site-relative paths (media library: /media/<token>/…, /assets/…) or http(s). Nothing else
// (no javascript:, no data: URLs, which could be megabytes in every state broadcast).
export function cleanImage(u) {
  if (u == null || u === '') return null;
  const s = String(u).trim().slice(0, 2000);
  if (/^\/(?!\/)[^\s"'<>\\]*$/.test(s)) return s;
  try {
    const url = new URL(s);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch { return null; }
}

const str = (v, max) => String(v ?? '').slice(0, max);
const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);

// Only known fields are kept; missing fields stay as they are (partial update).
export function cleanOverlayPatch(name, data = {}, cur = {}) {
  const d = data && typeof data === 'object' ? data : {};
  const out = {};
  const has = (k) => Object.hasOwn(d, k);
  if (has('visible')) out.visible = !!d.visible;
  switch (name) {
    case 'lowerThird':
      if (has('title')) out.title = str(d.title, 200);
      if (has('subtitle')) out.subtitle = str(d.subtitle, 300);
      if (has('image')) out.image = cleanImage(d.image);
      if (has('position')) out.position = pick(d.position, POS9, cur.position || 'bottom-left');
      break;
    case 'ticker':
      if (has('text')) out.text = str(d.text, 1000);
      if (has('label')) out.label = str(d.label, 40);
      if (has('showLabel')) out.showLabel = !!d.showLabel;
      if (has('useLogo')) out.useLogo = !!d.useLogo;
      if (has('position')) out.position = pick(d.position, TICKER_POS, cur.position || 'bottom');
      break;
    case 'clock':
      if (has('position')) out.position = pick(d.position, POS9, cur.position || 'top-right');
      break;
    case 'countdown':
      if (has('endsAt')) { const n = Number(d.endsAt); out.endsAt = Number.isFinite(n) && n > 0 ? n : null; }
      if (has('label')) out.label = str(d.label, 120);
      if (has('position')) out.position = pick(d.position, POS9, cur.position || 'center');
      break;
    case 'logo':
      if (has('image')) out.image = cleanImage(d.image);
      if (has('position')) out.position = pick(d.position, POS9, cur.position || 'top-left');
      break;
    default:
  }
  return out;
}

// Saved state (maybe from an older version) → full shape, every overlay filled with defaults.
export function mergeOverlays(saved) {
  const base = defaultOverlays();
  for (const name of OVERLAY_NAMES) base[name] = { ...base[name], ...(saved?.[name] && typeof saved[name] === 'object' ? saved[name] : {}) };
  return base;
}
