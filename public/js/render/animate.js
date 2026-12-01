// Click-step animations and slide transitions (Web Animations API).
//
// Steps (docs/ARCHITECTURE.md §3): the slide's animations are ordered (by `order` when present,
// otherwise element order then animation order). Each `click` animation opens a new group; `with`
// starts together with the previous animation, `after` starts when it ends. Animations before the
// first click form group 0, played on slide entry. Step n = groups 0..n have played.
//
// Rendering a step is "static state + optional animation": we can always jump to any step instantly
// (computeState), and only the forward move from n-1 → n is animated (playGroup).

const DEFAULT_MS = 600;

// Effect ids per animation kind (the editor's animation panel lists these; docs/ARCHITECTURE.md §3).
export const ANIMATION_EFFECTS = {
  entrance: ['fade', 'fly-left', 'fly-right', 'fly-up', 'fly-down', 'zoom', 'pop', 'spin', 'bounce', 'wipe', 'blur', 'typewriter',
    'slide-blur-in', 'rise', 'drop', 'flip-in', 'swing', 'rotate-in', 'letter-by-letter', 'wave'],
  emphasis: ['pulse', 'shake', 'spin', 'bounce', 'zoom', 'fade', 'blur', 'glow-pulse', 'heartbeat', 'float', 'rubber-band', 'swing', 'wave'],
  exit: ['fade', 'fly-left', 'fly-right', 'fly-up', 'fly-down', 'zoom', 'pop', 'spin', 'wipe', 'blur',
    'slide-blur-in', 'rise', 'drop', 'flip-in', 'swing', 'rotate-in', 'letter-by-letter'],
  motion: ['path'],
};
// Per-letter effects split the element's text into spans and stagger them.
const LETTER_EFFECTS = new Set(['letter-by-letter', 'wave']);

export function buildTimeline(slide) {
  const list = [];
  (slide?.elements || []).forEach((el, ei) => (el.animations || []).forEach((a, ai) => list.push({ el, a, key: ei * 1000 + ai })));
  if (list.some((x) => Number.isFinite(x.a.order))) list.sort((p, q) => (p.a.order ?? 1e9 + p.key) - (q.a.order ?? 1e9 + q.key));
  const groups = [[]];
  let prevStart = 0, prevEnd = 0;
  for (const { el, a } of list) {
    const trigger = a.trigger || 'click';
    const dur = Number(a.duration) || DEFAULT_MS;
    const delay = Number(a.delay) || 0;
    let start;
    if (trigger === 'click') { groups.push([]); start = delay; } else if (trigger === 'with') start = prevStart + delay;
    else start = prevEnd + delay;
    groups.at(-1).push({ elId: el.id, a, start, dur });
    prevStart = start;
    prevEnd = start + dur;
  }
  return { groups, steps: groups.length - 1 };
}

// Visibility / motion offset of every animated element after `step` click groups.
export function computeState(slide, timeline, step) {
  const state = new Map();
  for (const el of slide?.elements || []) {
    const first = (el.animations || []).find((a) => a.kind === 'entrance' || a.kind === 'exit');
    state.set(el.id, { visible: first?.kind !== 'entrance', dx: 0, dy: 0 });
  }
  const last = Math.min(step, timeline.groups.length - 1);
  for (let g = 0; g <= last; g++) {
    for (const { elId, a } of timeline.groups[g]) {
      const s = state.get(elId);
      if (!s) continue;
      if (a.kind === 'entrance') s.visible = true;
      else if (a.kind === 'exit') s.visible = false;
      else if (a.kind === 'motion' && Array.isArray(a.path) && a.path.length) { const p = a.path.at(-1); s.dx += Number(p[0]) || 0; s.dy += Number(p[1]) || 0; }
    }
  }
  return state;
}

const base = (s) => (s.dx || s.dy ? `translate(${s.dx}px, ${s.dy}px) ` : '');

export function applyState(root, state) {
  for (const [id, s] of state) {
    const node = root.querySelector(`.ss-el[data-id="${CSS.escape(id)}"] > .ss-anim`);
    if (!node) continue;
    node.getAnimations({ subtree: true }).forEach((an) => an.cancel());
    node.style.visibility = s.visible ? '' : 'hidden';
    node.style.transform = base(s).trim();
  }
}

// Keyframes for an entrance effect (exit uses the reverse). Fly effects are named by the direction
// of MOTION (PPTX import convention): fly-up rises from below, fly-right travels in from the left.
function entranceFrames(effect, b, textLen) {
  const T = (t) => `${b}${t}`.trim() || 'none';
  switch (effect) {
    case 'fly-left': return [{ opacity: 0, transform: T('translateX(1400px)') }, { opacity: 1, transform: T('') }];
    case 'fly-right': return [{ opacity: 0, transform: T('translateX(-1400px)') }, { opacity: 1, transform: T('') }];
    case 'fly-up': return [{ opacity: 0, transform: T('translateY(900px)') }, { opacity: 1, transform: T('') }];
    case 'fly-down': return [{ opacity: 0, transform: T('translateY(-900px)') }, { opacity: 1, transform: T('') }];
    case 'zoom': return [{ opacity: 0, transform: T('scale(.2)') }, { opacity: 1, transform: T('scale(1)') }];
    case 'pop': return [{ opacity: 0, transform: T('scale(0)') }, { opacity: 1, transform: T('scale(1.15)'), offset: 0.7 }, { opacity: 1, transform: T('scale(1)') }];
    case 'spin': return [{ opacity: 0, transform: T('rotate(-270deg) scale(.2)') }, { opacity: 1, transform: T('rotate(0) scale(1)') }];
    case 'bounce': return [{ opacity: 0, transform: T('translateY(-700px)') }, { opacity: 1, transform: T('translateY(0)'), offset: 0.5 }, { transform: T('translateY(-90px)'), offset: 0.68 }, { transform: T('translateY(0)'), offset: 0.84 }, { transform: T('translateY(-24px)'), offset: 0.92 }, { opacity: 1, transform: T('translateY(0)') }];
    case 'wipe': return [{ clipPath: 'inset(0 100% 0 0)', transform: T('') }, { clipPath: 'inset(0 0% 0 0)', transform: T('') }];
    case 'blur': return [{ opacity: 0, filter: 'blur(40px)', transform: T('') }, { opacity: 1, filter: 'blur(0)', transform: T('') }];
    case 'typewriter': return { frames: [{ clipPath: 'inset(0 100% 0 0)', transform: T('') }, { clipPath: 'inset(0 0% 0 0)', transform: T('') }], easing: `steps(${Math.max(4, textLen || 20)}, end)` };
    case 'slide-blur-in': return [{ opacity: 0, filter: 'blur(24px)', transform: T('translateX(-320px)') }, { opacity: 1, filter: 'blur(0)', transform: T('') }];
    case 'rise': return [{ opacity: 0, transform: T('translateY(140px)') }, { opacity: 1, transform: T('') }];
    case 'drop': return [{ opacity: 0, transform: T('translateY(-260px)') }, { opacity: 1, transform: T('translateY(18px)'), offset: 0.75 }, { opacity: 1, transform: T('') }];
    case 'flip-in': return [{ opacity: 0, transform: T('perspective(1600px) rotateX(90deg)') }, { opacity: 1, transform: T('perspective(1600px) rotateX(-12deg)'), offset: 0.7 }, { opacity: 1, transform: T('perspective(1600px) rotateX(0)') }];
    case 'swing': return { frames: [{ opacity: 0, transformOrigin: '50% 0', transform: T('rotate(-70deg)') }, { opacity: 1, transformOrigin: '50% 0', transform: T('rotate(25deg)'), offset: 0.45 }, { transformOrigin: '50% 0', transform: T('rotate(-10deg)'), offset: 0.7 }, { transformOrigin: '50% 0', transform: T('rotate(4deg)'), offset: 0.88 }, { opacity: 1, transformOrigin: '50% 0', transform: T('rotate(0)') }], easing: 'ease-out' };
    case 'rotate-in': return [{ opacity: 0, transform: T('rotate(-200deg) scale(.6)') }, { opacity: 1, transform: T('rotate(0) scale(1)') }];
    default: return [{ opacity: 0, transform: T('') }, { opacity: 1, transform: T('') }];
  }
}

function emphasisFrames(effect, b) {
  const T = (t) => `${b}${t}`.trim() || 'none';
  switch (effect) {
    case 'shake': return [0, -26, 26, -20, 20, -8, 0].map((x) => ({ transform: T(`translateX(${x}px)`) }));
    case 'spin': return [{ transform: T('rotate(0)') }, { transform: T('rotate(360deg)') }];
    case 'bounce': return [0, -70, 0, -30, 0].map((y) => ({ transform: T(`translateY(${y}px)`) }));
    case 'zoom': return [{ transform: T('scale(1)') }, { transform: T('scale(1.3)') }, { transform: T('scale(1)') }];
    case 'fade': return [{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }];
    case 'blur': return [{ filter: 'blur(0)' }, { filter: 'blur(12px)' }, { filter: 'blur(0)' }];
    case 'glow-pulse': return [{ filter: 'drop-shadow(0 0 0 transparent)' }, { filter: 'drop-shadow(0 0 28px var(--deck-accent, #00e5ff)) brightness(1.25)' }, { filter: 'drop-shadow(0 0 0 transparent)' }];
    case 'heartbeat': return [1, 1.18, 1, 1.12, 1].map((k, i) => ({ transform: T(`scale(${k})`), offset: [0, 0.14, 0.28, 0.42, 1][i] }));
    case 'float': return [0, -28, 0, -14, 0].map((y) => ({ transform: T(`translateY(${y}px)`) }));
    case 'rubber-band': return [[1, 1], [1.25, 0.75], [0.75, 1.25], [1.15, 0.85], [0.95, 1.05], [1.05, 0.95], [1, 1]].map(([x, y], i) => ({ transform: T(`scale(${x}, ${y})`), offset: [0, 0.3, 0.4, 0.5, 0.65, 0.75, 1][i] }));
    case 'swing': return [0, 15, -10, 5, -5, 0].map((r) => ({ transformOrigin: '50% 0', transform: T(`rotate(${r}deg)`) }));
    default: return [{ transform: T('scale(1)') }, { transform: T('scale(1.14)') }, { transform: T('scale(1)') }];
  }
}

function framesFor(a, s, textLen) {
  const b = base(s);
  if (a.kind === 'motion') {
    const pts = Array.isArray(a.path) && a.path.length ? a.path : [[200, 0]];
    return { frames: [{ transform: b.trim() || 'none' }, ...pts.map(([x, y]) => ({ transform: `translate(${s.dx + Number(x)}px, ${s.dy + Number(y)}px)` }))], easing: 'ease-in-out' };
  }
  if (a.kind === 'emphasis') return { frames: emphasisFrames(a.effect, b), easing: 'ease-in-out' };
  // An exit keeps the direction of motion, so it reverses the opposite entrance (fly-left exits leftwards).
  const OPP = { 'fly-left': 'fly-right', 'fly-right': 'fly-left', 'fly-up': 'fly-down', 'fly-down': 'fly-up' };
  const e = entranceFrames(a.kind === 'exit' ? (OPP[a.effect] || a.effect) : a.effect, b, textLen);
  const frames = Array.isArray(e) ? e : e.frames;
  const easing = Array.isArray(e) ? 'cubic-bezier(.2,.8,.2,1)' : e.easing;
  if (a.kind === 'exit') return { frames: [...frames].reverse().map((f, i, arr) => ({ ...f, offset: f.offset != null ? 1 - f.offset : (arr.length > 1 ? i / (arr.length - 1) : 0) })), easing: easing.startsWith('steps') ? easing : 'cubic-bezier(.6,0,.8,.2)' };
  return { frames, easing };
}

// Split the text of an element into one inline-block span per character (whitespace stays text), so
// per-letter effects can stagger them. Idempotent; returns the spans ([] when there is no plain text).
function splitLetters(node) {
  const body = node.querySelector('.ss-text-body');
  if (!body || body.querySelector('svg')) return [];
  if (body.dataset.split) return [...body.querySelectorAll('.ss-ch')];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    const frag = document.createDocumentFragment();
    for (const ch of Array.from(t.data)) {
      if (/\s/.test(ch)) { frag.append(ch); continue; }
      const sp = document.createElement('span');
      sp.className = 'ss-ch';
      sp.textContent = ch;
      frag.append(sp);
    }
    t.replaceWith(frag);
  }
  body.dataset.split = '1';
  return [...body.querySelectorAll('.ss-ch')];
}

// Per-letter animations for one timeline item. Returns the Animation objects (empty → caller falls back).
function playLetters(node, it) {
  const spans = splitLetters(node);
  if (!spans.length) return [];
  const n = spans.length;
  const per = Math.min(500, Math.max(120, it.dur * 0.5));
  const stagger = n > 1 ? Math.max(0, (it.dur - per) / (n - 1)) : 0;
  let frames;
  if (it.a.effect === 'wave') {
    frames = it.a.kind === 'emphasis'
      ? [{ transform: 'translateY(0)' }, { transform: 'translateY(-.35em)', offset: 0.4 }, { transform: 'translateY(0)' }]
      : [{ opacity: 0, transform: 'translateY(.6em)' }, { opacity: 1, transform: 'translateY(-.15em)', offset: 0.6 }, { opacity: 1, transform: 'translateY(0)' }];
  } else {
    frames = [{ opacity: 0, transform: 'translateY(.25em) scale(.9)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }];
  }
  if (it.a.kind === 'exit') frames = [...frames].reverse().map((f, i, arr) => ({ ...f, offset: f.offset != null ? 1 - f.offset : i / (arr.length - 1) }));
  return spans.map((sp, i) => sp.animate(frames, { duration: per, delay: it.start + (it.a.kind === 'exit' ? (n - 1 - i) : i) * stagger, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }));
}

// Play click group `g` starting from the state of step g-1. Resolves when every animation finished.
export function playGroup(root, slide, timeline, g, { onElementVisible } = {}) {
  const items = timeline.groups[g] || [];
  const before = computeState(slide, timeline, g - 1);
  applyState(root, before);
  const running = new Map(before); // track offsets as motions chain within the group
  const anims = [];
  for (const it of items) {
    const node = root.querySelector(`.ss-el[data-id="${CSS.escape(it.elId)}"] > .ss-anim`);
    if (!node) continue;
    const s = { ...(running.get(it.elId) || { visible: true, dx: 0, dy: 0 }) };
    const { frames, easing } = framesFor(it.a, s, node.textContent.length);
    if (it.a.kind === 'entrance') { node.style.visibility = ''; onElementVisible?.(node); }
    if (it.a.kind === 'motion') { const p = it.a.path?.at(-1) || [200, 0]; running.set(it.elId, { ...s, dx: s.dx + Number(p[0]), dy: s.dy + Number(p[1]) }); }
    try {
      const letters = LETTER_EFFECTS.has(it.a.effect) && it.a.kind !== 'motion' ? playLetters(node, it) : [];
      if (letters.length) anims.push(...letters);
      else anims.push(node.animate(frames, { duration: it.dur, delay: it.start, easing, fill: 'both' }));
    } catch (e) { console.warn('animation failed', e); }
  }
  return Promise.all(anims.map((an) => an.finished.catch(() => null)));
}

// ---- slide transitions -----------------------------------------------------------------------------
const W = 1920, H = 1080;
const P = 'perspective(2600px) ';

export function transitionFrames(type) {
  switch (type) {
    case 'fade': return { out: [{ opacity: 1 }, { opacity: 0 }], in: [{ opacity: 0 }, { opacity: 1 }] };
    case 'slide-left': return { out: [{ transform: 'translateX(0)' }, { transform: `translateX(${-W}px)` }], in: [{ transform: `translateX(${W}px)` }, { transform: 'translateX(0)' }] };
    case 'slide-up': return { out: [{ transform: 'translateY(0)' }, { transform: `translateY(${-H}px)` }], in: [{ transform: `translateY(${H}px)` }, { transform: 'translateY(0)' }] };
    case 'zoom': return { out: [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.6)', opacity: 0 }], in: [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }] };
    case 'flip': return {
      out: [{ transform: `${P}rotateY(0)`, opacity: 1 }, { transform: `${P}rotateY(90deg)`, opacity: 1, offset: 0.5 }, { transform: `${P}rotateY(90deg)`, opacity: 0 }],
      in: [{ transform: `${P}rotateY(-90deg)`, opacity: 0 }, { transform: `${P}rotateY(-90deg)`, opacity: 0, offset: 0.5 }, { transform: `${P}rotateY(-90deg)`, opacity: 1, offset: 0.501 }, { transform: `${P}rotateY(0)`, opacity: 1 }],
    };
    case 'blur': return { out: [{ filter: 'blur(0)', opacity: 1 }, { filter: 'blur(30px)', opacity: 0 }], in: [{ filter: 'blur(30px)', opacity: 0 }, { filter: 'blur(0)', opacity: 1 }] };
    case 'wipe': return { out: [{ opacity: 1 }, { opacity: 1 }], in: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }] };
    default: return null;
  }
}

// Animate from oldLayer to newLayer (both absolutely stacked in the same parent). Resolves when done.
export function runTransition(oldLayer, newLayer, tr) {
  const type = tr?.type || 'cut';
  const duration = Math.max(0, Number(tr?.duration ?? 500));
  if (!oldLayer || type === 'cut' || duration === 0) return Promise.resolve();
  if (type === 'morph') return morph(oldLayer, newLayer, duration);
  const f = transitionFrames(type) || transitionFrames('fade');
  const opts = { duration, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' };
  const a = oldLayer.animate(f.out, opts);
  const b = newLayer.animate(f.in, opts);
  return Promise.all([a.finished, b.finished]).catch(() => null).then(() => { b.cancel(); });
}

// "Morph-ish": elements present on both slides (same id, or same type + text) glide from their old box
// to the new one; everything else cross-fades.
function morph(oldLayer, newLayer, duration) {
  const opts = { duration, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'both' };
  const oldEls = [...oldLayer.querySelectorAll(':scope .ss-el')];
  const key = (n) => `${n.className}|${n.textContent.trim().slice(0, 80)}`;
  const byId = new Map(oldEls.map((n) => [n.dataset.id, n]));
  const byKey = new Map(oldEls.map((n) => [key(n), n]));
  const used = new Set();
  const anims = [];
  for (const n of newLayer.querySelectorAll(':scope .ss-el')) {
    const o = byId.get(n.dataset.id) || byKey.get(key(n));
    if (!o || used.has(o)) { anims.push(n.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: Number(n.style.opacity || 1) }], opts)); continue; }
    used.add(o);
    o.style.visibility = 'hidden';
    const box = (e) => ({ x: parseFloat(e.style.left), y: parseFloat(e.style.top), w: parseFloat(e.style.width), h: parseFloat(e.style.height), t: e.style.transform || '' });
    const a = box(o), b = box(n);
    // Centre-origin so rotated elements end exactly on their static transform.
    const dx = (a.x + a.w / 2) - (b.x + b.w / 2), dy = (a.y + a.h / 2) - (b.y + b.h / 2), sx = a.w / (b.w || 1), sy = a.h / (b.h || 1);
    anims.push(n.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy}) ${a.t}` }, { transform: `translate(0px, 0px) scale(1, 1) ${b.t}` }], opts));
  }
  anims.push(oldLayer.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: duration * 0.6 }));
  const bgNew = newLayer.querySelector(':scope > .ss-bg');
  if (bgNew) anims.push(bgNew.animate([{ opacity: 0 }, { opacity: 1 }], opts));
  return Promise.all(anims.map((x) => x.finished.catch(() => null))).then(() => anims.forEach((x) => x.cancel()));
}
