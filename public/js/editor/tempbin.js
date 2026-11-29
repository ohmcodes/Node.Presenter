// Temp bin: interstitial slides (break, sponsor, Q&A, technical difficulties…) kept outside the running
// order. Crew edit them in the same canvas and can put one on air instantly (studio:temp); Next then
// returns to the running order (docs/ARCHITECTURE.md §4 "Temp slide rule").
import { renderThumb } from '../render/renderer.js';
import { store, withNewIds, blankSlide, clone } from './state.js';
import { h, popMenu, contextMenu, confirmModal, debounce } from './ui.js';
import { toast } from '../core/api.js';
import { persist } from './persist.js';

export function mountTempBin(root) {
  const list = h('div.slide-list.temp-list.scroll');
  const addBtn = h('button.btn.primary.wide-btn', { text: '＋ Temp slide' });
  root.append(h('p.panel-hint.muted', { text: 'Temp slides interrupt the show (break, sponsor, Q&A). “On air” cuts to one now; Next returns to the running order.' }), h('div.panel-actions', {}, addBtn), list);
  addBtn.addEventListener('click', () => {
    const items = (store.catalog?.tempSlides || []).map((t) => ({ label: t.name, icon: '⏸', action: () => add({ ...clone(t.slide), title: t.name }) }));
    popMenu(addBtn, [{ header: 'From template' }, ...items, '-', { label: 'Blank temp slide', icon: '▢', action: () => add({ title: 'Temp slide' }) }]);
  });

  const items = new Map();

  function add(partial) {
    const s = withNewIds(blankSlide(partial));
    store.editDeck((d) => { d.tempSlides.push(s); });
    store.selectSlide(s.id, true);
  }

  function build() {
    list.innerHTML = '';
    items.clear();
    const temps = store.deck?.tempSlides || [];
    if (!temps.length) list.append(h('div.empty.muted', { text: 'No temp slides yet.' }));
    temps.forEach((s) => {
      const el = h('div.slide-item.temp-item', { 'data-id': s.id, tabIndex: 0 },
        h('div.thumb-box', {}, renderThumb(s, store.deck)),
        h('div.slide-meta', {}, h('span.slide-title', { text: s.title || 'Temp slide' })),
        h('div.slide-tools.always', {},
          h('button.btn.live.tiny', { title: 'Put on air now (studio:temp)', text: 'ON AIR', on: { click: (e) => { e.stopPropagation(); onAir(s.id); } } }),
          h('button.btn.icon.ghost.tiny', { title: 'Duplicate', text: '⧉', on: { click: (e) => { e.stopPropagation(); dup(s.id); } } }),
          h('button.btn.icon.ghost.tiny', { title: 'Delete', text: '🗑', on: { click: (e) => { e.stopPropagation(); remove(s.id); } } })),
        h('div.tally'));
      el.addEventListener('click', () => store.selectSlide(s.id, true));
      el.addEventListener('contextmenu', (e) => contextMenu(e, [
        { label: 'Put on air', icon: '●', action: () => onAir(s.id) },
        { label: 'Duplicate', icon: '⧉', action: () => dup(s.id) },
        { label: 'Copy into running order', icon: '↳', action: () => toDeck(s.id) },
        '-',
        { label: 'Delete', icon: '🗑', action: () => remove(s.id) },
      ]));
      items.set(s.id, el);
      list.append(el);
    });
    mark();
  }

  function mark() {
    const st = store.live;
    items.forEach((el, id) => {
      el.classList.toggle('active', store.temp && store.slideId === id);
      el.classList.toggle('on-air', !!st?.program?.temp && st.program.slideId === id);
    });
  }

  async function onAir(id) {
    // A new or just-edited temp slide must reach the server before it can go on air.
    if (!(await persist.flushAndWait())) { toast('Could not save the temp slide: not put on air', 'error'); return; }
    const ack = await store.sync.emit('studio:temp', { slideId: id });
    if (!ack?.ok) toast(ack?.error || 'Could not take temp slide', 'error'); else toast('Temp slide on air', 'ok');
  }

  function dup(id) {
    const s = store.findSlide(id, true);
    if (!s) return;
    const c = withNewIds(s);
    c.title = `${s.title || 'Temp'} copy`;
    store.editDeck((d) => { d.tempSlides.splice(d.tempSlides.indexOf(d.tempSlides.find((x) => x.id === id)) + 1, 0, c); });
  }

  function toDeck(id) {
    const s = store.findSlide(id, true);
    if (!s) return;
    const c = withNewIds(s);
    store.editDeck((d) => { d.slides.push(c); });
    store.selectSlide(c.id, false);
    store.emit('show-tab', 'slides');
  }

  async function remove(id) {
    if (!(await confirmModal('Delete temp slide?', 'It will be removed from the temp bin (Ctrl+Z to undo).'))) return;
    store.editDeck((d) => { d.tempSlides = d.tempSlides.filter((x) => x.id !== id); });
  }

  const pending = new Set();
  const flush = debounce(() => {
    for (const id of pending) {
      const el = items.get(id), s = store.findSlide(id, true);
      if (el && s) { el.querySelector('.thumb-box').replaceChildren(renderThumb(s, store.deck)); el.querySelector('.slide-title').textContent = s.title || 'Temp slide'; }
    }
    pending.clear();
  }, 300);

  store.on('deck', build);
  store.on('select', mark);
  store.on('live', mark);
  store.on('slide', ({ id, temp }) => { if (temp) { pending.add(id); flush(); } });
  return { build };
}
