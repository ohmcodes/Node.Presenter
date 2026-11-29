// Shared bootstrap for the full-screen outputs: /live (program) and /view (preview or program).
// Display-only by default. ?control=1 enables click/keyboard navigation; crew/presenter cookies also
// enable keyboard navigation. ?debug=1 shows a tiny connection dot.
import '../core/theme.js';
import { connect, slideAt } from '../core/sync.js';
import { bindHotkeys, toggleFullscreen } from '../core/hotkeys.js';
import { toast, $ } from '../core/api.js';
import { loadRenderer, createPlayer, preloadSlide, nextSlideFrom, keepAwake, idleCursor, qs } from './common.js';

export async function startOutput({ role, kind = 'program', onFrame = null } = {}) {
  const control = qs.get('control') === '1';
  const debug = qs.get('debug') === '1';
  const host = $('#stage');
  const renderer = await loadRenderer();
  const stage = renderer.createStage(host, { interactive: false, fit: 'contain' });
  const player = createPlayer(stage, host, renderer, { kind });
  const sync = connect({ role, name: role === 'live' ? 'Projector' : 'Crew monitor' });

  // ---- render loop: driven by state/deck events; last frame stays on disconnect --------------
  const draw = () => {
    if (!sync.state) return;
    player.update(sync.deck, sync.state, sync.serverNow());
    const pos = kind === 'program' ? sync.state.program : sync.state.preview;
    preloadSlide(nextSlideFrom(sync.deck, pos, sync.state), sync.deck);
    onFrame?.(sync, { renderer, kind });
  };
  sync.on('state', draw);
  sync.on('deck', draw);
  sync.on('denied', (a) => { if (a?.error) toast(a.error, 'error', 6000); });
  setInterval(() => player.tick(sync.serverNow()), 1000);

  // ---- connection dot (debug only) ----------------------------------------------------------
  const dot = $('#dot');
  if (debug) { dot.classList.remove('hidden'); sync.on('connection', (ok) => dot.classList.toggle('bad', !ok)); }

  // ---- fullscreen hint ----------------------------------------------------------------------
  const hint = $('#hint');
  const fsSupported = !!document.documentElement.requestFullscreen;
  hint.addEventListener('click', () => { if (fsSupported) toggleFullscreen(); else hint.classList.add('hidden'); });
  document.addEventListener('fullscreenchange', () => document.body.classList.toggle('fs', !!document.fullscreenElement));

  // ---- hotkeys --------------------------------------------------------------------------------
  const canNav = () => control || sync.access !== 'public';
  const nav = (ev) => async () => {
    if (!canNav()) return;
    const r = await sync.emit(ev);
    if (!r?.ok && control) toast(r?.error === 'not allowed' ? 'Navigation needs the presenter PIN or edit key.' : (r?.error || 'Failed'), 'error');
  };
  const crewToggle = (key) => () => { if (sync.access === 'crew' && canNav()) sync.emit('studio:set', { key, value: !sync.state?.[key] }); };
  bindHotkeys({
    fullscreen: () => toggleFullscreen(),
    next: nav('nav:next'), prev: nav('nav:prev'), first: nav('nav:first'), last: nav('nav:last'),
    blackout: crewToggle('blackout'), hold: crewToggle('hold'), freeze: crewToggle('freeze'),
  }, { mouse: control });

  keepAwake();
  idleCursor(2000);
  return { sync, stage, renderer, player, slideAt };
}
