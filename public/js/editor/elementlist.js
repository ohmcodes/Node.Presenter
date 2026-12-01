// Element list ("Layers") of the current slide, shown in Inspector → Design. Topmost element first.
// Click selects (Shift = range, Ctrl/Cmd = toggle); each row can show/hide (`element.hidden`: skipped by
// every non-edit render, faded on the editor canvas), lock/unlock, duplicate, delete, move forward /
// backward, and rename (`element.name`, double-click the name). Drag rows to change the stacking order.
import { store } from './state.js';
import { ops } from './ops.js';
import { toast } from '../core/api.js';
import { h } from './ui.js';

export const TYPE_ICON = { text: 'T', shape: '◆', image: '🖼', video: '🎬', audio: '🔊', embed: '🌐', code: '{}', chart: '📊', table: '▦', icon: '★', svg: '✿' };
const TYPE_NAME = { text: 'Text', shape: 'Shape', image: 'Image', video: 'Video', audio: 'Audio', embed: 'Embed', code: 'Code', chart: 'Chart', table: 'Table', icon: 'Icon', svg: 'Graphic' };

// Display name: the custom name, else a text excerpt, else something type-specific, else the type.
export function elementLabel(el, max = 32) {
  if (!el) return '';
  if (el.name) return el.name.slice(0, max);
  const text = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  let t = '';
  if (el.type === 'text' || el.type === 'shape') t = text(el.content);
  else if (el.type === 'image') t = el.props?.alt || String(el.props?.src || '').split('/').pop().split('?')[0];
  else if (el.type === 'icon') t = el.props?.name;
  else if (el.type === 'svg') t = String(el.props?.graphic || '').replace(/^[a-z]+-/, '');
  else if (el.type === 'chart') t = `${el.props?.kind || 'bar'} chart`;
  else if (el.type === 'code') t = el.props?.language ? `${el.props.language} code` : '';
  else if (el.type === 'video' || el.type === 'audio' || el.type === 'embed') t = String(el.props?.src || '').replace(/^https?:\/\//, '').split('?')[0];
  if (el.type === 'shape' && !t) t = `${el.props?.shape || 'rect'}`;
  t = (t || TYPE_NAME[el.type] || el.type || 'Element').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const OPEN_KEY = 'ss_layers_open';
const isOpen = () => { try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; } };
const setOpen = (v) => { try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* ignore */ } };

let anchorId = null; // last clicked row, for Shift range selection

// Elements topmost-first (render order reversed: z, then array order).
function layered(slide) {
  return (slide?.elements || []).map((e, i) => [e, i]).sort((a, b) => (Number(b[0].z) || 0) - (Number(a[0].z) || 0) || b[1] - a[1]).map(([e]) => e);
}

// Write z so that `order` (topmost first) is the stacking order.
function applyOrder(order) {
  const ids = order.map((e) => e.id);
  store.editSlide((s) => {
    const byId = new Map(s.elements.map((e) => [e.id, e]));
    ids.forEach((id, i) => { const e = byId.get(id); if (e) e.z = ids.length - i; });
  });
}

function editEl(id, fn, opts = {}) {
  store.editSlide((s) => { const e = s.elements.find((x) => x.id === id); if (e) fn(e); }, opts);
}

// Build the panel (a fresh DOM node; the inspector rebuilds it with the rest of the Design tab).
export function elementListPanel() {
  const s = store.currentSlide();
  const els = layered(s);
  const open = isOpen();
  const body = h('div.layers-body');
  const toggleBtn = h('button.layers-toggle', { type: 'button', 'aria-expanded': String(open), title: open ? 'Collapse' : 'Expand' },
    h('span.chev', { text: open ? '▾' : '▸' }), h('span', { text: 'Elements' }), h('span.layers-count.muted', { text: String(els.length) }));
  const head = h('div.layers-head', {}, toggleBtn, h('div.grow'),
    els.length ? h('button.btn.icon.ghost.tiny', { title: 'Select all (Ctrl+A)', text: '⬚', on: { click: () => ops.selectAll() } }) : null,
    els.some((e) => e.hidden) ? h('button.btn.icon.ghost.tiny', { title: 'Show all hidden elements', text: '👁', on: { click: () => store.editSlide((sl) => sl.elements.forEach((e) => { delete e.hidden; })) } }) : null);
  const wrap = h(`section.insp-section.layers${open ? '' : '.collapsed'}`, {}, head, body);
  toggleBtn.addEventListener('click', () => {
    const now = !wrap.classList.contains('collapsed');
    wrap.classList.toggle('collapsed', now);
    setOpen(!now);
    toggleBtn.setAttribute('aria-expanded', String(!now));
    toggleBtn.querySelector('.chev').textContent = now ? '▸' : '▾';
  });
  if (!s) return wrap;
  if (!els.length) { body.append(h('div.layers-empty.muted', { text: 'No elements on this slide yet.' })); return wrap; }

  const list = h('ol.layers-list', { role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Elements, topmost first' });
  let dragId = null;
  els.forEach((el, idx) => {
    const selected = store.selection.includes(el.id);
    const name = h('span.layer-name', { text: elementLabel(el), title: `${elementLabel(el, 200)}${el.name ? '' : ' (double-click to rename)'}` });
    const act = (text, title, fn, { on = false, cls = '' } = {}) => h(`button.layer-act${cls}${on ? '.on' : ''}`, { type: 'button', title, text, on: { click: (e) => { e.stopPropagation(); fn(); } } });
    const row = h(`li.layer${selected ? '.sel' : ''}${el.hidden ? '.is-hidden' : ''}${el.locked ? '.is-locked' : ''}`, { draggable: 'true', role: 'option', 'aria-selected': String(selected), 'data-id': el.id },
      h('span.layer-icon', { text: TYPE_ICON[el.type] || '•', title: TYPE_NAME[el.type] || el.type }),
      name,
      el.group ? h('span.layer-tag.muted', { text: '⛓', title: 'Grouped' }) : null,
      (el.animations || []).length ? h('span.layer-tag.muted', { text: '✦', title: `${el.animations.length} animation${el.animations.length === 1 ? '' : 's'}` }) : null,
      h('span.layer-acts', {},
        act(el.hidden ? '◌' : '👁', el.hidden ? 'Hidden on every screen: click to show' : 'Hide (not shown on live, presenter or exports)', () => editEl(el.id, (e) => { if (e.hidden) delete e.hidden; else e.hidden = true; }, { elIds: [el.id] }), { on: !!el.hidden, cls: '.eye' }),
        act(el.locked ? '🔒' : '🔓', el.locked ? 'Unlock' : 'Lock (cannot be moved or deleted)', () => { editEl(el.id, (e) => { e.locked = !e.locked; }, { render: false }); store.emit('selection'); }, { on: !!el.locked }),
        act('↑', 'Bring forward', () => { store.setSelection([el.id]); ops.zOrder('forward'); }, { cls: idx === 0 ? '.dis' : '' }),
        act('↓', 'Send backward', () => { store.setSelection([el.id]); ops.zOrder('backward'); }, { cls: idx === els.length - 1 ? '.dis' : '' }),
        act('⧉', 'Duplicate', () => { store.setSelection([el.id]); ops.duplicate(); }),
        act('🗑', 'Delete', () => { if (el.locked) { toast('Unlock the element first'); return; } ops.remove([el.id]); }, { cls: '.danger' })));

    row.addEventListener('click', (e) => {
      if (e.target.closest('input')) return;
      if (e.shiftKey && anchorId) {
        const a = els.findIndex((x) => x.id === anchorId);
        if (a >= 0) {
          const [from, to] = a < idx ? [a, idx] : [idx, a];
          const range = els.slice(from, to + 1).map((x) => x.id);
          store.setSelection(e.ctrlKey || e.metaKey ? [...new Set([...store.selection, ...range])] : range);
          return;
        }
      }
      anchorId = el.id;
      if (e.ctrlKey || e.metaKey) store.setSelection(selected ? store.selection.filter((x) => x !== el.id) : [...store.selection, el.id]);
      else store.setSelection([el.id]);
    });
    // Rename: double-click the name. Enter / blur saves, Escape cancels, empty clears the custom name.
    name.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const input = h('input.layer-rename', { type: 'text', value: el.name || '', placeholder: elementLabel({ ...el, name: '' }), maxlength: 80, 'aria-label': 'Element name' });
      let done = false;
      const finish = (save) => {
        if (done) return; done = true;
        const v = input.value.trim().slice(0, 80);
        if (save && v !== (el.name || '')) editEl(el.id, (x) => { if (v) x.name = v; else delete x.name; }, { render: false });
        else store.emit('selection'); // redraw the row
      };
      input.addEventListener('keydown', (k) => { if (k.key === 'Enter') { k.preventDefault(); finish(true); } if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); finish(false); } k.stopPropagation(); });
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('click', (c) => c.stopPropagation());
      name.replaceWith(input);
      input.focus(); input.select();
    });
    // Drag to reorder (drop above / below a row).
    row.addEventListener('dragstart', (e) => { dragId = el.id; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', el.id); } catch { /* ignore */ } });
    row.addEventListener('dragend', () => { dragId = null; row.classList.remove('dragging'); list.querySelectorAll('.drop-above,.drop-below').forEach((n) => n.classList.remove('drop-above', 'drop-below')); });
    row.addEventListener('dragover', (e) => {
      if (!dragId || dragId === el.id) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const below = e.clientY > r.top + r.height / 2;
      row.classList.toggle('drop-below', below);
      row.classList.toggle('drop-above', !below);
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      const below = row.classList.contains('drop-below');
      row.classList.remove('drop-above', 'drop-below');
      if (!dragId || dragId === el.id) return;
      const moving = els.find((x) => x.id === dragId);
      const order = els.filter((x) => x.id !== dragId);
      const at = order.findIndex((x) => x.id === el.id) + (below ? 1 : 0);
      order.splice(at, 0, moving);
      applyOrder(order);
    });
    list.append(row);
  });
  body.append(list, h('p.layers-hint.muted', { text: 'Click to select · Shift/Ctrl for several · drag to restack · double-click a name to rename' }));
  return wrap;
}
