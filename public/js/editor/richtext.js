// Inline text editing on the canvas: makes the rendered text body contenteditable and shows a small
// floating rich-text toolbar. Content is sanitized on every save (the renderer sanitizes again).
import { store } from './state.js';
import { sanitizeHtml } from '../render/sanitize.js';
import { h, debounce, promptModal } from './ui.js';
import { saveScriptureFromPaste } from '../core/scriptureForm.js';

let session = null; // { id, body, toolbar, stage, save }

const cmd = (name, value = null) => { document.execCommand('styleWithCSS', false, true); document.execCommand(name, false, value); session?.save(); };

function buildToolbar() {
  const btn = (label, title, fn, cls = '') => h(`button.rt-btn${cls}`, { title, html: label, on: { mousedown: (e) => { e.preventDefault(); fn(); } } });
  const color = h('input', { type: 'color', title: 'Text colour', value: '#ffffff' });
  color.addEventListener('mousedown', () => { session?.saveRange(); });
  color.addEventListener('input', () => { session?.restoreRange(); cmd('foreColor', color.value); });
  const mark = h('input', { type: 'color', title: 'Highlight', value: '#ffe600' });
  mark.addEventListener('mousedown', () => { session?.saveRange(); });
  mark.addEventListener('input', () => { session?.restoreRange(); cmd('hiliteColor', mark.value); });
  return h('div.rt-toolbar.glass', { on: { mousedown: (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); } } },
    btn('<b>B</b>', 'Bold (Ctrl+B)', () => cmd('bold')),
    btn('<i>I</i>', 'Italic (Ctrl+I)', () => cmd('italic')),
    btn('<u>U</u>', 'Underline (Ctrl+U)', () => cmd('underline')),
    btn('<s>S</s>', 'Strikethrough', () => cmd('strikeThrough')),
    h('span.rt-sep'),
    btn('A<sup>+</sup>', 'Bigger', () => resizeSel(1.15)),
    btn('A<sup>−</sup>', 'Smaller', () => resizeSel(1 / 1.15)),
    h('label.rt-color', { title: 'Text colour' }, h('span', { text: 'A' }), color),
    h('label.rt-color', { title: 'Highlight' }, h('span', { text: '▮' }), mark),
    h('span.rt-sep'),
    btn('•', 'Bulleted list', () => cmd('insertUnorderedList')),
    btn('1.', 'Numbered list', () => cmd('insertOrderedList')),
    btn('🔗', 'Link', async () => {
      session?.saveRange();
      const url = await promptModal('Insert link', { label: 'URL (https://…)', placeholder: 'https://' });
      if (!url) return;
      session?.body.focus();
      session?.restoreRange();
      cmd('createLink', url);
    }),
    btn('⌫', 'Clear formatting', () => cmd('removeFormat')),
    h('span.rt-sep'),
    btn('✓', 'Done (Esc)', () => stopTextEdit(), '.rt-done'));
}

// Scale font-size of the selection by wrapping it in a span (execCommand fontSize only knows 1–7).
function resizeSel(f) {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !session) return;
  const range = sel.getRangeAt(0);
  const base = parseFloat(getComputedStyle(range.startContainer.parentElement || session.body).fontSize) || 48;
  const span = document.createElement('span');
  span.style.fontSize = `${Math.round(base * f)}px`;
  span.appendChild(range.extractContents());
  range.insertNode(span);
  sel.removeAllRanges();
  const r = document.createRange(); r.selectNodeContents(span); sel.addRange(r);
  session.save();
}

export function isEditingText() { return !!session; }

// stage: renderer Stage; id: element id. Returns false if the element can't be edited inline.
export function startTextEdit(stage, id, { selectAll = true } = {}) {
  stopTextEdit();
  const el = store.element(id);
  if (!el || !['text', 'shape'].includes(el.type) || el.locked) return false;
  if (el.style?.effect === 'curved' || el.props?.live) {
    promptModal('Edit text', { value: el.content.replace(/<[^>]+>/g, ''), multiline: true, ok: 'Save' }).then((v) => {
      if (v != null) store.editSlide((s) => { const e = s.elements.find((x) => x.id === id); if (e) e.content = sanitizeHtml(v.replace(/\n/g, '<br>')); }, { elIds: [id] });
    });
    return true;
  }
  let node = stage.element(id);
  if (!node) return false;
  // Shapes without a label get an empty one to type into.
  if (el.type === 'shape' && !node.querySelector('.ss-text-body')) { store.editSlide((s) => { s.elements.find((x) => x.id === id).content = ' '; }, { elIds: [id] }); node = stage.element(id); }
  const body = node.querySelector('.ss-text-body');
  if (!body) return false;
  // Effects that render text differently from its source get disabled while typing.
  body.classList.remove('ss-fx-typing');
  const hl = body.querySelector(':scope > .ss-fx-hl');
  if (hl) hl.replaceWith(...hl.childNodes);
  body.contentEditable = 'true';
  body.spellcheck = true;
  node.classList.add('ss-text-editing');
  node.querySelector('.ss-shape-label')?.style.setProperty('pointer-events', 'auto');
  store.editingText = id;

  const toolbar = buildToolbar();
  document.body.appendChild(toolbar);
  let savedRange = null;
  session = {
    id, body, toolbar, stage, node,
    save: debounce(() => commit(false), 350),
    saveRange() { const s = getSelection(); if (s.rangeCount && body.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange(); },
    restoreRange() { if (!savedRange) return; const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); },
  };
  const place = () => {
    if (!session) return;
    const r = node.getBoundingClientRect();
    const tw = toolbar.offsetWidth || 420;
    toolbar.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - tw / 2, innerWidth - tw - 8))}px`;
    toolbar.style.top = `${Math.max(8, r.top - 52)}px`;
  };
  session.place = place;
  place();
  body.addEventListener('input', session.save);
  body.addEventListener('keydown', onKey);
  body.addEventListener('paste', onPaste);
  body.addEventListener('blur', onBlur);
  body.focus();
  if (selectAll) { const r = document.createRange(); r.selectNodeContents(body); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  store.emit('textedit', true);
  return true;
}

function onKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopTextEdit(); }
  e.stopPropagation(); // keep canvas shortcuts (Delete, arrows) away while typing
}

// Paste plain text only: rich paste from Word/web brings huge inline styles.
function onPaste(e) {
  e.preventDefault();
  const t = e.clipboardData?.getData('text/plain') || '';
  document.execCommand('insertText', false, t);
  // A pasted scripture that names its version (… John 3:16 NIV) goes into the scripture bank too.
  if (store.sync?.token) saveScriptureFromPaste(store.sync.token, t);
}

function onBlur(e) {
  if (session?.toolbar.contains(e.relatedTarget)) return;
  setTimeout(() => { if (session && !session.toolbar.contains(document.activeElement) && document.activeElement !== session.body && !document.querySelector('body > .modal-backdrop')) stopTextEdit(); }, 120);
}

function commit(final) {
  if (!session) return;
  const { id, body } = session;
  const html = sanitizeHtml(body.innerHTML);
  const el = store.element(id);
  if (!el || el.content === html) return;
  store.editSlide((s) => { const e = s.elements.find((x) => x.id === id); if (e) e.content = html; }, { coalesce: `text:${id}`, render: final, elIds: [id] });
}

export function stopTextEdit() {
  if (!session) return;
  const s = session;
  commit(false);
  session = null;
  store.editingText = null;
  s.body.removeEventListener('input', s.save);
  s.body.removeEventListener('keydown', onKey);
  s.body.removeEventListener('paste', onPaste);
  s.body.removeEventListener('blur', onBlur);
  s.body.contentEditable = 'false';
  s.toolbar.remove();
  // Re-render the element so effects (glitch/highlight/typewriter) come back.
  const el = store.element(s.id);
  if (el) s.stage.patchElement(el);
  store.emit('textedit', false);
}

export function repositionToolbar() { session?.place?.(); }
