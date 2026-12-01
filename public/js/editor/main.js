// Editor entry point (screens/editor.html). Wires sync ↔ store ↔ UI modules.
// The Studio tab, Share dialog and Import/Export are built by other modules and loaded lazily, guarded,
// so the editor keeps working if one of them fails to load.
import { connect } from '../core/sync.js';
import { mountThemeSwitcher } from '../core/theme.js';
import { toast, api, esc } from '../core/api.js';
import { loadCatalog } from '../render/catalog.js';
import { store } from './state.js';
import { history } from './history.js';
import { persist } from './persist.js';
import { mountCanvas } from './canvas.js';
import { mountSlideList } from './slidelist.js';
import { mountTempBin } from './tempbin.js';
import { mountInspector } from './inspector.js';
import { mountProgramMonitor } from './program.js';
import { openInsertMenu, openEmoji, insert } from './insert.js';
import { openGallery } from './gallery.js';
import { stopTextEdit } from './richtext.js';
import { h, modal, popMenu, debounce } from './ui.js';

const $ = (s) => document.querySelector(s);
document.body.dataset.mode = 'edit';

// ---- phones: the editor needs room; offer to continue anyway ---------------------------------------
if (innerWidth < 1024 && !sessionStorage.getItem('ss_small_ok')) {
  $('#small-notice').classList.remove('hidden');
  $('#small-continue').addEventListener('click', () => { sessionStorage.setItem('ss_small_ok', '1'); $('#small-notice').classList.add('hidden'); });
}

mountThemeSwitcher($('#theme-switcher'));

const name = (() => { try { return localStorage.getItem('ss_name') || 'Editor'; } catch { return 'Editor'; } })();
const sync = connect({ role: 'editor', name });
store.sync = sync;
// The studio calls this before studio:take / studio:temp, so the server has our latest edits first.
sync.beforeAir = () => persist.flushAndWait();

// ---- persistence + history ---------------------------------------------------------------------------
const statusEl = $('#save-status');
persist.attach(sync, store, (s) => { statusEl.textContent = { saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[s]; statusEl.dataset.s = s; });
history.onRestore((deck) => { stopTextEdit(); store.replaceDeck(deck, { source: 'undo' }); persist.replace(); });

// ---- UI modules --------------------------------------------------------------------------------------
const canvas = mountCanvas($('#canvas-host'));
mountSlideList($('#tab-slides'));
mountTempBin($('#tab-temp'));
mountInspector($('#inspector'));
mountProgramMonitor($('#pgm'), $('#onair-tally'));

loadCatalog().then((c) => { store.catalog = c; store.emit('catalog', c); });

// Left panel tabs (Slides | Temp bin)
const showTab = (k) => {
  document.querySelectorAll('#left .tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
  $('#tab-slides').classList.toggle('hidden', k !== 'slides');
  $('#tab-temp').classList.toggle('hidden', k !== 'temp');
};
document.querySelectorAll('#left .tabs .tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
store.on('show-tab', showTab);
store.on('select', () => { if (store.temp) showTab('temp'); $('#canvas-kind').textContent = store.temp ? 'TEMP SLIDE' : ''; $('#canvas-kind').classList.toggle('hidden', !store.temp); });

// ---- sync events -------------------------------------------------------------------------------------
sync.on('connection', (ok) => { $('#conn').className = `dot ${ok ? 'ok' : 'bad'}`; $('#conn').title = ok ? 'Connected' : 'Reconnecting…'; });
sync.on('denied', (ack) => {
  if (ack?.needKey) askKey();
  else { $('#boot').innerHTML = `<div class="glass boot-card"><h2>Can't open this deck</h2><p class="muted">${esc(ack?.error || 'Unknown error')}</p><a class="btn" href="/">Back to StageSync</a></div>`; }
});
sync.on('deck', (p) => {
  if (!store.deck) {
    $('#boot')?.remove();
    store.init(structuredClone(p.deck));
    persist.adopt(store.deck);
    $('#deck-title').value = p.deck.title;
    document.title = `${p.deck.title} · StageSync Editor`;
    rememberDeck(p.deck.title);
    return;
  }
  // Remote single-slide edit: patch our copy (never the slide we are editing with unsaved changes).
  // Our own echoes are skipped: the local copy is already at least as new.
  if (p.patch) {
    if (p.by?.id === sync.socket.id) return;
    const applied = persist.applyPatch(p);
    const current = p.slideId === store.slideId && !!p.temp === store.temp;
    if (applied === 'added') store.emit('deck', { source: 'remote' });
    else if (applied) {
      if (current) { const s = store.currentSlide(); store.selection = store.selection.filter((id) => s?.elements.some((e) => e.id === id)); syncNotes(); }
      store.emit('slide', { id: p.slideId, temp: !!p.temp, render: true, remote: true });
    }
    if (current) flashRemote(p.by || {});
    return;
  }
  // Full deck: a remote structural change, or the join after a reconnect. Merge so unsaved local
  // slides survive, then re-send whatever the server hasn't acknowledged.
  store.replaceDeck(persist.merge(structuredClone(p.deck)), { source: 'remote' });
  if (p.initial) { persist.resync(); return; }
  if (document.activeElement !== $('#deck-title')) $('#deck-title').value = store.deck.title;
  if (p.by && p.by.id !== sync.socket.id && p.slideId && p.slideId === store.slideId) flashRemote(p.by);
});
sync.on('state', (s) => store.setLive(s));
sync.on('presence', (list) => {
  const crew = list.filter((x) => x.id !== sync.socket.id);
  $('#presence').textContent = list.length ? `👥 ${list.length}` : '';
  $('#presence').title = list.map((x) => `${x.name || x.role} (${x.role}${x.rtt != null ? `, ${x.rtt} ms` : ''})`).join('\n');
  void crew;
});

const flashRemote = debounce((by) => toast(`${by.name || 'A crew member'} is editing this slide`), 1500);

function askKey() {
  const m = modal('Edit key required');
  const input = h('input', { type: 'password', placeholder: 'Edit key', autocomplete: 'off' });
  input.style.width = '100%';
  const go = () => { if (!input.value.trim()) return; sync.setCreds({ key: input.value.trim() }); m.close(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  m.body.append(h('p.muted', { text: 'This deck is protected. Paste the edit key from the creator’s share link (…/editor?k=KEY).' }), input,
    h('div.row.modal-actions', {}, h('a.btn', { href: '/', text: 'Back' }), h('div.grow'), h('button.btn.primary', { text: 'Unlock', on: { click: go } })));
  setTimeout(() => input.focus(), 30);
}

// Recent decks (landing page list).
function rememberDeck(title) {
  try {
    const list = JSON.parse(localStorage.getItem('ss_recent') || '[]').filter((d) => d.token !== sync.token);
    // No secrets here (no ?k= link, no PIN): the httpOnly cookie carries access.
    list.unshift({ token: sync.token, title, at: Date.now(), editUrl: `/${sync.token}/editor` });
    localStorage.setItem('ss_recent', JSON.stringify(list.slice(0, 20)));
  } catch { /* ignore */ }
}

// ---- top bar -----------------------------------------------------------------------------------------
$('#deck-title').addEventListener('change', (e) => { const t = e.target.value.trim() || 'Untitled presentation'; store.editSettings({}, t); document.title = `${t} · StageSync Editor`; rememberDeck(t); });
$('#btn-undo').addEventListener('click', () => history.undo(store.deck));
$('#btn-redo').addEventListener('click', () => history.redo(store.deck));
$('#btn-insert').addEventListener('click', (e) => openInsertMenu(e.currentTarget));
$('#btn-text').addEventListener('click', insert.text);
$('#btn-heading').addEventListener('click', insert.heading);
$('#btn-image').addEventListener('click', insert.image);
$('#btn-emoji').addEventListener('click', (e) => openEmoji(e.currentTarget));
$('#btn-gallery').addEventListener('click', () => openGallery('backgrounds'));
$('#btn-preview').addEventListener('click', () => { store.emit('show-inspector', 'animate'); import('./animpanel.js').then((m) => m.mountAnimPanel().preview()); });

const guarded = async (path, fn) => {
  try { const mod = await import(path); await fn(mod); } catch (e) { console.error(e); toast(`Not available yet: ${path.split('/').pop()}`, 'error'); }
};

$('#btn-file').addEventListener('click', (e) => popMenu(e.currentTarget, [
  { label: 'Import into this deck…', icon: '⤓', action: () => guarded('/public/js/io/io.js', (m) => m.openImport(sync, { mode: 'append' })) },
  { label: 'Export…', icon: '⤒', action: () => guarded('/public/js/io/io.js', (m) => m.openExport(sync, { slideId: store.temp ? undefined : store.slideId })) },
  '-',
  { label: 'Template gallery…', icon: '▦', action: () => openGallery('layouts') },
  { label: 'Save as template…', icon: '★', action: () => import('./usertemplates.js').then((m) => m.openSaveTemplate()) },
  { label: 'Open live output', icon: '📺', action: () => window.open(`/${sync.token}/live`, '_blank') },
  { label: 'Open presenter console', icon: '🎤', action: () => window.open(`/${sync.token}/presenter`, '_blank') },
  { label: 'Open preview monitor', icon: '👁', action: () => window.open(`/${sync.token}/view`, '_blank') },
  '-',
  { label: 'Your display name…', icon: '🙂', action: async () => { const { promptModal } = await import('./ui.js'); const v = await promptModal('Display name', { value: name }); if (v) { localStorage.setItem('ss_name', v.slice(0, 40)); toast('Name saved — reload to apply'); } } },
  { label: 'New presentation…', icon: '＋', action: () => openGallery('presentations', { title: 'New presentation' }) },
  { label: 'Help', icon: '?', action: () => window.open('/help', '_blank', 'noopener') },
]));

// Share: the editor's own dialog (QR codes, copy, Web Share, share intents; editor/share.js). Falls back
// to the studio's share modal, then to a minimal built-in one.
$('#share-btn').addEventListener('click', async () => {
  try { const m = await import('./share.js'); await m.openEditorShare(sync); return; } catch (e) { console.warn('editor share.js unavailable', e); }
  try { const m = await import('/public/js/studio/share.js'); await m.openShare(sync); } catch (e) { console.warn('share.js unavailable, using built-in share', e); builtinShare(); }
});

// Fallback share dialog (REST /share endpoint) in case the studio share module is unavailable.
async function builtinShare() {
  const m = modal('Share');
  try {
    const r = await api(`/api/decks/${sync.token}/share`);
    for (const [k, url] of Object.entries(r.urls)) m.body.append(h('div.share-row', {}, h('img', { src: r.qr[k], alt: '', width: 72, height: 72 }), h('div.grow', {}, h('b', { text: k }), h('input', { value: url, readOnly: true, style: { width: '100%' } }))));
    m.body.append(h('p.muted', { text: `Presenter PIN: ${r.pin}` }));
  } catch (e) { m.body.append(h('p', { text: e.message })); }
}

// ---- Edit | Studio tabs -------------------------------------------------------------------------------
let studio = null;
async function setMode(mode) {
  stopTextEdit();
  document.body.dataset.mode = mode;
  document.querySelectorAll('.mode-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('#workspace').classList.toggle('hidden', mode !== 'edit');
  const root = $('#studio-root');
  root.classList.toggle('hidden', mode !== 'studio');
  if (mode === 'studio' && !studio) {
    try {
      const m = await import('/public/js/studio/studio.js');
      studio = m.mountStudio(root, sync) || {};
    } catch (e) {
      console.error(e);
      root.innerHTML = '<div class="empty muted" style="padding:40px">The studio module could not be loaded.</div>';
      studio = {};
    }
  } else if (mode === 'studio') studio.refresh?.();
  try { sessionStorage.setItem('ss_editor_mode', mode); } catch { /* ignore */ }
}
document.querySelectorAll('.mode-tabs button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

// The studio (mounted in #studio-root) asks to edit a slide: switch to edit mode and select it.
//   window.dispatchEvent(new CustomEvent('ss:edit-slide', { detail: { slideId, temp: true } }))
window.addEventListener('ss:edit-slide', async (e) => {
  const { slideId, temp = false } = e.detail || {};
  if (!slideId || !store.deck) return;
  if (!store.findSlide(slideId, !!temp)) { toast(temp ? 'That temp slide no longer exists' : 'That slide no longer exists', 'error'); return; }
  if (document.body.dataset.mode !== 'edit') await setMode('edit');
  showTab(temp ? 'temp' : 'slides');
  store.selectSlide(slideId, !!temp);
});
if (sessionStorage.getItem('ss_editor_mode') === 'studio' || location.hash === '#studio') setMode('studio');

// Notes (bottom panel) for the current slide.
const notes = $('#notes-input');
const syncNotes = () => { const s = store.currentSlide(); if (document.activeElement !== notes) notes.value = s?.notes || ''; };
store.on('select', syncNotes);
store.on('deck', syncNotes);
notes.addEventListener('input', () => store.editSlide((s) => { s.notes = notes.value; }, { coalesce: 'notes', render: false }));

// On-air banner over the canvas.
store.on('live', () => $('#canvas-onair').classList.toggle('hidden', !store.isOnAir()));
store.on('select', () => $('#canvas-onair').classList.toggle('hidden', !store.isOnAir()));

void canvas;
