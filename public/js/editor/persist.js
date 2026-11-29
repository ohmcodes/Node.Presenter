// Network persistence for the editor.
//   per-slide edits     → deck:slide    (debounced 250 ms per slide; the main editing path)
//   structural changes  → deck:replace  (debounced 200 ms; supersedes queued slide sends)
//   settings            → deck:settings (debounced 200 ms, patches merged)
//
// Remote `deck` events (from other crew members, REST uploads, or our own echo) are merged so we never
// clobber a slide that still has unsent local edits or is being typed into.
import { toast } from '../core/api.js';

const SLIDE_MS = 250;
const REPLACE_MS = 200;

let sync = null;
let store = null;
const slideTimers = new Map();    // key → timeout
const inflight = new Map();       // key → count of unacknowledged sends
let replaceTimer = null;
let replaceInflight = 0;
let settingsTimer = null;
let settingsPatch = null;
let statusCb = null;

const key = (id, temp) => `${temp ? 't' : 's'}:${id}`;
const bump = (k, d) => { const n = (inflight.get(k) || 0) + d; if (n > 0) inflight.set(k, n); else inflight.delete(k); };

function setStatus() {
  const busy = slideTimers.size || inflight.size || replaceTimer || replaceInflight || settingsTimer;
  statusCb?.(busy ? 'saving' : 'saved');
}

async function send(event, payload, k) {
  if (k) bump(k, 1);
  setStatus();
  const ack = await sync.emit(event, payload);
  if (k) bump(k, -1);
  if (!ack?.ok) { statusCb?.('error'); toast(`Save failed: ${ack?.error || 'offline'}`, 'error'); } else setStatus();
  return ack;
}

export const persist = {
  attach(s, st, onStatus) { sync = s; store = st; statusCb = onStatus; },

  slide(slide, temp) {
    if (replaceTimer) return; // a whole-deck save is queued; it will include this slide
    const k = key(slide.id, temp);
    clearTimeout(slideTimers.get(k));
    slideTimers.set(k, setTimeout(() => {
      slideTimers.delete(k);
      const fresh = store.findSlide(slide.id, temp);
      if (fresh) send('deck:slide', { slide: fresh, temp: !!temp }, k);
      else setStatus();
    }, SLIDE_MS));
    setStatus();
  },

  replace() {
    slideTimers.forEach((t) => clearTimeout(t));
    slideTimers.clear();
    clearTimeout(replaceTimer);
    replaceTimer = setTimeout(async () => {
      replaceTimer = null;
      replaceInflight++;
      await send('deck:replace', { deck: store.deck });
      replaceInflight--;
      setStatus();
    }, REPLACE_MS);
    setStatus();
  },

  settings(patch, title) {
    settingsPatch = { settings: { ...(settingsPatch?.settings || {}), ...(patch || {}) }, title: title ?? settingsPatch?.title };
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      settingsTimer = null;
      const p = settingsPatch; settingsPatch = null;
      send('deck:settings', p.title != null ? p : { settings: p.settings });
    }, REPLACE_MS);
    setStatus();
  },

  isDirty(id, temp) { const k = key(id, temp); return slideTimers.has(k) || inflight.has(k); },
  get structuralPending() { return !!replaceTimer || replaceInflight > 0; },

  // Send everything queued right now (e.g. before leaving the page).
  flush() {
    if (replaceTimer) { clearTimeout(replaceTimer); replaceTimer = null; sync.emit('deck:replace', { deck: store.deck }); return; }
    for (const [k, t] of slideTimers) {
      clearTimeout(t);
      const [kind, id] = [k[0], k.slice(2)];
      const s = store.findSlide(id, kind === 't');
      if (s) sync.emit('deck:slide', { slide: s, temp: kind === 't' });
    }
    slideTimers.clear();
  },

  // Merge a remote deck into the local working copy.
  merge(remote) {
    const local = store.deck;
    if (!local) return remote;
    // A structural save of ours is in flight: keep our structure, adopt only server-owned fields.
    if (this.structuralPending) return { ...local, media: remote.media || local.media };
    const keepLocal = (list, temp) => list.map((s) => {
      const mine = (temp ? local.tempSlides : local.slides).find((x) => x.id === s.id);
      if (!mine) return s;
      if (this.isDirty(s.id, temp)) return mine;
      if (store.editingText && store.slideId === s.id && store.temp === temp) return mine;
      return s;
    });
    return { ...remote, slides: keepLocal(remote.slides || [], false), tempSlides: keepLocal(remote.tempSlides || [], true) };
  },
};

window.addEventListener('beforeunload', (e) => {
  if (slideTimers.size || replaceTimer || settingsTimer) { persist.flush(); e.preventDefault(); }
});
