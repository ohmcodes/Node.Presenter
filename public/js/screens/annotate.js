// Presenter annotation layer: draw on the ON AIR monitor with a stylus, a finger or a mouse.
// Pure helpers (no DOM) are exported so node:test can load this file; the DOM part is mountAnnotator().
// Coordinates are stored normalized (0..1 of the monitor box) so a drawing survives resizes and layout
// changes. Stroke widths are stored for a 1280px-wide monitor and scaled with the box width. The layer is
// private to the presenter console: it is never sent to the server or the projector.

export const TOOLS = ['pen', 'highlighter', 'line', 'arrow', 'rect', 'ellipse', 'eraser'];
export const COLORS = ['#ffffff', '#ff1744', '#ffd600', '#00e676', '#00b0ff', '#d500f9', '#000000'];
export const REF_WIDTH = 1280;
export const MAX_ITEMS = 400;
export const MAX_POINTS = 4000;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const clampSize = (v) => Math.min(48, Math.max(1, Math.round(Number(v) || 4)));
export const isShapeTool = (t) => t === 'line' || t === 'arrow' || t === 'rect' || t === 'ellipse';

/** Client point → normalized point inside `rect` (clamped to the box). */
export function toNorm(clientX, clientY, rect) {
  const w = rect.width || 1, h = rect.height || 1;
  return [clamp01((clientX - rect.left) / w), clamp01((clientY - rect.top) / h)];
}

/**
 * End point of a shape drag. With `constrain` (Shift): line/arrow snap to 45° steps, rect/ellipse become
 * square/circle. `box` = { w, h } pixels, needed because normalized axes are not the same length.
 */
export function constrainEnd(tool, a, b, box) {
  const dx = (b[0] - a[0]) * box.w, dy = (b[1] - a[1]) * box.h;
  let nx = dx, ny = dy;
  if (tool === 'line' || tool === 'arrow') {
    const len = Math.hypot(dx, dy);
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    nx = Math.cos(ang) * len; ny = Math.sin(ang) * len;
  } else if (tool === 'rect' || tool === 'ellipse') {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    nx = Math.sign(dx || 1) * m; ny = Math.sign(dy || 1) * m;
  }
  return [clamp01(a[0] + nx / box.w), clamp01(a[1] + ny / box.h)];
}

/** Arrow head: two wing points (pixel space) for a line a→b with the given stroke width. */
export function arrowHead(a, b, width) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const len = Math.max(12, width * 4);
  const wing = (d) => [b[0] - len * Math.cos(ang + d), b[1] - len * Math.sin(ang + d)];
  return [wing(Math.PI / 7), wing(-Math.PI / 7)];
}

/** Distance from point p to segment a–b (any consistent unit). */
export function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Does the eraser at normalized point `p` (radius `r` px) touch this annotation? `box` = { w, h } px. */
export function hitItem(item, p, r, box) {
  const px = (q) => [q[0] * box.w, q[1] * box.h];
  const P = px(p);
  const reach = r + (item.size * box.w / REF_WIDTH) / 2;
  if (item.tool === 'pen' || item.tool === 'highlighter') {
    const pts = item.pts.map(px);
    if (pts.length === 1) return Math.hypot(P[0] - pts[0][0], P[1] - pts[0][1]) <= reach;
    for (let i = 1; i < pts.length; i++) if (segDist(P, pts[i - 1], pts[i]) <= reach) return true;
    return false;
  }
  const a = px(item.a), b = px(item.b);
  if (item.tool === 'line' || item.tool === 'arrow') return segDist(P, a, b) <= reach;
  if (item.tool === 'rect') {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    return c.some((q, i) => segDist(P, q, c[(i + 1) % 4]) <= reach);
  }
  if (item.tool === 'ellipse') {
    const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
    const rx = Math.abs(b[0] - a[0]) / 2 || 0.5, ry = Math.abs(b[1] - a[1]) / 2 || 0.5;
    const k = Math.hypot((P[0] - cx) / rx, (P[1] - cy) / ry); // 1 on the outline
    return Math.abs(k - 1) * Math.min(rx, ry) <= reach;
  }
  return false;
}

/** Remove every item the eraser touches. Returns the same array when nothing was hit. */
export function eraseAt(items, p, r, box) {
  const kept = items.filter((it) => !hitItem(it, p, r, box));
  return kept.length === items.length ? items : kept;
}

/** Draw one annotation onto a 2D context whose pixel size is `w` × `h`. */
export function drawItem(ctx, item, w, h) {
  const width = Math.max(1, item.size * w / REF_WIDTH);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = item.color; ctx.fillStyle = item.color;
  ctx.lineWidth = item.tool === 'highlighter' ? width * 3 : width;
  ctx.globalAlpha = item.tool === 'highlighter' ? 0.35 : 1;
  if (item.tool === 'highlighter') ctx.lineCap = 'butt';
  if (item.tool === 'pen' || item.tool === 'highlighter') {
    const pts = item.pts;
    if (pts.length === 1) {
      ctx.beginPath(); ctx.arc(pts[0][0] * w, pts[0][1] * h, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
    } else if (item.tool === 'pen' && pts.some((q) => q[2] != null && q[2] !== 0.5)) {
      // pressure-sensitive pen: one short segment per step so the width can change along the stroke
      for (let i = 1; i < pts.length; i++) {
        const pr = ((pts[i][2] ?? 0.5) + (pts[i - 1][2] ?? 0.5)) / 2;
        ctx.lineWidth = width * (0.35 + pr * 1.3);
        ctx.beginPath(); ctx.moveTo(pts[i - 1][0] * w, pts[i - 1][1] * h); ctx.lineTo(pts[i][0] * w, pts[i][1] * h); ctx.stroke();
      }
    } else {
      ctx.beginPath(); ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length - 1; i++) { // quadratic smoothing through segment midpoints
        const mx = (pts[i][0] + pts[i + 1][0]) / 2 * w, my = (pts[i][1] + pts[i + 1][1]) / 2 * h;
        ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * w, last[1] * h);
      ctx.stroke();
    }
  } else {
    const a = [item.a[0] * w, item.a[1] * h], b = [item.b[0] * w, item.b[1] * h];
    ctx.beginPath();
    if (item.tool === 'line' || item.tool === 'arrow') {
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      if (item.tool === 'arrow') {
        const [p1, p2] = arrowHead(a, b, width);
        ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      }
    } else if (item.tool === 'rect') {
      ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    } else if (item.tool === 'ellipse') {
      ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Largest 16:9 box centred in a w × h container (where the letterboxed slide sits). */
export function fitRect(w, h, ar = 16 / 9) {
  if (!(w > 0) || !(h > 0)) return { left: 0, top: 0, width: 0, height: 0 };
  const width = Math.min(w, h * ar), height = width / ar;
  return { left: (w - width) / 2, top: (h - height) / 2, width, height };
}

/** Key a drawing belongs to: the slide (deck or temp) and click step on air. Shared with the server state. */
export const annotKeyFor = (pos) => (pos?.slideId ? `${pos.temp ? 't' : 's'}:${pos.slideId}:${pos.step || 0}` : '');

/** Per-slide annotation store with undo/redo. Pure, so it is unit-tested. */
export function createStore() {
  const pages = new Map(); // key → { items, redo }
  let key = '';
  const page = () => { if (!pages.has(key)) pages.set(key, { items: [], redo: [] }); return pages.get(key); };
  return {
    setKey(k) { key = String(k); if (pages.size > 60) pages.delete(pages.keys().next().value); },
    get items() { return page().items; },
    add(item) { const p = page(); p.items = [...p.items, item].slice(-MAX_ITEMS); p.redo = []; },
    replace(items) { const p = page(); if (items !== p.items) { p.items = items; p.redo = []; } },
    undo() { const p = page(); const it = p.items[p.items.length - 1]; if (!it) return false; p.items = p.items.slice(0, -1); p.redo.push(it); return true; },
    redo() { const p = page(); const it = p.redo.pop(); if (!it) return false; p.items = [...p.items, it]; return true; },
    clear() { const p = page(); if (!p.items.length) return false; p.items = []; p.redo = []; return true; },
    canUndo() { return page().items.length > 0; },
    canRedo() { return page().redo.length > 0; },
  };
}

// ---------------------------------------------------------------------------------------------
// DOM part
// ---------------------------------------------------------------------------------------------
const PREF_KEY = 'ss_annot_prefs';
const ICONS = { pen: '✎', highlighter: '🖍', line: '╱', arrow: '➚', rect: '▭', ellipse: '◯', eraser: '⌫' };
const LABELS = { pen: 'Pen', highlighter: 'Highlighter', line: 'Line', arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', eraser: 'Eraser (erases whole marks)' };

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return {
      tool: TOOLS.includes(p.tool) ? p.tool : 'pen',
      color: /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : COLORS[1],
      size: clampSize(p.size || 5),
    };
  } catch { return { tool: 'pen', color: COLORS[1], size: 5 }; }
}

/**
 * Mount the annotation layer on a monitor element (`mon` must be position:relative).
 * Returns { setKey(key), setActive(on), toggle(), isActive(), undo(), redo(), clear(), destroy() }.
 * `onActive(on)` is called whenever the drawing mode changes.
 */
export function mountAnnotator(mon, { onActive = () => {}, onChange = () => {} } = {}) {
  const prefs = loadPrefs();
  const store = createStore();
  let active = false;
  let cur = null;            // item being drawn
  let activePointer = null;  // pointerId currently drawing
  let lastPen = 0;           // time of the last pen contact (palm rejection)
  let raf = 0;

  const canvas = document.createElement('canvas');
  canvas.className = 'annot-canvas';
  canvas.style.inset = 'auto';
  canvas.setAttribute('aria-hidden', 'true');
  mon.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const bar = document.createElement('div');
  bar.className = 'annot-bar glass hidden';
  bar.setAttribute('data-no-gesture', ''); bar.setAttribute('data-no-hotkey', '');
  bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Annotation tools');
  bar.innerHTML = `
    <div class="annot-row" data-tools>${TOOLS.map((t) => `<button type="button" class="btn icon" data-tool="${t}" title="${LABELS[t]}" aria-label="${LABELS[t]}">${ICONS[t]}</button>`).join('')}</div>
    <div class="annot-row" data-colors>${COLORS.map((c) => `<button type="button" class="annot-sw" data-color="${c}" style="--c:${c}" title="${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" class="annot-pick" title="Custom colour" aria-label="Custom colour"></div>
    <div class="annot-row"><span class="annot-dot" aria-hidden="true"></span><input type="range" min="1" max="48" step="1" class="annot-size" title="Size" aria-label="Stroke size"></div>
    <div class="annot-row"><button type="button" class="btn icon" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button><button type="button" class="btn icon" data-act="redo" title="Redo (Ctrl+Y)" aria-label="Redo">↷</button><button type="button" class="btn icon" data-act="clear" title="Clear this slide's drawing" aria-label="Clear drawing">🗑</button><button type="button" class="btn icon" data-act="done" title="Stop drawing (Esc)" aria-label="Done">✕</button></div>`;
  mon.appendChild(bar);

  const size = () => { const r = canvas.getBoundingClientRect(); return { w: r.width || 1, h: r.height || 1 }; };

  function fit() { // the canvas covers exactly the letterboxed 16:9 slide, so marks line up on every screen
    const f = fitRect(mon.clientWidth, mon.clientHeight);
    const st = canvas.style;
    st.left = `${f.left}px`; st.top = `${f.top}px`; st.width = `${f.width}px`; st.height = `${f.height}px`;
  }

  function render() {
    raf = 0;
    fit();
    const { w, h } = size();
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const it of store.items) drawItem(ctx, it, w, h);
    if (cur) drawItem(ctx, cur, w, h);
  }
  const redraw = () => { if (!raf) raf = requestAnimationFrame(render); };

  function syncBar() {
    bar.querySelectorAll('[data-tool]').forEach((b) => { const on = b.dataset.tool === prefs.tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    bar.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('on', b.dataset.color.toLowerCase() === prefs.color.toLowerCase()));
    bar.querySelector('.annot-pick').value = prefs.color;
    bar.querySelector('.annot-size').value = String(prefs.size);
    const dot = bar.querySelector('.annot-dot');
    dot.style.background = prefs.color; dot.style.width = dot.style.height = `${Math.max(4, Math.min(28, prefs.size))}px`;
    bar.querySelector('[data-act=undo]').disabled = !store.canUndo();
    bar.querySelector('[data-act=redo]').disabled = !store.canRedo();
    bar.querySelector('[data-act=clear]').disabled = !store.canUndo();
    canvas.dataset.tool = prefs.tool;
  }
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* ignore */ } };

  function setActive(on) {
    on = !!on;
    if (on === active) return;
    active = on;
    cur = null; activePointer = null;
    canvas.classList.toggle('drawing', on);
    bar.classList.toggle('hidden', !on);
    mon.classList.toggle('annotating', on);
    syncBar(); redraw();
    onActive(on);
  }

  // ---- pointer input (pen, touch, mouse) ----
  const pointFrom = (e) => {
    const p = toNorm(e.clientX, e.clientY, canvas.getBoundingClientRect());
    return e.pointerType === 'pen' && e.pressure > 0 ? [p[0], p[1], Math.round(e.pressure * 100) / 100] : [p[0], p[1], 0.5];
  };
  const eraserNow = (e) => prefs.tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32 || e.button === 5));

  function eraseWith(e) {
    const { w, h } = size();
    const p = toNorm(e.clientX, e.clientY, canvas.getBoundingClientRect());
    const r = Math.max(8, prefs.size * w / REF_WIDTH * 1.5);
    const next = eraseAt(store.items, p, r, { w, h });
    if (next !== store.items) { store.replace(next); syncBar(); redraw(); onChange(store.items); }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!active || activePointer != null) return;
    if (e.pointerType === 'pen') lastPen = Date.now();
    else if (e.pointerType === 'touch' && Date.now() - lastPen < 2500) return; // palm while writing with a pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    activePointer = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (eraserNow(e)) { cur = null; canvas.dataset.erasing = '1'; eraseWith(e); return; }
    const p = pointFrom(e);
    cur = isShapeTool(prefs.tool)
      ? { tool: prefs.tool, color: prefs.color, size: prefs.size, a: [p[0], p[1]], b: [p[0], p[1]] }
      : { tool: prefs.tool, color: prefs.color, size: prefs.size, pts: [p] };
    redraw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== activePointer) return;
    e.preventDefault();
    if (canvas.dataset.erasing) { eraseWith(e); return; }
    if (!cur) return;
    const evs = (e.getCoalescedEvents?.() || []).filter(Boolean);
    for (const ev of (evs.length ? evs : [e])) {
      const p = pointFrom(ev);
      if (cur.pts) { if (cur.pts.length < MAX_POINTS) cur.pts.push(p); }
      else { const { w, h } = size(); cur.b = e.shiftKey ? constrainEnd(cur.tool, cur.a, p, { w, h }) : [p[0], p[1]]; }
    }
    redraw();
  });
  const finish = (e) => {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    delete canvas.dataset.erasing;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (cur) {
      const tiny = cur.a && Math.hypot((cur.b[0] - cur.a[0]), (cur.b[1] - cur.a[1])) < 0.004; // a stray tap is not a shape
      if (!tiny && e.type !== 'pointercancel') { store.add(cur); onChange(store.items); }
      cur = null;
    }
    syncBar(); redraw();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('contextmenu', (e) => { if (active) e.preventDefault(); });
  // The drawing surface owns touches: no swipe/tap gestures (bindTouch) or browser scroll/zoom behind it.
  for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
    canvas.addEventListener(t, (e) => { if (active) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } }, { passive: false });
  }

  // ---- toolbar ----
  bar.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tool]');
    const c = e.target.closest('[data-color]');
    const a = e.target.closest('[data-act]');
    if (t) { prefs.tool = t.dataset.tool; savePrefs(); }
    else if (c) { prefs.color = c.dataset.color; savePrefs(); }
    else if (a) {
      if (a.dataset.act === 'undo') store.undo();
      else if (a.dataset.act === 'redo') store.redo();
      else if (a.dataset.act === 'clear') store.clear();
      else if (a.dataset.act === 'done') setActive(false);
      redraw();
      if (a) onChange(store.items);
    }
    syncBar();
  });
  bar.querySelector('.annot-pick').addEventListener('input', (e) => { prefs.color = e.target.value; savePrefs(); syncBar(); });
  bar.querySelector('.annot-size').addEventListener('input', (e) => { prefs.size = clampSize(e.target.value); savePrefs(); syncBar(); });

  // ---- keyboard (only while drawing) ----
  const onKey = (e) => {
    if (!active || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { e.preventDefault(); setActive(false); }
    else if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); syncBar(); redraw(); onChange(store.items); }
    else if (mod && e.code === 'KeyY') { e.preventDefault(); store.redo(); syncBar(); redraw(); onChange(store.items); }
    else if (!mod && !e.altKey) {
      const map = { Digit1: 'pen', Digit2: 'highlighter', Digit3: 'line', Digit4: 'arrow', Digit5: 'rect', Digit6: 'ellipse', Digit7: 'eraser' };
      if (map[e.code]) { prefs.tool = map[e.code]; savePrefs(); syncBar(); }
    }
  };
  window.addEventListener('keydown', onKey);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(redraw) : null;
  ro?.observe(mon);
  syncBar();

  return {
    setKey(k) { if (cur) cur = null; store.setKey(k); syncBar(); redraw(); },
    items: () => store.items,
    setActive,
    toggle() { setActive(!active); },
    isActive: () => active,
    undo() { store.undo(); syncBar(); redraw(); },
    redo() { store.redo(); syncBar(); redraw(); },
    clear() { store.clear(); syncBar(); redraw(); },
    destroy() { window.removeEventListener('keydown', onKey); ro?.disconnect(); canvas.remove(); bar.remove(); },
  };
}

/**
 * Read-only annotation layer for the projector and crew screens. `container` is the full-screen stage
 * host; the slide is letterboxed 16:9 inside it, and the canvas covers exactly that box.
 * Returns { set(items | null), destroy() }.
 */
export function createAnnotView(container) {
  const canvas = document.createElement('canvas');
  canvas.className = 'annot-canvas annot-view';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.inset = 'auto';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let items = null;
  const render = () => {
    const f = fitRect(container.clientWidth, container.clientHeight);
    Object.assign(canvas.style, { left: `${f.left}px`, top: `${f.top}px`, width: `${f.width}px`, height: `${f.height}px`, display: items ? 'block' : 'none' });
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(f.width * dpr), ph = Math.round(f.height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, f.width, f.height);
    for (const it of items || []) drawItem(ctx, it, f.width, f.height);
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(render) : null;
  ro?.observe(container);
  render();
  return { set(next) { items = next && next.length ? next : null; render(); }, destroy() { ro?.disconnect(); canvas.remove(); } };
}
