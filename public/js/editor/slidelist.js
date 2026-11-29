// Left panel: the running order. Thumbnails, sections, drag-to-reorder, duplicate / hide / delete, and
// "add slide" from a layout template. Thumbs re-render lazily (debounced) when a slide changes.
import { renderThumb } from '../render/renderer.js';
import { store, withNewIds, blankSlide, clone } from './state.js';
import { h, popMenu, closeMenu, contextMenu, promptModal, confirmModal, debounce } from './ui.js';
import { openGallery } from './gallery.js';

export function mountSlideList(root) {
  const list = h('div.slide-list.scroll');
  const addBtn = h('button.btn.primary.wide-btn', { text: '＋ New slide', title: 'Add a slide from a layout' });
  root.append(h('div.panel-actions', {}, addBtn, h('button.btn.icon', { title: 'Add section', text: '§', on: { click: addSection } })), list);
  addBtn.addEventListener('click', () => layoutMenu(addBtn));

  const thumbs = new Map(); // slideId → item element
  let dragId = null;

  function build() {
    list.innerHTML = '';
    thumbs.clear();
    if (!store.deck) return;
    let section;
    store.deck.slides.forEach((s, i) => {
      if ((s.section || null) !== section && s.section) list.append(sectionRow(s.section, i));
      section = s.section || null;
      list.append(item(s, i));
    });
    markActive();
    markLive();
  }

  function sectionRow(name, index) {
    const row = h('div.section-row', { title: 'Double-click to rename' }, h('span', { text: name }));
    row.addEventListener('dblclick', async () => {
      const v = await promptModal('Rename section', { value: name });
      if (v == null) return;
      store.editDeck((d) => { d.slides.forEach((s) => { if (s.section === name) s.section = v.trim() || null; }); });
    });
    row.dataset.index = index;
    return row;
  }

  function item(s, i) {
    const el = h(`div.slide-item${s.hidden ? '.is-hidden' : ''}`, { draggable: true, 'data-id': s.id, tabIndex: 0 });
    const thumbBox = h('div.thumb-box');
    thumbBox.append(renderThumb(s, store.deck));
    el.append(
      h('div.slide-num', { text: String(i + 1) }),
      thumbBox,
      h('div.slide-meta', {}, h('span.slide-title', { text: s.title || firstText(s) || `Slide ${i + 1}` }), s.hidden ? h('span.badge', { text: 'hidden' }) : null, s.duration ? h('span.badge', { text: `${Math.round(s.duration / 1000)}s` }) : null),
      h('div.slide-tools', {},
        h('button.btn.icon.ghost.tiny', { title: 'Duplicate', text: '⧉', on: { click: (e) => { e.stopPropagation(); duplicate(s.id); } } }),
        h('button.btn.icon.ghost.tiny', { title: s.hidden ? 'Show' : 'Hide', text: s.hidden ? '◌' : '◉', on: { click: (e) => { e.stopPropagation(); toggleHidden(s.id); } } }),
        h('button.btn.icon.ghost.tiny', { title: 'Delete', text: '🗑', on: { click: (e) => { e.stopPropagation(); remove(s.id); } } })),
      h('div.tally'));
    el.addEventListener('click', () => store.selectSlide(s.id, false));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Delete') remove(s.id);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const idx = store.deck.slides.findIndex((x) => x.id === s.id) + (e.key === 'ArrowDown' ? 1 : -1); const n = store.deck.slides[idx]; if (n) { store.selectSlide(n.id); thumbs.get(n.id)?.focus(); } }
    });
    el.addEventListener('contextmenu', (e) => contextMenu(e, [
      { label: 'Duplicate', icon: '⧉', action: () => duplicate(s.id) },
      { label: s.hidden ? 'Show slide' : 'Hide slide', icon: '◉', action: () => toggleHidden(s.id) },
      { label: 'Set section…', icon: '§', action: () => setSection(s.id) },
      { label: 'Move up', icon: '↑', action: () => move(s.id, -1) },
      { label: 'Move down', icon: '↓', action: () => move(s.id, 1) },
      { label: 'Copy to temp bin', icon: '⏸', action: () => toTemp(s.id) },
      '-',
      { label: 'Delete', icon: '🗑', action: () => remove(s.id) },
    ]));
    // Drag & drop reorder.
    el.addEventListener('dragstart', (e) => { dragId = s.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-slide', s.id); el.classList.add('dragging'); });
    el.addEventListener('dragend', () => { dragId = null; el.classList.remove('dragging'); list.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after')); });
    el.addEventListener('dragover', (e) => {
      if (!dragId || dragId === s.id) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      el.classList.toggle('drop-after', after);
      el.classList.toggle('drop-before', !after);
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
    el.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const after = el.classList.contains('drop-after');
      el.classList.remove('drop-before', 'drop-after');
      reorder(dragId, s.id, after);
    });
    thumbs.set(s.id, el);
    return el;
  }

  const firstText = (s) => (s.elements.find((e) => e.type === 'text')?.content || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

  function markActive() {
    thumbs.forEach((el, id) => el.classList.toggle('active', !store.temp && id === store.slideId));
    const cur = thumbs.get(store.slideId);
    if (cur && !store.temp) cur.scrollIntoView({ block: 'nearest' });
  }

  function markLive() {
    const st = store.live;
    thumbs.forEach((el, id) => {
      el.classList.toggle('on-air', !!st && !st.program?.temp && st.program?.slideId === id);
      el.classList.toggle('on-preview', !!st && !st.preview?.temp && st.preview?.slideId === id);
    });
  }

  // Re-render one thumbnail (debounced per slide).
  const pending = new Set();
  const flushThumbs = debounce(() => {
    for (const id of pending) {
      const el = thumbs.get(id);
      const s = store.findSlide(id, false);
      if (!el || !s) continue;
      const box = el.querySelector('.thumb-box');
      box.replaceChildren(renderThumb(s, store.deck));
      el.querySelector('.slide-title').textContent = s.title || firstText(s) || `Slide ${store.deck.slides.indexOf(s) + 1}`;
    }
    pending.clear();
  }, 300);

  // ---- operations --------------------------------------------------------------------------------
  function duplicate(id) {
    const i = store.deck.slides.findIndex((s) => s.id === id);
    if (i < 0) return;
    const copy = withNewIds(store.deck.slides[i]);
    copy.canvas = copy.canvas ? { ...copy.canvas, x: copy.canvas.x + 200, y: copy.canvas.y + 200 } : null;
    store.editDeck((d) => { d.slides.splice(i + 1, 0, copy); });
    store.selectSlide(copy.id, false);
  }

  function toggleHidden(id) { store.editDeck((d) => { const s = d.slides.find((x) => x.id === id); if (s) s.hidden = !s.hidden; }); }

  async function remove(id) {
    if (store.deck.slides.length <= 1) return;
    const s = store.findSlide(id, false);
    if (s?.elements.length && !(await confirmModal('Delete slide?', `“${s.title || firstText(s) || 'Untitled'}” will be removed (Ctrl+Z to undo).`))) return;
    const i = store.deck.slides.findIndex((x) => x.id === id);
    store.editDeck((d) => { d.slides.splice(i, 1); });
    if (store.slideId === id && !store.temp) store.selectSlide(store.deck.slides[Math.min(i, store.deck.slides.length - 1)].id);
  }

  function move(id, delta) {
    const i = store.deck.slides.findIndex((s) => s.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= store.deck.slides.length) return;
    store.editDeck((d) => { const [s] = d.slides.splice(i, 1); d.slides.splice(j, 0, s); });
  }

  function reorder(id, targetId, after) {
    store.editDeck((d) => {
      const i = d.slides.findIndex((s) => s.id === id);
      const [s] = d.slides.splice(i, 1);
      let j = d.slides.findIndex((x) => x.id === targetId) + (after ? 1 : 0);
      // Dropping into another section adopts that section.
      const ref = d.slides.find((x) => x.id === targetId);
      s.section = ref?.section ?? s.section;
      if (j < 0) j = d.slides.length;
      d.slides.splice(j, 0, s);
    });
  }

  async function setSection(id) {
    const s = store.findSlide(id, false);
    const v = await promptModal('Section', { label: 'Section name (empty = none). Following slides in the same section move with it.', value: s?.section || '' });
    if (v == null) return;
    store.editDeck((d) => { const x = d.slides.find((y) => y.id === id); if (x) x.section = v.trim() || null; });
  }

  async function addSection() {
    const v = await promptModal('New section', { label: 'Section name — starts at the current slide' });
    if (!v?.trim()) return;
    const i = Math.max(0, store.deck.slides.findIndex((s) => s.id === store.slideId));
    // The current slide and the contiguous run of slides sharing its old section move into the new one.
    store.editDeck((d) => { const prev = d.slides[i].section; for (let k = i; k < d.slides.length && d.slides[k].section === prev; k++) d.slides[k].section = v.trim(); });
  }

  function toTemp(id) {
    const s = store.findSlide(id, false);
    if (!s) return;
    const copy = withNewIds(s);
    store.editDeck((d) => { d.tempSlides.push(copy); });
    store.emit('show-tab', 'temp');
  }

  function layoutMenu(anchor) {
    const layouts = store.catalog?.layouts || [];
    const grid = h('div.layout-grid');
    const add = (slide) => {
      const i = Math.max(-1, store.deck.slides.findIndex((s) => s.id === store.slideId));
      const ns = withNewIds(blankSlide({ ...clone(slide || {}), section: store.deck.slides[i]?.section ?? null }));
      store.editDeck((d) => { d.slides.splice(i + 1, 0, ns); });
      store.selectSlide(ns.id, false);
    };
    grid.append(h('button.layout-tile', { title: 'Blank', on: { click: () => { add(null); closeMenu(); } } }, renderThumb(blankSlide(), store.deck), h('span', { text: 'Blank' })));
    for (const l of layouts) {
      const tile = h('button.layout-tile', { title: l.name }, renderThumb({ id: 'x', ...l.slide, elements: (l.slide.elements || []).map((e, k) => ({ id: `p${k}`, ...e })) }, store.deck), h('span', { text: l.name }));
      tile.addEventListener('click', () => { add({ ...l.slide, title: '' }); closeMenu(); });
      grid.append(tile);
    }
    popMenu(anchor, [{ header: 'Add slide from layout' }, { node: grid }, '-', { label: 'Browse all templates…', icon: '▦', action: () => openGallery('layouts') }]);
  }

  store.on('deck', build);
  store.on('select', markActive);
  store.on('live', markLive);
  store.on('slide', ({ id, temp }) => { if (!temp) { pending.add(id); flushThumbs(); } });
  store.on('catalog', build);
  return { build, addFromLayout: layoutMenu };
}
