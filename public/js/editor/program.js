// Always-visible PROGRAM mini monitor in the editor top bar: renders state.programSlide with the shared
// renderer so crew see what is live while editing. The tally lights up when the slide being edited is
// the one on air (edits then reach the projector, unless the studio holds edits).
import { createStage } from '../render/renderer.js';
import { store } from './state.js';

export function mountProgramMonitor(box, tallyEl) {
  const host = box.querySelector('.pgm-stage');
  const stage = createStage(host, { interactive: false });
  let lastKey = '';

  function update() {
    const s = store.live;
    if (!s || !store.deck) return;
    const slide = s.programSlide || { id: '__empty', elements: [] };
    // Re-render only when the on-air content changes (state events arrive for every studio action).
    const key = `${slide.id}|${s.program?.step}|${JSON.stringify(slide).length}|${store.deck.settings.theme}|${store.deck.settings.accent}|${s.programSince}`;
    if (key !== lastKey) {
      const sameSlide = lastKey.split('|')[0] === slide.id;
      lastKey = key;
      // Live countdowns count from when the slide went on air (server time → local clock).
      const startedAt = store.sync?.toLocalTime?.(s.programSince) ?? null;
      if (sameSlide) stage.render(slide, store.deck, { step: s.program?.step || 0, startedAt });
      else stage.render(slide, store.deck, { step: s.program?.step || 0, transition: { type: 'fade', duration: 250 }, startedAt });
    }
    stage.setBlackout(!!s.blackout);
    stage.setHold(!!s.hold, store.deck);
    stage.setOverlays(s.overlays, { now: () => store.sync.serverNow() });
    box.classList.toggle('off-air', s.onAir === false);
    const onAir = store.isOnAir();
    tallyEl.classList.toggle('hidden', !onAir);
    box.classList.toggle('tally', onAir);
    box.title = `Program${s.program?.temp ? ' (temp slide)' : ''} · step ${s.program?.step || 0}${s.blackout ? ' · BLACKOUT' : ''}${s.hold ? ' · HOLD' : ''}`;
  }

  store.on('live', update);
  store.on('select', update);
  store.on('deck', () => { lastKey = ''; update(); });
  return { update, stage };
}
