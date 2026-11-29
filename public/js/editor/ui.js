// Small DOM helpers for the editor UI: element factory, modals, popover menus and form fields.
import { esc } from '../core/api.js';

export { esc };

// h('div.cls#id', {attrs, on:{click}}, ...children)
export function h(sel, attrs = {}, ...kids) {
  const [tag, ...rest] = sel.split(/(?=[.#])/);
  const el = document.createElement(tag || 'div');
  for (const r of rest) { if (r[0] === '.') el.classList.add(r.slice(1)); else el.id = r.slice(1); }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'value') { el.value = v; if (tag === 'input') el.setAttribute('value', v); }
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

// Modal dialog. Returns { el, body, close }. onClose runs once.
export function modal(title, { wide = false, onClose } = {}) {
  const body = h('div.modal-body');
  const closeBtn = h('button.btn.icon.ghost', { title: 'Close', text: '✕' });
  const box = h(`div.modal.glass${wide ? '.modal-wide' : ''}`, { role: 'dialog', 'aria-modal': 'true' }, h('div.modal-head', {}, h('h2', { text: title }), closeBtn), body);
  const back = h('div.modal-backdrop', {}, box);
  let closed = false;
  const close = () => { if (closed) return; closed = true; back.remove(); document.removeEventListener('keydown', onKey, true); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  closeBtn.onclick = close;
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  return { el: box, body, close };
}

export function promptModal(title, { label = '', value = '', placeholder = '', multiline = false, ok = 'OK', type = 'text' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(title, { onClose: () => { if (!done) resolve(null); } });
    const input = multiline ? h('textarea', { rows: 8, placeholder, value }) : h('input', { type, placeholder, value });
    input.style.width = '100%';
    const submit = () => { done = true; m.close(); resolve(input.value); };
    if (!multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    m.body.append(label ? h('label.field', {}, label, input) : input, h('div.row.modal-actions', {}, h('div.grow'), h('button.btn', { text: 'Cancel', on: { click: () => m.close() } }), h('button.btn.primary', { text: ok, on: { click: submit } })));
    setTimeout(() => input.focus(), 30);
  });
}

export function confirmModal(title, text, { ok = 'Delete', danger = true } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal(title, { onClose: () => { if (!done) resolve(false); } });
    m.body.append(h('p', { text }), h('div.row.modal-actions', {}, h('div.grow'), h('button.btn', { text: 'Cancel', on: { click: () => m.close() } }), h(`button.btn${danger ? '.danger' : '.primary'}`, { text: ok, on: { click: () => { done = true; m.close(); resolve(true); } } })));
  });
}

// Popover menu anchored to an element. items: [{label, icon, kbd, action, disabled} | '-' | {header}]
let openMenu = null;
export function popMenu(anchor, items, { align = 'left' } = {}) {
  closeMenu();
  const menu = h('div.pop-menu.glass', { role: 'menu' });
  for (const it of items) {
    if (it === '-') { menu.append(h('div.pop-sep')); continue; }
    if (it.header) { menu.append(h('div.pop-header', { text: it.header })); continue; }
    if (it.node) { menu.append(it.node); continue; }
    const b = h('button.pop-item', { disabled: !!it.disabled, role: 'menuitem' }, h('span.pop-icon', { text: it.icon || '' }), h('span.grow', { text: it.label }), it.kbd ? h('kbd', { text: it.kbd }) : null);
    b.addEventListener('click', () => { closeMenu(); it.action?.(); });
    menu.append(b);
  }
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  let left = align === 'right' ? r.right - mw : r.left;
  let top = r.bottom + 4;
  if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  left = Math.max(8, Math.min(left, innerWidth - mw - 8));
  Object.assign(menu.style, { left: `${left}px`, top: `${top}px` });
  openMenu = menu;
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  return menu;
}
function outside(e) { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }
export function closeMenu() { openMenu?.remove(); openMenu = null; document.removeEventListener('mousedown', outside, true); }

// Context menu at pointer coordinates.
export function contextMenu(e, items) {
  e.preventDefault();
  const anchor = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) };
  return popMenu(anchor, items);
}

// ---- form fields (inspector) ---------------------------------------------------------------------
export function field(label, input, { wide = false, hint } = {}) {
  return h(`label.field${wide ? '.wide' : ''}`, { title: hint || '' }, h('span', { text: label }), input);
}

export function numInput(value, onChange, { step = 1, min, max, placeholder } = {}) {
  const i = h('input', { type: 'number', step, min, max, placeholder, value: value ?? '' });
  i.addEventListener('input', () => { if (i.value !== '' && Number.isFinite(Number(i.value))) onChange(Number(i.value)); });
  i.addEventListener('change', () => { if (i.value === '') onChange(null); });
  return i;
}

export function textInput(value, onChange, { placeholder = '', live = true } = {}) {
  const i = h('input', { type: 'text', placeholder, value: value ?? '' });
  i.addEventListener(live ? 'input' : 'change', () => onChange(i.value));
  return i;
}

export function selectInput(value, options, onChange) {
  const s = h('select');
  for (const o of options) {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    const opt = h('option', { value: v ?? '', text: l });
    if (String(v ?? '') === String(value ?? '')) opt.selected = true;
    s.append(opt);
  }
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

// Colour picker that also accepts CSS values / variables (the text box), with a clear button.
export function colorInput(value, onChange, { allowClear = true } = {}) {
  const isHex = /^#[0-9a-f]{6}$/i.test(value || '');
  const c = h('input', { type: 'color', value: isHex ? value : '#ffffff' });
  const t = h('input.color-text', { type: 'text', value: value ?? '', placeholder: 'inherit' });
  c.addEventListener('input', () => { t.value = c.value; onChange(c.value); });
  t.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(t.value)) c.value = t.value; onChange(t.value || null); });
  const wrap = h('div.color-input', {}, c, t);
  if (allowClear) wrap.append(h('button.btn.icon.ghost.tiny', { title: 'Clear', text: '×', on: { click: (e) => { e.preventDefault(); t.value = ''; onChange(null); } } }));
  wrap.append(h('div.swatches', {}, ...['var(--deck-text)', 'var(--deck-muted)', 'var(--deck-accent)', 'var(--deck-accent-2)', '#ffffff', '#000000'].map((v) => h('button.swatch', { title: v, style: { background: v }, on: { click: (e) => { e.preventDefault(); t.value = v; onChange(v); } } }))));
  return wrap;
}

export function toggle(label, value, onChange) {
  const i = h('input', { type: 'checkbox', checked: !!value });
  i.addEventListener('change', () => onChange(i.checked));
  return h('label.toggle', {}, i, h('span', { text: label }));
}

export function rangeInput(value, onChange, { min = 0, max = 1, step = 0.01 } = {}) {
  const out = h('span.range-val', { text: value ?? '' });
  const r = h('input', { type: 'range', min, max, step, value: value ?? min });
  r.addEventListener('input', () => { out.textContent = r.value; onChange(Number(r.value)); });
  return h('div.range-input', {}, r, out);
}

export function section(title, ...kids) {
  return h('section.insp-section', {}, h('div.panel-title', { text: title }), h('div.insp-grid', {}, ...kids));
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
