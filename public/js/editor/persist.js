// Network persistence for the editor.
//   per-slide edits     → deck:slide    (debounced 250 ms per slide; the main editing path)
//   structural changes  → deck:replace  (debounced 200 ms; supersedes queued slide sends)
//   settings            → deck:settings (debounced 200 ms, patches merged)
//
// A slide stays "dirty" until the server acknowledged its latest content (not just until it was
// sent), so a send lost to a disconnect or a timeout is re-sent after the reconnect (resync()).
//
// deck:replace carries `baseVersion` (the server deck version our copy is based on). When someone
// else saved in between, the server answers { ok: false, error: 'stale', version }: we fetch the
// latest deck, re-apply our structure on top of it (merge) and try again.
//
// Remote changes (other crew members, REST uploads, our own echoes) are merged so we never clobber a
// slide that still has unsaved local edits or is being typed into.
import { toast, api, deckUrl } from '../core/api.js';

const SLIDE_MS = 250;
const REPLACE_MS = 200;
const STALE_RETRIES = 3;

let sync = null;
let store = null;
const slideTimers = new Map();    // key → timeout
const inflight = new Map();       // key → count of unacknowledged sends
const editSeq = new Map();        // key → bumps on every local edit of that slide
const unsaved = new Map();        // key → editSeq not yet acknowledged by the server
let replaceTimer = null;
let replaceInflight = 0;
let structSeq = 0;                // bumps on every structural change
let structSaved = 0;              // structSeq the server acknowledged
let settingsTimer = null;
let settingsPatch = null;
let statusCb = null;
let shadowIds = new Set();        // slide keys of our copy as last synced (to tell local deletes from remote adds)
const deletedLocally = new Set(); // keys removed locally whose structural save isn't acknowledged yet

const key = (id, temp) => `${temp ? 't' : 's'}:${id}`;
const bump = (k, d) => { const n = (inflight.get(k) || 0) + d; if (n > 0) inflight.set(k, n); else inflight.delete(k); };
const idsOf = (deck) => new Set([...(deck?.slides || []).map((s) => key(s.id, false)), ...(deck?.tempSlides || []).map((s) => key(s.id, true))]);

function setStatus() {
  const busy = slideTimers.size || inflight.size || replaceTimer || replaceInflight || settingsTimer || unsaved.size || structSeq !== structSaved;
  statusCb?.(busy ? 'saving' : 'saved');
}

function failed(ack) {
  statusCb?.('error');
  // Offline / not joined yet: resync() after the reconnect sends it again; no need to shout.
  if (ack?.error !== 'offline' && ack?.error !== 'join first') toast(`Save failed: ${ack?.error || 'offline'}`, 'error');
}

async function send(event, payload, k) {
  if (!sync.ready) return { ok: false, error: 'offline' }; // kept dirty; resent by resync()
  if (k) bump(k, 1);
  setStatus();
  const ack = await sync.emit(event, payload);
  if (k) bump(k, -1);
  if (ack?.ok) sync.noteVersion?.(ack.version);
  return ack;
}

async function sendSlide(k) {
  const temp = k[0] === 't';
  const id = k.slice(2);
  const fresh = store.findSlide(id, temp);
  if (!fresh) { unsaved.delete(k); setStatus(); return { ok: true }; }
  const seq = editSeq.get(k) || 0;
  const ack = await send('deck:slide', { slide: fresh, temp }, k);
  if (ack?.ok) { if (unsaved.get(k) === seq) unsaved.delete(k); setStatus(); } else failed(ack);
  return ack;
}

// Send the whole deck as a structural replace, merging on 'stale' answers.
async function sendReplace() {
  const seq = structSeq;
  const slideSeqs = new Map(unsaved);
  replaceInflight++;
  setStatus();
  let ack;
  try {
    for (let attempt = 0; attempt <= STALE_RETRIES; attempt++) {
      ack = await send('deck:replace', { deck: store.deck, baseVersion: sync.deckVersion });
      if (ack?.error !== 'stale') break;
      // Someone saved in between: take the latest deck and re-apply our structure on top of it.
      try {
        const latest = await api(deckUrl(sync.token));
        sync.noteVersion?.(latest.version);
        sync.deckVersion = Math.max(sync.deckVersion, latest.version);
        store.replaceDeck(persist.merge(latest.deck), { source: 'remote' });
      } catch (e) { ack = { ok: false, error: e.message }; break; }
    }
  } finally { replaceInflight--; }
  if (ack?.ok) {
    if (structSaved < seq) structSaved = seq;
    if (structSeq === structSaved) deletedLocally.clear();
    // The replace carried every slide's current content.
    for (const [k, s] of slideSeqs) if (unsaved.get(k) === s) unsaved.delete(k);
    shadowIds = idsOf(store.deck);
  } else if (ack?.error === 'stale') {
    // Still losing the race: give up on our structure, adopt the server deck.
    try {
      const latest = await api(deckUrl(sync.token));
      sync.deckVersion = Math.max(sync.deckVersion, latest.version);
      structSaved = structSeq; deletedLocally.clear();
      store.replaceDeck(structuredClone(latest.deck), { source: 'remote' });
      shadowIds = idsOf(store.deck);
      toast('Someone else changed the deck at the same time: your last structural change was not saved.', 'error', 6000);
    } catch { failed(ack); }
  } else failed(ack);
  setStatus();
  return ack;
}

export const persist = {
  attach(s, st, onStatus) { sync = s; store = st; statusCb = onStatus; },

  // The deck we now hold matches the server's structure (initial load).
  adopt(deck) { shadowIds = idsOf(deck); },

  slide(slide, temp) {
    const k = key(slide.id, temp);
    editSeq.set(k, (editSeq.get(k) || 0) + 1);
    unsaved.set(k, editSeq.get(k));
    if (replaceTimer) { setStatus(); return; } // a whole-deck save is queued; it will include this slide
    clearTimeout(slideTimers.get(k));
    slideTimers.set(k, setTimeout(() => { slideTimers.delete(k); sendSlide(k); }, SLIDE_MS));
    setStatus();
  },

  replace() {
    // Slides that disappeared locally since the last sync are deletions (not "remote adds").
    const now = idsOf(store.deck);
    for (const k of shadowIds) if (!now.has(k)) deletedLocally.add(k);
    for (const k of now) deletedLocally.delete(k); // e.g. undo of a delete
    shadowIds = now;
    structSeq++;
    slideTimers.forEach((t) => clearTimeout(t));
    slideTimers.clear();
    clearTimeout(replaceTimer);
    replaceTimer = setTimeout(() => { replaceTimer = null; sendReplace(); }, REPLACE_MS);
    setStatus();
  },

  settings(patch, title) {
    settingsPatch = { settings: { ...(settingsPatch?.settings || {}), ...(patch || {}) }, title: title ?? settingsPatch?.title };
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => this.sendSettings(), REPLACE_MS);
    setStatus();
  },

  async sendSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = null;
    const p = settingsPatch; settingsPatch = null;
    if (!p) return { ok: true };
    const ack = await send('deck:settings', p.title != null ? p : { settings: p.settings });
    if (!ack?.ok) { settingsPatch = { settings: { ...p.settings, ...(settingsPatch?.settings || {}) }, title: settingsPatch?.title ?? p.title }; failed(ack); }
    setStatus();
    return ack;
  },

  isDirty(id, temp) { const k = key(id, temp); return slideTimers.has(k) || inflight.has(k) || unsaved.has(k); },
  get structuralPending() { return !!replaceTimer || replaceInflight > 0 || structSeq !== structSaved; },

  // Send everything queued right now and wait for the acks (e.g. before putting a slide on air, so
  // the server has our latest content). Resolves true when everything was saved.
  async flushAndWait() {
    const jobs = [];
    if (replaceTimer || (structSeq !== structSaved && !replaceInflight)) { clearTimeout(replaceTimer); replaceTimer = null; jobs.push(sendReplace()); }
    else {
      for (const [k, t] of slideTimers) { clearTimeout(t); slideTimers.delete(k); }
      for (const k of unsaved.keys()) if (!inflight.has(k)) jobs.push(sendSlide(k));
    }
    if (settingsTimer || settingsPatch) jobs.push(this.sendSettings());
    const acks = await Promise.all(jobs);
    // Sends already in flight before we were called: wait for them too (bounded).
    for (let i = 0; i < 40 && (inflight.size || replaceInflight); i++) await new Promise((r) => setTimeout(r, 50));
    return acks.every((a) => a?.ok);
  },

  // After a reconnect: re-send everything the server hasn't acknowledged.
  resync() {
    if (structSeq !== structSaved || replaceTimer) { clearTimeout(replaceTimer); replaceTimer = null; sendReplace(); }
    else for (const k of unsaved.keys()) if (!inflight.has(k) && !slideTimers.has(k)) sendSlide(k);
    if (settingsPatch && !settingsTimer) this.sendSettings();
    setStatus();
  },

  // Send everything queued right now, fire-and-forget (leaving the page).
  flush() {
    if (replaceTimer || structSeq !== structSaved) { clearTimeout(replaceTimer); replaceTimer = null; sync.emit('deck:replace', { deck: store.deck, baseVersion: sync.deckVersion }); return; }
    for (const k of new Set([...slideTimers.keys(), ...unsaved.keys()])) {
      clearTimeout(slideTimers.get(k));
      const s = store.findSlide(k.slice(2), k[0] === 't');
      if (s) sync.emit('deck:slide', { slide: s, temp: k[0] === 't' });
    }
    slideTimers.clear();
  },

  // Merge a remote deck into the local working copy.
  //  - our structural change is pending: keep our structure (order, deletions), but take the remote
  //    content of every slide we haven't touched, and keep slides someone else added meanwhile;
  //  - otherwise: the remote structure wins, except slides with unsaved local edits (or being typed into).
  merge(remote) {
    const local = store.deck;
    if (!local) return remote;
    const busy = (id, temp) => this.isDirty(id, temp) || (store.editingText && store.slideId === id && store.temp === temp);
    const settings = settingsPatch ? { ...remote.settings, ...settingsPatch.settings } : remote.settings;
    const title = settingsPatch?.title ?? remote.title;
    if (this.structuralPending) {
      const rebase = (mine, theirs, temp) => {
        const byId = new Map(theirs.map((s) => [s.id, s]));
        const out = mine.map((s) => (byId.has(s.id) && !busy(s.id, temp) ? byId.get(s.id) : s));
        const have = new Set(out.map((s) => s.id));
        theirs.forEach((s, i) => {
          if (have.has(s.id) || deletedLocally.has(key(s.id, temp))) return;
          // Added remotely: insert after its remote predecessor when we still have it.
          const prevId = theirs[i - 1]?.id;
          const at = prevId ? out.findIndex((x) => x.id === prevId) : -1;
          out.splice(at >= 0 ? at + 1 : out.length, 0, s);
          have.add(s.id);
        });
        return out;
      };
      return { ...remote, title, settings, slides: rebase(local.slides, remote.slides || [], false), tempSlides: rebase(local.tempSlides || [], remote.tempSlides || [], true) };
    }
    const keepLocal = (list, temp) => list.map((s) => {
      const mine = (temp ? local.tempSlides : local.slides).find((x) => x.id === s.id);
      return mine && busy(s.id, temp) ? mine : s;
    });
    const merged = { ...remote, title, settings, slides: keepLocal(remote.slides || [], false), tempSlides: keepLocal(remote.tempSlides || [], true) };
    shadowIds = idsOf(merged);
    return merged;
  },

  // A remote single-slide patch: replace that slide in our copy unless we have unsaved edits on it.
  // Returns 'updated' or 'added' when the local deck changed, false otherwise.
  applyPatch({ slide, temp }) {
    const local = store.deck;
    if (!local || !slide?.id) return false;
    if (this.isDirty(slide.id, !!temp) || (store.editingText && store.slideId === slide.id && store.temp === !!temp)) return false;
    const k = key(slide.id, !!temp);
    if (deletedLocally.has(k)) return false;
    const list = temp ? local.tempSlides : local.slides;
    const i = list.findIndex((s) => s.id === slide.id);
    if (i >= 0) { list[i] = structuredClone(slide); return 'updated'; }
    list.push(structuredClone(slide));
    if (!this.structuralPending) shadowIds.add(k);
    return 'added';
  },
};

window.addEventListener('beforeunload', (e) => {
  if (slideTimers.size || replaceTimer || settingsTimer || unsaved.size || structSeq !== structSaved) { persist.flush(); e.preventDefault(); }
});
