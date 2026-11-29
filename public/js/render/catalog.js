// Template catalogue cache (GET /api/templates) shared by the renderer and the editor.
// The renderer must draw synchronously, so it reads `catalogSync()` and re-renders once the catalogue
// arrives (see onCatalog). Background SVG text is cached too, because we inline SVGs so the deck accent
// CSS variables can recolour them.

let catalog = null;
let pending = null;
const waiters = new Set();
const svgText = new Map();     // url -> string | Promise

export function loadCatalog() {
  if (catalog) return Promise.resolve(catalog);
  if (!pending) {
    pending = fetch('/api/templates', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((c) => {
        catalog = { themes: [], backgrounds: [], layouts: [], tempSlides: [], textStyles: [], graphics: [], fonts: [], demos: [], ...c };
        catalog.byId = {
          themes: new Map(catalog.themes.map((t) => [t.id, t])),
          backgrounds: new Map(catalog.backgrounds.map((b) => [b.id, b])),
          textStyles: new Map(catalog.textStyles.map((t) => [t.id, t])),
          graphics: new Map(catalog.graphics.map((g) => [g.id, g])),
          fonts: new Map(catalog.fonts.map((f) => [f.family, f])),
        };
        waiters.forEach((fn) => { try { fn(catalog); } catch (e) { console.error(e); } });
        waiters.clear();
        return catalog;
      });
  }
  return pending;
}

export const catalogSync = () => catalog;

// Run fn once the catalogue is available (immediately if it already is). Returns an unsubscribe.
export function onCatalog(fn) {
  if (catalog) { fn(catalog); return () => {}; }
  waiters.add(fn);
  loadCatalog();
  return () => waiters.delete(fn);
}

export function getSvgText(url) {
  const v = svgText.get(url);
  return typeof v === 'string' ? v : null;
}

export function fetchSvgText(url) {
  if (svgText.has(url)) return Promise.resolve(svgText.get(url));
  const p = fetch(url).then((r) => (r.ok ? r.text() : '')).catch(() => '').then((t) => { svgText.set(url, t); return t; });
  svgText.set(url, p);
  return p;
}

// Start loading as soon as any screen imports the renderer.
if (typeof window !== 'undefined') loadCatalog();
