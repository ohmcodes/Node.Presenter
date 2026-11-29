// Editor store: the local working copy of the deck plus UI selection. Every mutation goes through
// editSlide / editDeck / editSettings so that undo history and network persistence stay consistent.
//
// Events (store.on):
//   'deck'      whole deck changed (structure, remote update, undo)        → rebuild lists, re-render
//   'slide'     current slide content changed  { id, temp, render, elIds }  → re-render canvas/thumb
//   'select'    the slide being edited changed
//   'selection' selected elements changed
//   'live'      live state from the server changed
//   'catalog'   template catalogue loaded
import { history } from './history.js';
import { persist } from './persist.js';

const listeners = new Map();

export const store = {
  sync: null,
  deck: null,
  slideId: null,
  temp: false,          // true → editing a slide of deck.tempSlides
  selection: [],        // element ids
  live: null,           // server live state
  catalog: null,
  editingText: null,    // element id while inline text editing is active

  on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); },
  emit(ev, data) { (listeners.get(ev) || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(`[store:${ev}]`, e); } }); },

  list(temp = this.temp) { return temp ? this.deck.tempSlides : this.deck.slides; },
  findSlide(id, temp = this.temp) { return this.list(temp).find((s) => s.id === id) || null; },
  currentSlide() { return this.deck ? this.findSlide(this.slideId, this.temp) : null; },
  element(id) { return this.currentSlide()?.elements.find((e) => e.id === id) || null; },
  selectedEls() { const s = this.currentSlide(); return s ? s.elements.filter((e) => this.selection.includes(e.id)) : []; },

  // First deck from the server (join ack).
  init(deck) {
    this.deck = deck;
    if (!this.currentSlide()) { this.temp = false; this.slideId = deck.slides[0]?.id || null; }
    this.emit('deck', { initial: true });
    this.emit('select');
  },

  // Replace the working deck (remote merge / undo). Keeps the current slide if it still exists.
  replaceDeck(deck, { source = 'remote' } = {}) {
    this.deck = deck;
    if (!this.currentSlide()) {
      this.temp = false;
      this.slideId = deck.slides[0]?.id || null;
      this.selection = [];
      this.emit('select');
    }
    const s = this.currentSlide();
    this.selection = this.selection.filter((id) => s?.elements.some((e) => e.id === id));
    this.emit('deck', { source });
  },

  selectSlide(id, temp = false) {
    if (id === this.slideId && temp === this.temp) return;
    this.slideId = id;
    this.temp = !!temp;
    this.selection = [];
    this.emit('select');
    this.emit('selection');
  },

  setSelection(ids) {
    const s = this.currentSlide();
    // Grouped elements are selected together.
    const groups = new Set(s?.elements.filter((e) => ids.includes(e.id) && e.group).map((e) => e.group));
    const all = new Set(ids);
    s?.elements.forEach((e) => { if (e.group && groups.has(e.group)) all.add(e.id); });
    this.selection = [...all];
    this.emit('selection');
  },

  // Mutate the current slide. opts.coalesce merges rapid edits into one undo step;
  // opts.render=false skips the canvas re-render (inline text editing); opts.elIds lets the canvas
  // patch only those elements.
  editSlide(fn, { coalesce = null, render = true, elIds = null, slide = null, temp = this.temp } = {}) {
    const s = slide || this.currentSlide();
    if (!s) return;
    const before = JSON.stringify(s);
    const pushed = history.record(this.deck, coalesce);
    fn(s);
    // No-op edits (e.g. a commit with unchanged text) must not create undo steps or network traffic.
    if (JSON.stringify(s) === before) { if (pushed) history.drop(); return; }
    persist.slide(s, temp);
    this.emit('slide', { id: s.id, temp, render, elIds });
  },

  // Structural change (reorder, add/delete slide, temp bin...). Sent as deck:replace.
  editDeck(fn, { coalesce = null } = {}) {
    history.record(this.deck, coalesce);
    fn(this.deck);
    persist.replace(this.deck);
    if (!this.currentSlide()) { this.temp = false; this.slideId = this.deck.slides[0]?.id || null; this.selection = []; this.emit('select'); }
    this.emit('deck', { source: 'local' });
  },

  editSettings(patch = {}, title) {
    history.record(this.deck, 'settings');
    Object.assign(this.deck.settings, patch);
    if (title != null) this.deck.title = title;
    persist.settings(patch, title);
    this.emit('deck', { source: 'local', settings: true });
  },

  setLive(state) { this.live = state; this.emit('live', state); },

  // Is the slide being edited currently on air?
  isOnAir(id = this.slideId, temp = this.temp) {
    const p = this.live?.program;
    return !!(p && this.live.onAir !== false && p.slideId === id && !!p.temp === !!temp);
  },
};

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const clone = (o) => structuredClone(o);

// Fresh ids for a slide copy (and its elements/animations).
export function withNewIds(slide) {
  const s = clone(slide);
  s.id = uid();
  const groupMap = new Map();
  for (const e of s.elements || []) {
    e.id = uid();
    if (e.group) { if (!groupMap.has(e.group)) groupMap.set(e.group, uid()); e.group = groupMap.get(e.group); }
    for (const a of e.animations || []) a.id = uid();
  }
  return s;
}

export function blankSlide(partial = {}) {
  return { id: uid(), title: '', hidden: false, section: null, notes: '', layout: 'blank', background: null, transition: null, canvas: null, duration: null, elements: [], ...partial };
}

export function newElement(type, partial = {}) {
  return { id: uid(), type, x: 160, y: 140, w: 800, h: 200, rotate: 0, z: 1, opacity: 1, locked: false, style: {}, content: '', props: {}, animations: [], ...partial };
}
