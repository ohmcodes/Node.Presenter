// Animations editor (Inspector → Animate). Lists every animation on the slide in play order, grouped
// into click steps, and lets the crew add / reorder / tweak / preview them.
// Each animation is a compact one-line summary (order, trigger, effect, element) that expands to the full
// controls; click-step groups collapse too. Which rows / groups are open is remembered while the same
// slide stays selected (new animations open expanded).
// Reordering writes an explicit `order` to every animation on the slide (the renderer sorts by it).
import { store, uid } from './state.js';
import { buildTimeline, ANIMATION_EFFECTS } from '../render/animate.js';
import { createStage } from '../render/renderer.js';
import { h, selectInput, numInput, textInput, section, modal } from './ui.js';
import { elementLabel } from './elementlist.js';

// Effect ids come from the renderer (single source of truth); labels are for the dropdown only.
const EFFECTS = ANIMATION_EFFECTS;
const EFFECT_LABEL = {
  'slide-blur-in': 'slide + blur', 'flip-in': 'flip', 'rotate-in': 'rotate', 'letter-by-letter': 'letter by letter (text)',
  wave: 'wave (text)', 'glow-pulse': 'glow pulse', 'rubber-band': 'rubber band',
};
const effectOptions = (kind) => (EFFECTS[kind] || EFFECTS.entrance).map((e) => [e, EFFECT_LABEL[e] || e]);
const KIND_ICON = { entrance: '↘', emphasis: '✦', exit: '↗', motion: '〰' };

const label = (el) => elementLabel(el, 28);
const TRIGGER_ICON = { click: '🖱', with: '⇉', after: '⏭' };
const TRIGGER_LABEL = { click: 'On click', with: 'With previous', after: 'After previous' };

// Flatten the slide's animations in timeline order: [{el, a, group}]
function ordered(slide) {
  const tl = buildTimeline(slide);
  const byId = new Map(slide.elements.map((e) => [e.id, e]));
  const rows = [];
  tl.groups.forEach((g, gi) => g.forEach((it) => rows.push({ el: byId.get(it.elId), a: it.a, group: gi })));
  return rows;
}

export function mountAnimPanel() {
  const edit = (fn, key) => store.editSlide(fn, { coalesce: key ? `anim:${key}` : null, render: false });
  // UI state, kept while the same slide stays selected.
  const ui = { slideKey: null, open: new Set(), closedGroups: new Set() };
  const syncSlide = () => {
    const key = `${store.temp ? 't' : 's'}:${store.slideId}`;
    if (ui.slideKey !== key) { ui.slideKey = key; ui.open.clear(); ui.closedGroups.clear(); }
  };

  function renumber(rows) { rows.forEach((r, i) => { r.a.order = i; }); }

  function add(kind) {
    const els = store.selectedEls();
    if (!els.length) return;
    syncSlide();
    edit((s) => {
      const rows = ordered(s);
      renumber(rows);
      let n = rows.length;
      for (const e of els) {
        e.animations = e.animations || [];
        const id = uid();
        ui.open.add(id);
        e.animations.push({ id, kind, effect: EFFECTS[kind][0], trigger: 'click', delay: 0, duration: kind === 'motion' ? 1200 : 600, path: kind === 'motion' ? [[400, 0]] : null, order: n++ });
      }
    });
    store.emit('show-inspector', 'animate');
  }

  function move(slide, aId, delta) {
    edit((s) => {
      const rows = ordered(s);
      const i = rows.findIndex((r) => r.a.id === aId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= rows.length) return;
      [rows[i], rows[j]] = [rows[j], rows[i]];
      renumber(rows);
    });
    store.emit('show-inspector', 'animate');
  }

  function remove(aId) {
    edit((s) => { for (const e of s.elements) e.animations = (e.animations || []).filter((a) => a.id !== aId); });
    store.emit('show-inspector', 'animate');
  }

  function patch(aId, k, v, rebuild = false) {
    edit((s) => { for (const e of s.elements) for (const a of e.animations || []) if (a.id === aId) a[k] = v; }, `${aId}:${k}`);
    if (rebuild) store.emit('show-inspector', 'animate');
  }

  function build() {
    const s = store.currentSlide();
    if (!s) return [];
    const out = [];
    const sel = store.selectedEls();
    out.push(section('Add animation',
      sel.length
        ? h('div.btn-row.wide', {}, ...Object.keys(EFFECTS).map((k) => h('button.btn.tiny', { text: `${KIND_ICON[k]} ${k}`, on: { click: () => add(k) } })))
        : h('p.hint.wide.muted', { text: 'Select an element on the canvas to add an animation to it.' }),
      h('button.btn.tiny.wide', { text: '▶ Preview slide', on: { click: preview } })));

    const rows = ordered(s);
    const tl = buildTimeline(s);
    syncSlide();
    const rerender = () => store.emit('show-inspector', 'animate');
    const list = h('div.anim-list');
    if (!rows.length) list.append(h('div.empty.muted', { text: 'No animations on this slide.' }));
    else {
      const allOpen = rows.every((r) => ui.open.has(r.a.id)) && !ui.closedGroups.size;
      const noneOpen = !rows.some((r) => ui.open.has(r.a.id)) && !ui.closedGroups.size;
      list.append(h('div.anim-tools', {},
        h('span.muted', { text: `${rows.length} animation${rows.length === 1 ? '' : 's'}` }), h('div.grow'),
        h('button.btn.tiny.ghost', { type: 'button', text: '▸ Collapse all', disabled: noneOpen, on: { click: () => { ui.open.clear(); ui.closedGroups.clear(); rerender(); } } }),
        h('button.btn.tiny.ghost', { type: 'button', text: '▾ Expand all', disabled: allOpen, on: { click: () => { rows.forEach((r) => ui.open.add(r.a.id)); ui.closedGroups.clear(); rerender(); } } })));
    }
    // Group rows by click step: group 0 = on slide entry, group n = click n.
    const groups = new Map();
    rows.forEach((r, i) => { if (!groups.has(r.group)) groups.set(r.group, []); groups.get(r.group).push({ ...r, i }); });
    for (const [g, items] of groups) {
      const closed = ui.closedGroups.has(g);
      const selIn = items.some((r) => sel.some((e) => e.id === r.el.id));
      const head = h(`button.anim-step${closed ? '.closed' : ''}${selIn ? '.has-sel' : ''}`, { type: 'button', 'aria-expanded': String(!closed), title: closed ? 'Show this step' : 'Hide this step' },
        h('span.chev', { text: closed ? '▸' : '▾' }),
        h('span', { text: g === 0 ? 'On slide entry' : `Click ${g}` }),
        h('span.anim-step-n', { text: `${items.length}` }));
      head.addEventListener('click', () => { if (closed) ui.closedGroups.delete(g); else ui.closedGroups.add(g); rerender(); });
      const box = h('div.anim-group', {}, head);
      if (!closed) for (const r of items) box.append(animRow(s, r, rows.length, sel, rerender));
      list.append(box);
    }
    out.push(section(`Timeline · ${tl.steps} click step${tl.steps === 1 ? '' : 's'}`, list));
    return out;
  }

  // One animation: summary line (always) + controls (when expanded).
  function animRow(s, r, total, sel, rerender) {
    const a = r.a;
    const open = ui.open.has(a.id);
    const trig = a.trigger || 'click';
    const toggleOpen = () => { if (open) ui.open.delete(a.id); else ui.open.add(a.id); rerender(); };
    const row = h(`div.anim-row${sel.some((e) => e.id === r.el.id) ? '.sel' : ''}${open ? '.open' : ''}`);
    const summary = h('button.anim-sum', { type: 'button', 'aria-expanded': String(open), title: `${TRIGGER_LABEL[trig] || trig} · ${a.kind} · ${a.effect} · ${label(r.el)}` },
      h('span.chev', { text: open ? '▾' : '▸' }),
      h('span.anim-no', { text: String(r.i + 1) }),
      h('span.anim-trig', { text: TRIGGER_ICON[trig] || '•' }),
      h('span.anim-kind', { text: KIND_ICON[a.kind] || '•' }),
      h('span.anim-eff', { text: EFFECT_LABEL[a.effect] || a.effect || '' }),
      h('span.anim-el', { text: label(r.el) }));
    summary.addEventListener('click', toggleOpen);
    row.append(h('div.anim-top', {}, summary,
      h('button.btn.icon.ghost.tiny', { type: 'button', text: '⌖', title: 'Select the element', on: { click: () => store.setSelection([r.el.id]) } }),
      h('button.btn.icon.ghost.tiny', { type: 'button', text: '↑', title: 'Earlier', disabled: r.i === 0, on: { click: () => move(s, a.id, -1) } }),
      h('button.btn.icon.ghost.tiny', { type: 'button', text: '↓', title: 'Later', disabled: r.i === total - 1, on: { click: () => move(s, a.id, 1) } }),
      h('button.btn.icon.ghost.tiny', { type: 'button', text: '✕', title: 'Remove', on: { click: () => { ui.open.delete(a.id); remove(a.id); } } })));
    if (!open) return row;
    row.append(...[
      h('div.anim-fields', {},
        selectInput(a.kind, Object.keys(EFFECTS), (v) => { patch(a.id, 'kind', v); patch(a.id, 'effect', EFFECTS[v][0], true); }),
        selectInput(a.effect, effectOptions(a.kind), (v) => patch(a.id, 'effect', v, true)),
        selectInput(trig, [['click', 'On click'], ['with', 'With previous'], ['after', 'After previous']], (v) => patch(a.id, 'trigger', v, true)),
        h('label.mini', {}, 'ms', numInput(a.duration ?? 600, (v) => patch(a.id, 'duration', v ?? 600), { min: 50, step: 50 })),
        h('label.mini', {}, 'delay', numInput(a.delay ?? 0, (v) => patch(a.id, 'delay', v ?? 0), { min: 0, step: 50 }))),
      a.kind === 'motion'
        ? h('label.field.wide', {}, h('span', { text: 'Path offsets (dx,dy; dx,dy …) in stage px' }), textInput((a.path || []).map((p) => p.join(',')).join('; '), (v) => {
          const path = v.split(';').map((p) => p.split(',').map((n) => Number(n.trim()))).filter((p) => p.length === 2 && p.every(Number.isFinite));
          if (path.length) patch(a.id, 'path', path);
        }, { live: false }))
        : null].filter(Boolean));
    return row;
  }

  // Plays the slide in a modal: entry animations, then each click step every 1.4 s (or on click).
  function preview() {
    const s = store.currentSlide();
    if (!s) return;
    const m = modal('Preview', { wide: true });
    const host = h('div.preview-host');
    const info = h('span.muted');
    const next = h('button.btn.primary', { text: 'Next step ▶' });
    const replay = h('button.btn', { text: '↺ Replay' });
    m.body.append(host, h('div.row.modal-actions', {}, info, h('div.grow'), replay, next));
    const stage = createStage(host, { interactive: true });
    let timer = null;
    const update = () => { info.textContent = `Step ${stage.step} / ${stage.steps}`; };
    const auto = () => { clearInterval(timer); timer = setInterval(() => { if (stage.step >= stage.steps) { clearInterval(timer); return; } stage.setStep(stage.step + 1); update(); }, 1600); };
    const start = () => { stage.render(s, store.deck, { step: 0, animate: true }); update(); auto(); };
    next.onclick = () => { clearInterval(timer); stage.setStep(stage.step + 1); update(); };
    replay.onclick = start;
    const oldClose = m.close;
    m.close = () => { clearInterval(timer); stage.destroy(); oldClose(); };
    m.el.querySelector('.modal-head button').onclick = m.close;
    setTimeout(start, 50);
  }

  return { build, preview };
}
