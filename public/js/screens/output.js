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
  // blackout / hold / freeze: crew and presenter (the server allows the presenter these three keys).
  const crewToggle = (key) => () => { if (sync.access !== 'public' && canNav()) sync.emit('studio:set', { key, value: !sync.state?.[key] }); };
  bindHotkeys({
    fullscreen: () => toggleFullscreen(),
    next: nav('nav:next'), prev: nav('nav:prev'), first: nav('nav:first'), last: nav('nav:last'),
    blackout: crewToggle('blackout'), hold: crewToggle('hold'), freeze: crewToggle('freeze'),
  }, { mouse: control });

  keepAwake();
  idleCursor(2000);
  mountViewerMenu(sync, renderer, { autohide: role === 'live' });
  return { sync, stage, renderer, player, slideAt };
}

// ---- end-viewer menu: download, review mode, copy link --------------------------------------------
// Only for public screens (no PIN / key). On /live (a projector) it hides with the idle cursor and
// comes back when the mouse moves.
function mountViewerMenu(sync, renderer, { autohide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = `vw-menu hidden${autohide ? ' autohide' : ''}`;
  wrap.dataset.noHotkey = '';
  wrap.innerHTML = `<button type="button" class="vw-btn" data-vw="toggle" title="Menu" aria-haspopup="true" aria-expanded="false">⋯</button>
    <div class="vw-pop hidden" role="menu">
      <a class="vw-item" data-vw="download" role="menuitem" download>⭳ Download presentation (HTML)</a>
      <button type="button" class="vw-item" data-vw="review" role="menuitem">▶ Review slides</button>
      <button type="button" class="vw-item" data-vw="copy" role="menuitem">🔗 Copy link</button>
    </div>`;
  document.body.appendChild(wrap);
  const pop = wrap.querySelector('.vw-pop');
  const dl = wrap.querySelector('[data-vw=download]');
  dl.href = `/api/decks/${encodeURIComponent(sync.token)}/public/html`;
  const setOpen = (on) => { wrap.classList.toggle('open', on); pop.classList.toggle('hidden', !on); wrap.querySelector('[data-vw=toggle]').setAttribute('aria-expanded', String(on)); };
  const refresh = () => {
    wrap.classList.toggle('hidden', !sync.ready || sync.access !== 'public');
    dl.classList.toggle('hidden', sync.deck?.settings?.publicDownload === false);
  };
  sync.on('joined', refresh);
  sync.on('deck', refresh);
  refresh();
  wrap.addEventListener('click', async (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-vw]');
    if (!b) return;
    const act = b.dataset.vw;
    if (act === 'toggle') return setOpen(pop.classList.contains('hidden'));
    setOpen(false);
    if (act === 'review') openReview(sync, renderer);
    if (act === 'copy') {
      const url = `${location.origin}${location.pathname}`;
      try { await navigator.clipboard.writeText(url); toast('Link copied', 'ok', 1500); } catch { prompt('Copy this link', url); }
    }
  });
  ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((ev) => wrap.addEventListener(ev, (e) => e.stopPropagation()));
  document.addEventListener('click', () => setOpen(false));
}

// Review mode: a client-side player over the public deck (no notes, no hidden slides). Slides are
// shown fully built; autoplay advances every N seconds.
function openReview(sync, renderer) {
  if (document.querySelector('.vw-review')) return;
  const slides = (sync.deck?.slides || []).filter((s) => !s.hidden);
  if (!slides.length) { toast('No slides to review', 'error'); return; }
  const SECS = [3, 5, 8, 10, 15, 30, 60];
  let secs = 8;
  try { secs = Number(localStorage.getItem('ss_review_secs')) || 8; } catch { /* ignore */ }
  let i = Math.max(0, slides.findIndex((s) => s.id === sync.state?.program?.slideId));
  let playing = true;
  let timer = null;
  const box = document.createElement('div');
  box.className = 'vw-review';
  box.dataset.noHotkey = '';
  box.innerHTML = `<div class="vw-review-stage"></div>
    <div class="vw-review-bar">
      <button type="button" data-rv="prev" title="Previous (←)">◀</button>
      <button type="button" data-rv="play" title="Play / pause (Space)">❚❚</button>
      <button type="button" data-rv="next" title="Next (→)">▶</button>
      <span class="vw-review-count"></span>
      <label>every <select data-rv="secs">${SECS.map((s) => `<option value="${s}"${s === secs ? ' selected' : ''}>${s} s</option>`).join('')}</select></label>
      <span class="grow"></span>
      <button type="button" data-rv="close" title="Close (Esc)">✕ Close</button>
    </div>`;
  document.body.appendChild(box);
  const host = box.querySelector('.vw-review-stage');
  const stage = renderer.createStage(host, { interactive: false, fit: 'contain' });
  try { renderer.applyDeckTheme?.(host, sync.deck); } catch { /* ignore */ }
  const steps = (s) => (s.elements || []).reduce((n, el) => n + (el.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);
  const show = (n, animate = true) => {
    i = (n + slides.length) % slides.length;
    const s = slides[i];
    try { stage.render(s, sync.deck, { step: steps(s), animate, transition: animate ? (s.transition || sync.deck.settings?.transition || null) : null, startedAt: Date.now() }); } catch (e) { console.warn(e); }
    box.querySelector('.vw-review-count').textContent = `${i + 1} / ${slides.length}`;
    schedule();
  };
  const schedule = () => { clearTimeout(timer); if (playing) timer = setTimeout(() => show(i + 1), secs * 1000); };
  const setPlaying = (on) => { playing = on; box.querySelector('[data-rv=play]').textContent = on ? '❚❚' : '▶︎ Play'; schedule(); };
  const close = () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); stage.destroy?.(); box.remove(); };
  const onKey = (e) => {
    const k = e.key;
    const handled = { ArrowRight: () => show(i + 1), PageDown: () => show(i + 1), ArrowLeft: () => show(i - 1), PageUp: () => show(i - 1), ' ': () => setPlaying(!playing), Escape: close }[k];
    if (!handled || e.target.tagName === 'SELECT') return;
    e.preventDefault(); e.stopPropagation();
    handled();
  };
  window.addEventListener('keydown', onKey, true);
  box.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-rv]');
    if (!b) return;
    ({ prev: () => show(i - 1), next: () => show(i + 1), play: () => setPlaying(!playing), close })[b.dataset.rv]?.();
  });
  ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((ev) => box.addEventListener(ev, (e) => e.stopPropagation()));
  box.querySelector('[data-rv=secs]').addEventListener('change', (e) => { secs = Number(e.target.value) || 8; try { localStorage.setItem('ss_review_secs', secs); } catch { /* ignore */ } schedule(); });
  show(i, false);
}
