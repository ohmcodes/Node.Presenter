// Element operations shared by the canvas, keyboard shortcuts, context menus and the inspector.
import { store, uid, clone, newElement } from './state.js';
import { toast } from '../core/api.js';

const STAGE = { w: 1920, h: 1080 };
const CLIP_KEY = 'ss_editor_clipboard';

const maxZ = (s) => Math.max(0, ...s.elements.map((e) => Number(e.z) || 0));
const bbox = (els) => {
  const xs = els.map((e) => e.x), ys = els.map((e) => e.y);
  const x2 = els.map((e) => e.x + e.w), y2 = els.map((e) => e.y + e.h);
  const b = { x: Math.min(...xs), y: Math.min(...ys), r: Math.max(...x2), b: Math.max(...y2) };
  return { ...b, w: b.r - b.x, h: b.b - b.y };
};

export const ops = {
  // Add an element centred on the stage (unless x/y given) on top of everything, then select it.
  add(type, partial = {}) {
    const s = store.currentSlide();
    if (!s) return null;
    const el = newElement(type, partial);
    if (partial.x == null) el.x = Math.round((STAGE.w - el.w) / 2);
    if (partial.y == null) el.y = Math.round((STAGE.h - el.h) / 2);
    el.z = maxZ(s) + 1;
    store.editSlide((sl) => { sl.elements.push(el); });
    store.setSelection([el.id]);
    return el;
  },

  remove(ids = store.selection) {
    if (!ids.length) return;
    store.editSlide((s) => { s.elements = s.elements.filter((e) => !ids.includes(e.id) || e.locked); });
    store.setSelection([]);
  },

  duplicate() {
    const els = store.selectedEls();
    if (!els.length) return;
    const groupMap = new Map();
    const copies = els.map((e) => {
      const c = clone(e);
      c.id = uid();
      c.x += 40; c.y += 40;
      if (c.group) { if (!groupMap.has(c.group)) groupMap.set(c.group, uid()); c.group = groupMap.get(c.group); }
      c.animations = (c.animations || []).map((a) => ({ ...a, id: uid() }));
      return c;
    });
    store.editSlide((s) => { let z = maxZ(s); copies.forEach((c) => { c.z = ++z; s.elements.push(c); }); });
    store.setSelection(copies.map((c) => c.id));
  },

  copy() {
    const els = store.selectedEls();
    if (!els.length) return false;
    const data = JSON.stringify({ kind: 'stagesync-elements', slideId: store.slideId, els });
    try { localStorage.setItem(CLIP_KEY, data); } catch { /* quota */ }
    navigator.clipboard?.writeText?.(data).catch(() => {});
    return true;
  },

  cut() { if (ops.copy()) ops.remove(); },

  paste() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); } catch { /* ignore */ }
    if (!data?.els?.length) { toast('Clipboard is empty'); return; }
    const same = data.slideId === store.slideId;
    const groupMap = new Map();
    const copies = data.els.map((e) => {
      const c = clone(e);
      c.id = uid();
      if (same) { c.x += 40; c.y += 40; }
      if (c.group) { if (!groupMap.has(c.group)) groupMap.set(c.group, uid()); c.group = groupMap.get(c.group); }
      c.animations = (c.animations || []).map((a) => ({ ...a, id: uid() }));
      return c;
    });
    store.editSlide((s) => { let z = maxZ(s); copies.forEach((c) => { c.z = ++z; s.elements.push(c); }); });
    store.setSelection(copies.map((c) => c.id));
    // Keep the offset growing on repeated pastes.
    if (same) { data.els = copies; try { localStorage.setItem(CLIP_KEY, JSON.stringify(data)); } catch { /* ignore */ } }
  },

  // z-order: front | back | forward | backward. Renumbers z to keep values small and unique.
  zOrder(dir) {
    const ids = store.selection;
    if (!ids.length) return;
    store.editSlide((s) => {
      const order = [...s.elements].sort((a, b) => (a.z || 0) - (b.z || 0));
      const sel = order.filter((e) => ids.includes(e.id));
      let rest = order.filter((e) => !ids.includes(e.id));
      let result;
      if (dir === 'front') result = [...rest, ...sel];
      else if (dir === 'back') result = [...sel, ...rest];
      else {
        result = [...order];
        const step = dir === 'forward' ? 1 : -1;
        const idxs = result.map((e, i) => (ids.includes(e.id) ? i : -1)).filter((i) => i >= 0);
        if (step > 0) idxs.reverse();
        for (const i of idxs) {
          const j = i + step;
          if (j < 0 || j >= result.length || ids.includes(result[j].id)) continue;
          [result[i], result[j]] = [result[j], result[i]];
        }
        rest = null;
      }
      result.forEach((e, i) => { e.z = i + 1; });
    });
  },

  // Align to the selection box (or to the slide when one element is selected).
  align(kind) {
    const els = store.selectedEls().filter((e) => !e.locked);
    if (!els.length) return;
    const box = els.length === 1 ? { x: 0, y: 0, r: STAGE.w, b: STAGE.h, w: STAGE.w, h: STAGE.h } : bbox(els);
    store.editSlide(() => {
      for (const e of els) {
        if (kind === 'left') e.x = box.x;
        if (kind === 'right') e.x = box.r - e.w;
        if (kind === 'hcenter') e.x = Math.round(box.x + (box.w - e.w) / 2);
        if (kind === 'top') e.y = box.y;
        if (kind === 'bottom') e.y = box.b - e.h;
        if (kind === 'vmiddle') e.y = Math.round(box.y + (box.h - e.h) / 2);
      }
    }, { elIds: els.map((e) => e.id) });
  },

  distribute(axis) {
    const els = store.selectedEls().filter((e) => !e.locked);
    if (els.length < 3) { toast('Select 3 or more elements to distribute'); return; }
    const k = axis === 'h' ? 'x' : 'y', d = axis === 'h' ? 'w' : 'h';
    const sorted = [...els].sort((a, b) => a[k] - b[k]);
    const first = sorted[0], last = sorted.at(-1);
    const total = sorted.reduce((a, e) => a + e[d], 0);
    const gap = (last[k] + last[d] - first[k] - total) / (sorted.length - 1);
    store.editSlide(() => {
      let pos = first[k];
      for (const e of sorted) { e[k] = Math.round(pos); pos += e[d] + gap; }
    }, { elIds: els.map((e) => e.id) });
  },

  group() {
    const els = store.selectedEls();
    if (els.length < 2) return;
    const g = uid();
    store.editSlide(() => { els.forEach((e) => { e.group = g; }); }, { render: false });
    toast('Grouped');
  },

  ungroup() {
    const els = store.selectedEls();
    store.editSlide(() => { els.forEach((e) => { delete e.group; }); }, { render: false });
  },

  toggleLock() {
    const els = store.selectedEls();
    if (!els.length) return;
    const lock = !els.every((e) => e.locked);
    store.editSlide(() => { els.forEach((e) => { e.locked = lock; }); }, { render: false });
    store.emit('selection');
  },

  nudge(dx, dy) {
    const els = store.selectedEls().filter((e) => !e.locked);
    if (!els.length) return;
    store.editSlide(() => { els.forEach((e) => { e.x += dx; e.y += dy; }); }, { coalesce: 'nudge', elIds: els.map((e) => e.id) });
  },

  selectAll() { const s = store.currentSlide(); if (s) store.setSelection(s.elements.map((e) => e.id)); },
};

export { bbox };
