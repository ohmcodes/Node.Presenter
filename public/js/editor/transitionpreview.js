// Transition preview (Inspector → Slide / Deck → "▶ Preview"): plays a slide transition from the previous
// slide to the current one in a small stage, using the renderer's own transition support
// (Stage.render with `transition`). Hovering a transition in the list previews it; clicking picks it.
import { createStage } from '../render/renderer.js';
import { store, clone } from './state.js';
import { h, modal } from './ui.js';

export const TRANSITIONS = ['cut', 'fade', 'slide-left', 'slide-up', 'zoom', 'flip', 'blur', 'wipe', 'morph'];
const EMPTY = { id: '__empty', elements: [] };

// The slide shown before `slide` in the preview: the previous visible slide of the running order, or
// the last on-air deck slide for a temp slide, or an empty stage.
function previousOf(slide, temp) {
  const d = store.deck;
  if (temp) return d.slides.find((s) => s.id === store.live?.returnTo) || d.slides[0] || EMPTY;
  const i = d.slides.findIndex((s) => s.id === slide.id);
  for (let j = i - 1; j >= 0; j--) if (!d.slides[j].hidden) return d.slides[j];
  return EMPTY;
}

// opts.transition: the Transition to start with. opts.onPick(transition) is called when the user clicks
// a transition in the list (the caller applies it). opts.title for the modal.
export function openTransitionPreview({ transition = null, onPick = null, title = 'Transition preview' } = {}) {
  const slide = store.currentSlide();
  if (!slide) return null;
  const temp = store.temp;
  // Canvas mode zooms instead of transitioning: preview as plain slides.
  const deck = { ...store.deck, settings: { ...store.deck.settings, mode: 'slides' } };
  const from = clone(previousOf(slide, temp));
  const to = clone(slide);
  let current = transition ? { ...transition } : { ...(slide.transition || deck.settings.transition || { type: 'fade', duration: 500 }) };

  let stage = null;
  let timer = null;
  const m = modal(title, { wide: true, onClose: () => { clearTimeout(timer); stage?.destroy(); } });
  const host = h('div.preview-host.tr-preview-host');
  const label = h('b.tr-current');
  const dur = h('input', { type: 'number', min: 0, step: 50, value: current.duration ?? 500, title: 'Duration (ms)' });
  dur.style.width = '90px';
  const list = h('div.tr-list');
  m.body.append(host,
    h('div.row.tr-bar', {}, h('span.muted', { text: 'Playing:' }), label, h('div.grow'), h('label.mini', {}, 'ms', dur),
      h('button.btn', { text: '▶ Play', on: { click: () => play(current) } }),
      onPick ? h('button.btn.primary', { text: 'Use this transition', on: { click: () => { onPick({ ...current }); m.close(); } } }) : null),
    h('p.hint.muted', { text: onPick ? 'Hover a transition to preview it, click to choose it.' : 'Hover a transition to preview it.' }),
    list);

  stage = createStage(host, {});
  let playing = null;
  function play(tr) {
    clearTimeout(timer);
    playing = { type: tr.type, duration: Number(dur.value) >= 0 ? Number(dur.value) : (tr.duration ?? 500) };
    label.textContent = `${playing.type} · ${playing.duration} ms`;
    stage.render(from, deck, {});
    // A short hold on the "from" slide, then the transition to the current slide.
    timer = setTimeout(() => stage.render(to, deck, { transition: playing }), 350);
    list.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === current.type));
  }
  for (const t of TRANSITIONS) {
    const b = h('button.btn.tiny', { 'data-t': t, text: t });
    b.addEventListener('mouseenter', () => play({ type: t, duration: Number(dur.value) || 500 }));
    b.addEventListener('focus', () => play({ type: t, duration: Number(dur.value) || 500 }));
    b.addEventListener('click', () => {
      current = { type: t, duration: Number(dur.value) || 500 };
      if (onPick) { onPick({ ...current }); }
      play(current);
    });
    list.append(b);
  }
  dur.addEventListener('change', () => { current = { ...current, duration: Number(dur.value) || 0 }; play(current); });
  list.addEventListener('mouseleave', () => play(current));
  setTimeout(() => play(current), 60);
  return m;
}
