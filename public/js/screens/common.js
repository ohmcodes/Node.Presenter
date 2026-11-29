// Shared helpers for the live screens (/live, /view, /presenter) and the studio monitors.
// - loadRenderer(): the real renderer, or stage-fallback.js if it is missing/broken.
// - createPlayer(): turns `state` updates into Stage calls (transition vs. step vs. re-render).
// - deck position helpers that mirror functions/liveState.js (used only for "next slide" previews).
import { slideAt } from '../core/sync.js';

let rendererPromise = null;
export function loadRenderer() {
  rendererPromise ||= import('/public/js/render/renderer.js')
    .then((m) => { if (typeof m.createStage !== 'function') throw new Error('renderer has no createStage'); return m; })
    .catch(async (e) => { console.warn('[stagesync] renderer unavailable, using fallback stage:', e.message); return import('./stage-fallback.js'); });
  return rendererPromise;
}

// ---- deck position helpers (client copies of liveState rules, display only) -----------------
export const visibleSlides = (deck) => (deck?.slides || []).filter((s) => !s.hidden);
export const slideSteps = (slide) => (slide?.elements || []).reduce((n, el) => n + (el.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);
export const slideIndex = (deck, id) => visibleSlides(deck).findIndex((s) => s.id === id);

// The deck slide that a Next from `pos` would land on (ignores steps; used for "next slide" monitors).
export function nextSlideFrom(deck, pos, state) {
  const list = visibleSlides(deck);
  if (!list.length || !pos?.slideId) return null;
  if (pos.temp) {
    // Mirrors LiveRoom.leaveTempTarget('next') in functions/liveState.js — keep both in sync.
    const all = deck.slides || [];
    const ai = all.findIndex((s) => s.id === state?.returnTo);
    if (ai < 0) return list[0];
    const anchor = all[ai];
    if (deck.settings?.tempReturn === 'resume' && !anchor.hidden) return anchor;
    const after = all.slice(ai + 1).find((s) => !s.hidden);
    if (after) return after;
    if (!anchor.hidden) return anchor;
    return [...all.slice(0, ai)].reverse().find((s) => !s.hidden) || anchor;
  }
  const i = list.findIndex((s) => s.id === pos.slideId);
  if (i >= 0 && i < list.length - 1) return list[i + 1];
  if (deck.settings?.loop) return list[0];
  return null;
}

// Where a Next from a temp slide returns to, as a 1-based slide number (for "returning to slide N").
export function tempReturnNumber(deck, state) {
  const n = nextSlideFrom(deck, { slideId: 'x', temp: true }, state);
  const i = n ? slideIndex(deck, n.id) : -1;
  return i >= 0 ? i + 1 : null;
}

const EMPTY = { id: '__empty', title: '', elements: [], background: { type: 'color', value: '#000' } };

// Player: keeps one Stage in sync with live state.
//   kind 'program' renders state.programSlide (frozen on-air copy) and honours blackout/hold/freeze/overlays.
//   kind 'preview' renders the deck slide at state.preview.
export function createPlayer(stage, host, renderer, { kind = 'program', overlays = true, mirror = true, previewTransition = { type: 'fade', duration: 180 } } = {}) {
  const cur = { key: null, json: null, step: -1, deckKey: null, black: null, hold: null, ov: null };
  let last = { deck: null, state: null };

  function applyDeck(deck) {
    const dk = deck ? JSON.stringify([deck.title, deck.settings]) : '';
    if (dk === cur.deckKey) return false;
    cur.deckKey = dk;
    try { renderer.applyDeckTheme?.(host, deck); renderer.loadDeckFonts?.(deck); } catch (e) { console.warn(e); }
    return true;
  }

  function chrome(state, now) {
    if (kind !== 'program' || !mirror) return;
    if (cur.black !== !!state.blackout) { cur.black = !!state.blackout; stage.setBlackout?.(cur.black); }
    if (cur.hold !== !!state.hold) { cur.hold = !!state.hold; stage.setHold?.(cur.hold, last.deck); }
    if (overlays) {
      const ov = JSON.stringify(state.overlays || {});
      const ticking = state.overlays?.clock?.visible || state.overlays?.countdown?.visible;
      if (ov !== cur.ov || ticking) { cur.ov = ov; stage.setOverlays?.(state.overlays || {}, { now }); }
    }
  }

  // `now` is the server time; live countdown elements on the program slide count from
  // state.programSince, converted to this client's clock, so every screen shows the same time left.
  function update(deck, state, now = Date.now()) {
    if (!state) return;
    const startedAt = kind === 'program' && Number.isFinite(state.programSince) ? state.programSince - (now - Date.now()) : null;
    last = { deck, state };
    const deckChanged = deck ? applyDeck(deck) : false;
    chrome(state, now);
    const pos = kind === 'program' ? state.program : state.preview;
    if (kind === 'program' && state.freeze && cur.key) return;              // freeze: keep the frame
    const slide = (kind === 'program' ? state.programSlide || slideAt(deck, pos) : slideAt(deck, pos)) || EMPTY;
    const key = `${pos?.temp ? 't' : 'd'}:${slide.id}`;
    const json = JSON.stringify(slide);
    const step = pos?.step || 0;
    try {
      if (key !== cur.key) {
        let transition = null;
        if (cur.key) transition = kind === 'program' ? (state.lastChange?.changedSlide ? state.lastChange.transition : null) : previewTransition;
        stage.render(slide, deck, { step, animate: !!cur.key, transition, startedAt });
      } else if (json !== cur.json || deckChanged) {
        stage.render(slide, deck, { step, animate: false, startedAt });
      } else if (step !== cur.step) {
        stage.setStep?.(step, { animate: true });
      }
    } catch (e) { console.error('[stagesync] render failed', e); }
    Object.assign(cur, { key, json, step });
  }

  // Call every second so clock/countdown overlays tick.
  function tick(now = Date.now()) {
    const s = last.state;
    if (kind === 'program' && mirror && overlays && s && (s.overlays?.clock?.visible || s.overlays?.countdown?.visible)) stage.setOverlays?.(s.overlays, { now });
  }

  return { update, tick, get slideKey() { return cur.key; } };
}

// Preload images of a slide (cheap: browser cache only; videos are left alone).
const preloaded = new Set();
export function preloadSlide(slide, deck) {
  if (!slide) return;
  const urls = [];
  const bg = slide.background || deck?.settings?.background;
  if (bg?.type === 'image' && bg.value) urls.push(bg.value);
  for (const el of slide.elements || []) if (el.type === 'image' && el.props?.src) urls.push(el.props.src);
  for (const u of urls) { if (preloaded.has(u) || preloaded.size > 300) continue; preloaded.add(u); const img = new Image(); img.decoding = 'async'; img.src = u; }
}

// Screen Wake Lock: keep projectors/TVs awake. Re-acquired when the tab becomes visible again.
export function keepAwake() {
  let lock = null;
  const get = async () => { try { if (document.visibilityState === 'visible' && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed (no gesture / battery saver) */ } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (!lock || lock.released)) get(); });
  document.addEventListener('pointerdown', () => { if (!lock || lock.released) get(); }, { passive: true });
  get();
}

// Hide the cursor after `ms` without mouse movement.
export function idleCursor(ms = 2000) {
  let t;
  const wake = () => { document.body.classList.remove('idle'); clearTimeout(t); t = setTimeout(() => document.body.classList.add('idle'), ms); };
  ['mousemove', 'pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, wake, { passive: true }));
  wake();
}

export const qs = new URLSearchParams(location.search);

export function fmtDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`;
}

export function timerElapsed(timer, now) {
  if (!timer) return 0;
  return (timer.elapsed || 0) + (timer.running && timer.startedAt ? now - timer.startedAt : 0);
}

// Speaker notes are "plain text / simple html": allow a few formatting tags, drop everything else.
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'DIV', 'SPAN', 'UL', 'OL', 'LI', 'MARK', 'H1', 'H2', 'H3', 'H4', 'SMALL', 'CODE']);
export function notesHtml(notes) {
  const raw = String(notes || '');
  if (!/<[a-z!/]/i.test(raw)) return raw.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>');
  const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html');
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 1) {
        if (!ALLOWED.has(child.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(child.tagName)) child.remove(); else { walk(child); child.replaceWith(...child.childNodes); } continue; }
        for (const a of [...child.attributes]) child.removeAttribute(a.name);
        walk(child);
      } else if (child.nodeType !== 3) child.remove();
    }
  };
  const root = doc.body.firstChild;
  walk(root);
  return root.innerHTML;
}
