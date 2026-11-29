// /:token/view — optional crew monitor. Follows PREVIEW by default (?follow=program follows the
// on-air slide). Shows corner labels and the next slide. Preview slides come from the deck,
// because state.programSlide only exists for program.
import { $ , esc } from '../core/api.js';
import { startOutput } from './output.js';
import { qs, nextSlideFrom, slideIndex, visibleSlides } from './common.js';

const kind = qs.get('follow') === 'program' ? 'program' : 'preview';
const labels = $('#labels');
const flags = $('#flags');
const nextHost = $('#next .host');
let nextStage = null;
let nextKey = null;

function label(sync) {
  const s = sync.state;
  const pos = kind === 'program' ? s.program : s.preview;
  const i = pos?.temp ? -1 : slideIndex(sync.deck, pos?.slideId);
  const num = pos?.temp ? 'TEMP' : `${i + 1} / ${visibleSlides(sync.deck).length}`;
  labels.innerHTML = `<span class="badge ${kind === 'program' ? 'live' : 'preview'}">${kind === 'program' ? 'PROGRAM' : 'PREVIEW'}</span><span class="badge" style="color:#fff">${esc(num)}</span>`;
  const f = [];
  if (s.program?.temp) f.push('<span class="badge temp">TEMP ON AIR</span>');
  if (s.blackout) f.push('<span class="badge" style="background:#000;color:#fff">BLACKOUT</span>');
  if (s.freeze) f.push('<span class="badge" style="background:#2979ff;color:#fff">FROZEN</span>');
  if (s.hold) f.push('<span class="badge" style="background:#7c4dff;color:#fff">HOLD</span>');
  if (!s.onAir) f.push('<span class="badge" style="color:#aaa">OFF AIR</span>');
  flags.innerHTML = f.join('');
}

function next(sync, { renderer }) {
  const s = sync.state;
  const pos = kind === 'program' ? s.program : s.preview;
  const n = nextSlideFrom(sync.deck, pos, s);
  const key = n ? JSON.stringify(n) : '';
  if (key === nextKey) return;
  nextKey = key;
  if (!n) { nextStage?.destroy(); nextStage = null; nextHost.innerHTML = '<div class="end">END</div>'; return; }
  if (!nextStage) { nextHost.innerHTML = ''; nextStage = renderer.createStage(nextHost, { interactive: false }); renderer.applyDeckTheme?.(nextHost, sync.deck); }
  nextStage.render(n, sync.deck, { step: 0, animate: false });
}

startOutput({
  role: 'view',
  kind,
  onFrame: (sync, ctx) => { label(sync); try { next(sync, ctx); } catch (e) { console.warn(e); } },
});
