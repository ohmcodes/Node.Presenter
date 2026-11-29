// Centre canvas: the slide rendered by the shared renderer in edit mode, plus a selection overlay with
// move / resize / rotate handles, snapping guides and a marquee. Geometry previews during a drag only
// touch the DOM (stage.placeElement); the store is updated once on pointer-up so each drag is one undo
// step and one network save.
import { createStage } from '../render/renderer.js';
import { store } from './state.js';
import { history } from './history.js';
import { ops, bbox } from './ops.js';
import { startTextEdit, stopTextEdit, isEditingText, repositionToolbar } from './richtext.js';
import { h, contextMenu } from './ui.js';

const W = 1920, H = 1080;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const rad = (d) => (d * Math.PI) / 180;

export function mountCanvas(host) {
  const wrap = h('div.canvas-stage');
  host.appendChild(wrap);
  const stage = createStage(wrap, { interactive: true, edit: true });
  const overlay = h('div.sel-overlay');
  wrap.appendChild(overlay);
  const preview = new Map(); // id → geometry while dragging

  const geom = (el) => ({ ...el, ...(preview.get(el.id) || {}) });

  // ---- rendering ---------------------------------------------------------------------------------
  function render() {
    const s = store.currentSlide();
    if (!s) return;
    stage.render(s, store.deck, { step: 0 });
    drawSelection();
  }

  function toScreen(x, y) { return { x: stage.offset.x + x * stage.scale, y: stage.offset.y + y * stage.scale }; }

  function drawSelection(guides = []) {
    overlay.innerHTML = '';
    const s = store.currentSlide();
    if (!s) return;
    const els = s.elements.filter((e) => store.selection.includes(e.id)).map(geom);
    const k = stage.scale;
    for (const e of els) {
      const p = toScreen(e.x, e.y);
      const box = h(`div.sel-box${e.locked ? '.locked' : ''}`, { style: { left: `${p.x}px`, top: `${p.y}px`, width: `${e.w * k}px`, height: `${e.h * k}px`, transform: `rotate(${e.rotate || 0}deg)` } });
      if (els.length === 1 && !e.locked && store.editingText !== e.id) {
        for (const d of HANDLES) box.append(h(`div.handle.h-${d}`, { 'data-handle': d }));
        box.append(h('div.handle.h-rot', { 'data-handle': 'rot', title: 'Rotate (Shift = 15° steps)' }));
        box.append(h('div.sel-size', { text: `${Math.round(e.w)} × ${Math.round(e.h)}${e.rotate ? ` · ${Math.round(e.rotate)}°` : ''}` }));
      }
      if (e.locked) box.append(h('div.sel-lock', { text: '🔒' }));
      overlay.append(box);
    }
    if (els.length > 1) {
      const b = bbox(els), p = toScreen(b.x, b.y);
      overlay.append(h('div.sel-group', { style: { left: `${p.x}px`, top: `${p.y}px`, width: `${b.w * k}px`, height: `${b.h * k}px` } }));
    }
    for (const g of guides) {
      if (g.x != null) { const p = toScreen(g.x, 0); overlay.append(h('div.guide.v', { style: { left: `${p.x}px`, top: `${stage.offset.y}px`, height: `${H * k}px` } })); }
      if (g.y != null) { const p = toScreen(0, g.y); overlay.append(h('div.guide.h', { style: { top: `${p.y}px`, left: `${stage.offset.x}px`, width: `${W * k}px` } })); }
    }
    wrap.style.setProperty('--inv', String(1 / (k || 1)));
    repositionToolbar();
  }
  stage.onLayout = () => drawSelection();

  store.on('select', () => { stopTextEdit(); render(); });
  store.on('deck', () => { if (!isEditingText()) render(); });
  store.on('selection', () => drawSelection());
  store.on('slide', ({ id, render: r, elIds }) => {
    if (id !== store.slideId || r === false) { drawSelection(); return; }
    if (elIds?.length) {
      for (const eid of elIds) { const el = store.element(eid); if (el && store.editingText !== eid) { if (!stage.patchElement(el)) { render(); return; } } }
      drawSelection();
    } else if (!isEditingText()) render();
  });

  // ---- pointer interaction -----------------------------------------------------------------------
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const handle = e.target.closest('[data-handle]');
    const hit = e.target.closest('.ss-el');
    if (isEditingText()) {
      if (hit && hit.dataset.id === store.editingText) return; // let the caret move
      stopTextEdit();
    }
    if (handle) { e.preventDefault(); return handle.dataset.handle === 'rot' ? startRotate(e) : startResize(e, handle.dataset.handle); }
    if (hit && stage.root.contains(hit)) {
      const id = hit.dataset.id;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        store.setSelection(store.selection.includes(id) ? store.selection.filter((x) => x !== id) : [...store.selection, id]);
        return;
      }
      if (!store.selection.includes(id)) store.setSelection([id]);
      if (!store.element(id)?.locked) startMove(e);
      return;
    }
    if (!e.shiftKey) store.setSelection([]);
    startMarquee(e);
  });

  // Pointer capture during a drag retargets click/dblclick to the wrapper, so hit-test by position.
  const hitAt = (x, y) => document.elementsFromPoint(x, y).find((n) => n.classList?.contains('ss-el') && stage.root.contains(n)) || null;

  wrap.addEventListener('dblclick', (e) => {
    const hit = hitAt(e.clientX, e.clientY);
    if (hit) { startTextEdit(stage, hit.dataset.id); drawSelection(); }
  });

  wrap.addEventListener('contextmenu', (e) => {
    const hit = hitAt(e.clientX, e.clientY);
    if (hit && !store.selection.includes(hit.dataset.id)) store.setSelection([hit.dataset.id]);
    const any = store.selection.length > 0;
    contextMenu(e, [
      { label: 'Cut', icon: '✂', kbd: 'Ctrl+X', action: ops.cut, disabled: !any },
      { label: 'Copy', icon: '⧉', kbd: 'Ctrl+C', action: ops.copy, disabled: !any },
      { label: 'Paste', icon: '📋', kbd: 'Ctrl+V', action: ops.paste },
      { label: 'Duplicate', icon: '⊕', kbd: 'Ctrl+D', action: ops.duplicate, disabled: !any },
      '-',
      { label: 'Bring to front', icon: '⤒', action: () => ops.zOrder('front'), disabled: !any },
      { label: 'Bring forward', icon: '↑', action: () => ops.zOrder('forward'), disabled: !any },
      { label: 'Send backward', icon: '↓', action: () => ops.zOrder('backward'), disabled: !any },
      { label: 'Send to back', icon: '⤓', action: () => ops.zOrder('back'), disabled: !any },
      '-',
      { label: 'Group', icon: '▣', kbd: 'Ctrl+G', action: ops.group, disabled: store.selection.length < 2 },
      { label: 'Ungroup', icon: '▢', kbd: 'Ctrl+Shift+G', action: ops.ungroup, disabled: !any },
      { label: 'Lock / unlock', icon: '🔒', action: ops.toggleLock, disabled: !any },
      '-',
      { label: 'Delete', icon: '🗑', kbd: 'Del', action: () => ops.remove(), disabled: !any },
    ]);
  });

  function drag(e, onMove, onUp) {
    wrap.setPointerCapture(e.pointerId);
    const move = (ev) => onMove(ev);
    const up = (ev) => {
      wrap.removeEventListener('pointermove', move);
      wrap.removeEventListener('pointerup', up);
      wrap.removeEventListener('pointercancel', up);
      try { wrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      onUp(ev);
    };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
  }

  // Commit preview geometry to the store as one edit.
  function commitPreview() {
    if (!preview.size) return;
    const changes = new Map(preview);
    preview.clear();
    history.seal();
    store.editSlide((s) => {
      for (const [id, g] of changes) { const el = s.elements.find((x) => x.id === id); if (el) Object.assign(el, g); }
    }, { elIds: [...changes.keys()] });
  }

  // Snap a moving box to slide edges/centre and other elements. Returns { dx, dy, guides }.
  function snap(box, others, alt) {
    if (alt) return { dx: 0, dy: 0, guides: [] };
    const th = 7 / (stage.scale || 1);
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const o of others) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const best = (vals, targets) => {
      let r = null;
      for (const v of vals) for (const t of targets) { const d = t - v; if (Math.abs(d) <= th && (!r || Math.abs(d) < Math.abs(r.d))) r = { d, t }; }
      return r;
    };
    const bx = best([box.x, box.x + box.w / 2, box.x + box.w], xs);
    const by = best([box.y, box.y + box.h / 2, box.y + box.h], ys);
    const guides = [];
    if (bx) guides.push({ x: bx.t });
    if (by) guides.push({ y: by.t });
    return { dx: bx?.d || 0, dy: by?.d || 0, guides };
  }

  function startMove(e) {
    const start = stage.toStage(e.clientX, e.clientY);
    const s = store.currentSlide();
    const sel = s.elements.filter((x) => store.selection.includes(x.id) && !x.locked);
    const others = s.elements.filter((x) => !store.selection.includes(x.id));
    const b0 = bbox(sel);
    let moved = false;
    drag(e, (ev) => {
      const p = stage.toStage(ev.clientX, ev.clientY);
      let dx = p.x - start.x, dy = p.y - start.y;
      if (!moved && Math.hypot(dx, dy) * stage.scale < 3) return;
      moved = true;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // axis lock
      const sn = snap({ x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h }, others, ev.altKey);
      dx = Math.round(dx + sn.dx); dy = Math.round(dy + sn.dy);
      for (const el of sel) { preview.set(el.id, { x: el.x + dx, y: el.y + dy }); stage.placeElement(geom(el)); }
      drawSelection(sn.guides);
    }, () => { if (moved) commitPreview(); drawSelection(); });
  }

  function startResize(e, dir) {
    const el = store.element(store.selection[0]);
    if (!el) return;
    const start = stage.toStage(e.clientX, e.clientY);
    const r = rad(el.rotate || 0);
    const ux = [Math.cos(r), Math.sin(r)], uy = [-Math.sin(r), Math.cos(r)];
    const sx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
    const sy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;
    const c0 = [el.x + el.w / 2, el.y + el.h / 2];
    const ax = (-sx * el.w) / 2, ay = (-sy * el.h) / 2;
    const anchor = [c0[0] + ax * ux[0] + ay * uy[0], c0[1] + ax * ux[1] + ay * uy[1]];
    const ratio = el.w / el.h;
    const keepRatioDefault = ['image', 'icon', 'svg', 'video'].includes(el.type) && sx && sy;
    drag(e, (ev) => {
      const p = stage.toStage(ev.clientX, ev.clientY);
      const d = [p.x - start.x, p.y - start.y];
      const lx = d[0] * ux[0] + d[1] * ux[1], ly = d[0] * uy[0] + d[1] * uy[1];
      let w = sx ? Math.max(8, el.w + sx * lx) : el.w;
      let hh = sy ? Math.max(8, el.h + sy * ly) : el.h;
      if ((ev.shiftKey !== keepRatioDefault) && sx && sy) { if (w / ratio > hh) hh = w / ratio; else w = hh * ratio; }
      // The opposite edge/corner (anchor) stays fixed in world space; for edge handles the anchor
      // sits on the centre line, so the same formula keeps the other axis centred.
      const cx = anchor[0] + ((sx * w) / 2) * ux[0] + ((sy * hh) / 2) * uy[0];
      const cy = anchor[1] + ((sx * w) / 2) * ux[1] + ((sy * hh) / 2) * uy[1];
      preview.set(el.id, { x: Math.round(cx - w / 2), y: Math.round(cy - hh / 2), w: Math.round(w), h: Math.round(hh) });
      stage.placeElement(geom(el));
      drawSelection();
    }, () => { commitPreview(); const fresh = store.element(el.id); if (fresh) stage.patchElement(fresh); drawSelection(); });
  }

  function startRotate(e) {
    const el = store.element(store.selection[0]);
    if (!el) return;
    const c = [el.x + el.w / 2, el.y + el.h / 2];
    drag(e, (ev) => {
      const p = stage.toStage(ev.clientX, ev.clientY);
      let a = (Math.atan2(p.y - c[1], p.x - c[0]) * 180) / Math.PI + 90;
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      else for (const t of [0, 90, 180, 270, 360]) if (Math.abs(((a + 360) % 360) - t) < 3) a = t;
      a = ((Math.round(a) % 360) + 360) % 360;
      if (a > 180) a -= 360;
      preview.set(el.id, { rotate: a });
      stage.placeElement(geom(el));
      drawSelection();
    }, () => { commitPreview(); drawSelection(); });
  }

  function startMarquee(e) {
    const start = stage.toStage(e.clientX, e.clientY);
    const base = e.shiftKey ? [...store.selection] : [];
    const box = h('div.marquee');
    let active = false;
    drag(e, (ev) => {
      const p = stage.toStage(ev.clientX, ev.clientY);
      const x = Math.min(p.x, start.x), y = Math.min(p.y, start.y), w = Math.abs(p.x - start.x), hh = Math.abs(p.y - start.y);
      if (!active && (w + hh) * stage.scale < 4) return;
      if (!active) { active = true; overlay.append(box); }
      const sp = toScreen(x, y);
      Object.assign(box.style, { left: `${sp.x}px`, top: `${sp.y}px`, width: `${w * stage.scale}px`, height: `${hh * stage.scale}px` });
      const hits = store.currentSlide().elements.filter((el) => el.x < x + w && el.x + el.w > x && el.y < y + hh && el.y + el.h > y).map((el) => el.id);
      store.selection = [...new Set([...base, ...hits])];
      drawSelection();
      overlay.append(box);
    }, () => { box.remove(); if (active) store.setSelection(store.selection); });
  }

  // ---- keyboard ----------------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (document.body.dataset.mode !== 'edit') return;
    const t = e.target;
    if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector('body > .modal-backdrop')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && k === 'z' && !e.shiftKey) { done(); history.undo(store.deck); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { done(); history.redo(store.deck); return; }
    if (mod && k === 'c') { if (ops.copy()) done(); return; }
    if (mod && k === 'x') { done(); ops.cut(); return; }
    if (mod && k === 'v') { done(); ops.paste(); return; }
    if (mod && k === 'd') { done(); ops.duplicate(); return; }
    if (mod && k === 'a') { done(); ops.selectAll(); return; }
    if (mod && k === 'g') { done(); if (e.shiftKey) ops.ungroup(); else ops.group(); return; }
    if (mod) return;
    if (k === 'delete' || k === 'backspace') { if (store.selection.length) { done(); ops.remove(); } return; }
    if (k === 'escape') { store.setSelection([]); return; }
    if (k === 'enter' && store.selection.length === 1) { done(); startTextEdit(stage, store.selection[0]); drawSelection(); return; }
    const n = e.shiftKey ? 10 : 1;
    const arrows = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] };
    if (arrows[k] && store.selection.length) { done(); ops.nudge(...arrows[k]); }
  });

  // Drop image files straight onto the canvas.
  wrap.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); wrap.classList.add('drop'); } });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('drop'));
  wrap.addEventListener('drop', (e) => {
    wrap.classList.remove('drop');
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    const p = stage.toStage(e.clientX, e.clientY);
    store.emit('drop-files', { files: [...e.dataTransfer.files], at: p });
  });

  return { stage, render, drawSelection, editText: (id) => startTextEdit(stage, id) };
}
