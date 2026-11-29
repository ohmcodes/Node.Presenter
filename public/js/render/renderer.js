// StageSync slide renderer — the ONE renderer used by editor, studio monitors, presenter, view, live and
// the HTML export. Contract: docs/ARCHITECTURE.md §7.
//
//   const stage = createStage(hostEl, { interactive, fit, edit, thumb });
//   stage.render(slide, deck, { step, animate, transition, startedAt });
//   stage.setStep(n) / setBlackout(b) / setHold(b, deck) / setOverlays(o, { now }) / element(id) / destroy()
//
// The stage is a fixed 1920×1080 box scaled with a CSS transform to fit its host (letterboxed), so all
// coordinates in the deck are stage pixels and every screen renders pixel-identical slides.
import { buildElement, placeElement, syncMedia } from './elements.js';
import { applyDeckTheme, ensureFontCss, loadDeckFonts, paintBackground } from './deckTheme.js';
import { buildTimeline, computeState, applyState, playGroup, runTransition } from './animate.js';
import { createOverlays, fmtClock, fmtCountdown } from './overlays.js';
import { catalogSync, onCatalog, loadCatalog } from './catalog.js';

export { applyDeckTheme, loadDeckFonts, loadCatalog };
export const STAGE_W = 1920;
export const STAGE_H = 1080;

// Builds one slide layer: background + elements sorted by z (stable on array order).
function buildSlideLayer(slide, deck, ctx) {
  const layer = document.createElement('div');
  layer.className = 'ss-slide';
  layer.dataset.slideId = slide?.id || '';
  const bg = document.createElement('div');
  paintBackground(bg, slide?.background || deck?.settings?.background, ctx);
  layer.appendChild(bg);
  appendElements(layer, slide, ctx);
  return layer;
}

function appendElements(parent, slide, ctx) {
  const els = [...(slide?.elements || [])].map((e, i) => [e, i]).sort((a, b) => (Number(a[0].z) || 0) - (Number(b[0].z) || 0) || a[1] - b[1]);
  for (const [el] of els) parent.appendChild(buildElement(el, ctx));
}

// Default frame placement for canvas mode when a slide has no `canvas` yet: a 4-wide grid.
export function frameOf(slide, index) {
  const c = slide?.canvas;
  if (c && Number.isFinite(Number(c.x))) return { x: Number(c.x) || 0, y: Number(c.y) || 0, scale: Number(c.scale) || 1, rotate: Number(c.rotate) || 0 };
  return { x: (index % 4) * 2200, y: Math.floor(index / 4) * 1300, scale: 1, rotate: 0 };
}
const frameTransform = (f) => `scale(${f.scale}) rotate(${f.rotate}deg)`;
// Camera = inverse of the frame transform, so the frame fills the stage.
const cameraTransform = (f) => `scale(${1 / f.scale}) rotate(${-f.rotate}deg) translate(${-f.x}px, ${-f.y}px)`;

export function createStage(host, { interactive = false, fit = 'contain', edit = false, thumb = false } = {}) {
  ensureFontCss();
  const root = document.createElement('div');
  root.className = `ss-stage-host${interactive ? ' ss-interactive' : ''}${edit ? ' ss-editing' : ''}`;
  const stageEl = document.createElement('div');
  stageEl.className = 'ss-stage';
  const layers = document.createElement('div');
  layers.className = 'ss-layers';
  const hold = document.createElement('div');
  hold.className = 'ss-hold';
  hold.innerHTML = '<div class="ss-hold-inner"><img src="/assets/img/stagesync-logo.svg" alt=""><div class="ss-hold-title">StageSync</div><div class="ss-hold-sub"></div></div>';
  const black = document.createElement('div');
  black.className = 'ss-blackout';
  stageEl.append(layers);
  const overlays = createOverlays(stageEl);
  stageEl.append(hold, black);
  root.appendChild(stageEl);
  host.appendChild(root);

  const st = {
    slide: null, deck: null, step: 0, timeline: { groups: [[]], steps: 0 },
    layer: null, stepRoot: null, live: [], liveTimer: null, overlays: {}, token: 0,
    canvas: null, // { layer, world, frames: Map(id → {node, json}), camera }
    scale: 1, ox: 0, oy: 0, needsCatalog: false,
    startedAt: null, // local-clock ms the slide went on air (live countdown elements count from it)
  };

  // ---- scaling ----------------------------------------------------------------------------------
  const layout = () => {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    const s = fit === 'cover' ? Math.max(w / STAGE_W, h / STAGE_H) : Math.min(w / STAGE_W, h / STAGE_H);
    st.scale = s;
    st.ox = (w - STAGE_W * s) / 2;
    st.oy = (h - STAGE_H * s) / 2;
    stageEl.style.transform = `translate(${st.ox}px, ${st.oy}px) scale(${s})`;
    api.onLayout?.(api);
  };
  const ro = new ResizeObserver(layout);
  ro.observe(root);

  // ---- live text (clock / countdown elements) -----------------------------------------------------
  const tickLive = () => {
    const now = Date.now() + overlays.offset;
    for (const item of st.live) {
      if (!item.body.isConnected) continue;
      let t;
      if (item.el.props.live === 'clock') t = fmtClock(now);
      else {
        const cd = st.overlays?.countdown;
        const ends = cd?.endsAt && Number(cd.endsAt) > now - 3600e3 ? Number(cd.endsAt) : item.startedAt + (Number(item.el.props.minutes) || 5) * 60000;
        t = fmtCountdown(ends - now);
      }
      if (item.body.firstChild?.nodeType === 3 && item.body.childNodes.length === 1) item.body.firstChild.data = t; else item.body.textContent = t;
      if (item.body.dataset.text != null) item.body.dataset.text = t;
    }
  };
  const restartLive = () => {
    clearInterval(st.liveTimer);
    st.live = st.live.filter((x) => x.body.isConnected);
    if (st.live.length && !thumb) { tickLive(); st.liveTimer = setInterval(tickLive, 500); }
  };

  const ctxFor = () => ({ thumb, edit, interactive, live: st.live, startedAt: st.startedAt });

  const playVisibleMedia = (rootNode) => {
    if (thumb || edit) return;
    rootNode.querySelectorAll(':scope .ss-el').forEach((n) => { if (n.querySelector('.ss-anim')?.style.visibility !== 'hidden') syncMedia(n, true); });
  };

  const applyStep = (animate) => {
    const rootNode = st.stepRoot;
    if (!rootNode || edit) return Promise.resolve();
    const tok = ++st.token;
    if (animate && !thumb) {
      return playGroup(rootNode, st.slide, st.timeline, st.step, { onElementVisible: (n) => syncMedia(n.parentElement, true) })
        .then(() => { if (tok === st.token) applyState(rootNode, computeState(st.slide, st.timeline, st.step)); });
    }
    applyState(rootNode, computeState(st.slide, st.timeline, st.step));
    playVisibleMedia(rootNode);
    return Promise.resolve();
  };

  // ---- normal slide mode ------------------------------------------------------------------------
  function renderSlide(slide, deck, { animate, transition }) {
    const old = st.layer;
    st.live = [];
    const layer = buildSlideLayer(slide, deck, ctxFor());
    layers.appendChild(layer);
    st.layer = layer;
    st.stepRoot = layer;
    st.canvas?.layer.remove();
    st.canvas = null;
    // Finish any transition still running: only the previous layer may animate out.
    [...layers.children].forEach((n) => { if (n !== layer && n !== old) n.remove(); });
    if (old && transition && transition.type !== 'cut' && !thumb) {
      old.classList.add('ss-leaving');
      runTransition(old, layer, transition).then(() => old.remove());
    } else if (old) old.remove();
    restartLive();
    return applyStep(animate && st.step === 0);
  }

  // ---- canvas (Prezi) mode ----------------------------------------------------------------------
  function renderCanvas(slide, deck, { animate, transition }) {
    const list = deck.slides.filter((s) => !s.hidden || s.id === slide.id);
    const reuse = st.canvas && st.canvas.deck === deck;
    let cv = st.canvas;
    if (!reuse) {
      st.live = [];
      const layer = document.createElement('div');
      layer.className = 'ss-slide ss-canvas-layer';
      const bg = document.createElement('div');
      paintBackground(bg, deck.settings.background, ctxFor());
      const world = document.createElement('div');
      world.className = 'ss-world';
      layer.append(bg, world);
      cv = { layer, world, frames: new Map(), deck, camera: st.canvas?.camera || null };
      list.forEach((s, i) => {
        const f = frameOf(s, i);
        const node = document.createElement('div');
        node.className = 'ss-frame';
        node.dataset.slideId = s.id;
        Object.assign(node.style, { left: `${f.x}px`, top: `${f.y}px`, transform: frameTransform(f) });
        const src = s.id === slide.id ? slide : s;
        if (src.background) { const fb = document.createElement('div'); paintBackground(fb, src.background, ctxFor()); node.appendChild(fb); }
        appendElements(node, src, ctxFor());
        world.appendChild(node);
        cv.frames.set(s.id, { node, frame: f, json: JSON.stringify(src) });
      });
      layers.querySelectorAll(':scope > .ss-slide').forEach((n) => n.remove());
      layers.appendChild(layer);
    } else {
      // Same deck: refresh only the target frame if the (frozen) slide differs.
      const fr = cv.frames.get(slide.id);
      const json = JSON.stringify(slide);
      if (fr && fr.json !== json) {
        fr.node.querySelectorAll(':scope > .ss-el, :scope > .ss-bg').forEach((n) => n.remove());
        if (slide.background) { const fb = document.createElement('div'); paintBackground(fb, slide.background, ctxFor()); fr.node.appendChild(fb); }
        appendElements(fr.node, slide, ctxFor());
        fr.json = json;
      }
    }
    st.canvas = cv;
    st.layer = cv.layer;
    const target = cv.frames.get(slide.id);
    st.stepRoot = target?.node || cv.layer;
    cv.layer.querySelectorAll('.ss-frame').forEach((n) => n.classList.toggle('ss-current', n === target?.node));
    const cam = cameraTransform(target?.frame || { x: 0, y: 0, scale: 1, rotate: 0 });
    const from = cv.camera;
    cv.world.getAnimations().forEach((a) => a.cancel());
    cv.world.style.transform = cam;
    if (from && from !== cam && !thumb && (animate || transition)) {
      cv.world.animate([{ transform: from }, { transform: cam }], { duration: Number(transition?.duration) > 0 ? Math.max(700, Number(transition.duration)) : 1100, easing: 'cubic-bezier(.65,0,.35,1)' });
    }
    cv.camera = cam;
    restartLive();
    return applyStep(animate && st.step === 0);
  }

  // ---- public API --------------------------------------------------------------------------------
  const api = {
    root, stageEl,
    get scale() { return st.scale; },
    get offset() { return { x: st.ox, y: st.oy }; },
    get slide() { return st.slide; },
    get step() { return st.step; },
    get steps() { return st.timeline.steps; },
    onLayout: null,

    render(slide, deck, { step = 0, animate = false, transition = null, startedAt = null } = {}) {
      st.startedAt = Number.isFinite(Number(startedAt)) && startedAt !== null ? Number(startedAt) : null;
      st.slide = slide || { id: '', elements: [] };
      st.deck = deck || { settings: {} };
      st.timeline = buildTimeline(st.slide);
      st.step = Math.max(0, Math.min(Number(step) || 0, st.timeline.steps));
      st.needsCatalog = !catalogSync();
      applyDeckTheme(stageEl, st.deck);
      const canvasMode = st.deck.settings?.mode === 'canvas' && !edit && !thumb && st.deck.slides?.some((s) => s.id === st.slide.id);
      const p = canvasMode ? renderCanvas(st.slide, st.deck, { animate, transition }) : renderSlide(st.slide, st.deck, { animate, transition });
      layout();
      return p;
    },

    setStep(step, { animate = true } = {}) {
      const n = Math.max(0, Math.min(Number(step) || 0, st.timeline.steps));
      const forward = n === st.step + 1;
      st.step = n;
      return applyStep(animate && forward);
    },

    setBlackout(on) { black.classList.toggle('on', !!on); },

    setHold(on, deck) {
      if (deck) { applyDeckTheme(hold, deck); hold.querySelector('.ss-hold-sub').textContent = deck.title || ''; }
      hold.classList.toggle('on', !!on);
    },

    setOverlays(o, { now } = {}) { st.overlays = o || {}; overlays.set(st.overlays, { now }); },

    element(id) { return st.layer?.querySelector(`.ss-el[data-id="${CSS.escape(String(id))}"]`) || null; },

    // Editor fast path: rebuild a single element in place (no full re-render, no media restart elsewhere).
    patchElement(el) {
      const old = api.element(el.id);
      if (!old) return null;
      const node = buildElement(el, ctxFor());
      old.replaceWith(node);
      return node;
    },
    // Even faster: only geometry changed (drag/resize/rotate preview).
    placeElement(el) { const n = api.element(el.id); if (n) placeElement(n, el); return n; },

    // Convert client (screen) coordinates to stage pixels.
    toStage(clientX, clientY) {
      const r = root.getBoundingClientRect();
      return { x: (clientX - r.left - st.ox) / st.scale, y: (clientY - r.top - st.oy) / st.scale };
    },

    destroy() {
      ro.disconnect();
      clearInterval(st.liveTimer);
      overlays.destroy();
      unsub();
      root.querySelectorAll('video, audio').forEach((m) => m.pause());
      root.remove();
    },
  };

  // Templates/graphics/text styles resolve from the catalogue; if the first render beat it, redraw.
  const unsub = onCatalog(() => {
    if (st.needsCatalog && st.slide) { st.canvas = null; api.render(st.slide, st.deck, { step: st.step, startedAt: st.startedAt }); }
  });

  layout();
  return api;
}

// ---- thumbnails -----------------------------------------------------------------------------------
// Static, small, no autoplay. One shared ResizeObserver keeps every thumbnail scaled to its box.
// Thumbs removed from the DOM report a zero-size entry; unobserve them so the observer doesn't keep
// every thumbnail ever drawn alive.
const thumbRO = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => {
  for (const e of entries) {
    // (Only once it was laid out at least once: a thumb not yet appended also reports zero size.)
    if (!e.target.isConnected) { if (e.target.dataset.laidOut) thumbRO.unobserve(e.target); continue; }
    const inner = e.target.firstElementChild;
    if (e.contentRect.width) e.target.dataset.laidOut = '1';
    if (inner && e.contentRect.width) inner.style.transform = `scale(${e.contentRect.width / STAGE_W})`;
  }
}) : null;

export function renderThumb(slide, deck, { width } = {}) {
  ensureFontCss();
  const box = document.createElement('div');
  box.className = 'ss-thumb';
  const stage = document.createElement('div');
  stage.className = 'ss-stage';
  applyDeckTheme(stage, deck);
  stage.appendChild(buildSlideLayer(slide, deck, { thumb: true, edit: true, live: [] }));
  box.appendChild(stage);
  if (width) stage.style.transform = `scale(${width / STAGE_W})`;
  thumbRO?.observe(box);
  return box;
}

// Theme variables and fonts may load after the first paint; callers can await this before exporting.
export function whenReady(deck) {
  return Promise.all([loadCatalog(), loadDeckFonts(deck)]);
}
