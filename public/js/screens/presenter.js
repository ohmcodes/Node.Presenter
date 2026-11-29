// /:token/presenter — presenter console (PIN or edit key). Current + next slide, notes, timer,
// clock, crew messages, big Prev/Next, swipe, hotkeys and a jump-to-slide grid.
import { toggleMode, loadTheme } from '../core/theme.js';
import { connect, slideAt, tokenFromPath } from '../core/sync.js';
import { bindHotkeys, toggleFullscreen } from '../core/hotkeys.js';
import { api, toast, $, esc } from '../core/api.js';
import {
  loadRenderer, createPlayer, nextSlideFrom, slideIndex, slideSteps, visibleSlides, tempReturnNumber,
  fmtDuration, timerElapsed, notesHtml, keepAwake, preloadSlide,
} from './common.js';

const token = tokenFromPath();
const renderer = await loadRenderer();
const curHost = $('#cur');
const nxtHost = $('#nxt');
const curStage = renderer.createStage(curHost, { interactive: false });
const player = createPlayer(curStage, curHost, renderer, { kind: 'program', mirror: false });
let nxtStage = null;
let nxtKey = null;

const sync = connect({ role: 'presenter', name: 'Presenter' });

// ---------- render ----------
function draw() {
  const { deck, state } = sync;
  if (!state || !deck) return;
  player.update(deck, state, sync.serverNow());
  const pos = state.program;
  const slide = state.programSlide || slideAt(deck, pos);

  // counter
  const total = visibleSlides(deck).length;
  const steps = slideSteps(slide);
  const stepTxt = steps ? ` · ${pos.step}/${steps}` : '';
  $('#counter').textContent = pos.temp ? 'TEMP' : `${slideIndex(deck, pos.slideId) + 1} / ${total}${stepTxt}`;

  // badges
  const b = [];
  if (pos.temp) { const n = tempReturnNumber(deck, state); b.push(`<span class="badge temp">TEMP SLIDE ON AIR${n ? ` · Next → ${n}` : ''}</span>`); }
  if (state.blackout) b.push('<span class="badge blackout">BLACKOUT</span>');
  if (state.freeze) b.push('<span class="badge" style="background:#2979ff;color:#fff">FROZEN</span>');
  if (state.hold) b.push('<span class="badge" style="background:#7c4dff;color:#fff">HOLD</span>');
  if (!state.onAir) b.push('<span class="badge">OFF AIR</span>');
  $('#badges').innerHTML = b.join('');

  // notes
  const html = notesHtml(slide?.notes);
  if ($('#notes').dataset.src !== html) { $('#notes').innerHTML = html; $('#notes').dataset.src = html; $('#notes').scrollTop = 0; }

  // next slide (deck slide a Next would land on; steps on the current slide come first)
  const n = nextSlideFrom(deck, pos, state);
  const key = n ? JSON.stringify(n) : '';
  if (key !== nxtKey) {
    nxtKey = key;
    if (!n) { nxtStage?.destroy(); nxtStage = null; nxtHost.innerHTML = '<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--muted);font:600 14px var(--font-display)">END OF DECK</div>'; }
    else {
      if (!nxtStage) { nxtHost.innerHTML = ''; nxtStage = renderer.createStage(nxtHost, { interactive: false }); }
      renderer.applyDeckTheme?.(nxtHost, deck);
      nxtStage.render(n, deck, { step: 0, animate: false });
      preloadSlide(n, deck);
    }
  }
  $('#next').disabled = false;

  // message
  const m = state.message;
  const dismissed = sessionStorage.getItem(`ss_msg_${token}`);
  const show = m && String(m.at) !== dismissed;
  $('#banner').classList.toggle('hidden', !show);
  if (show && $('#msg').textContent !== m.text) { $('#msg').textContent = m.text; try { navigator.vibrate?.(200); } catch { /* ignore */ } }

  drawTimer();
}

function drawTimer() {
  const t = sync.state?.timer;
  $('#timer').textContent = fmtDuration(timerElapsed(t, sync.serverNow()));
  $('#timer').classList.toggle('running', !!t?.running);
  $('#tStart').textContent = t?.running ? '❚❚' : '▶';
}

setInterval(() => {
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  drawTimer();
}, 500);

sync.on('state', draw);
sync.on('deck', draw);
sync.on('connection', (ok) => { $('#conn').className = `dot ${ok ? 'ok' : 'bad'}`; });
sync.on('joined', () => $('#pinScreen').classList.add('hidden'));
sync.on('denied', (a) => {
  if (a?.needPin || a?.needKey) { $('#pinScreen').classList.remove('hidden'); setTimeout(() => $('#pin').focus(), 50); }
  else toast(a?.error || 'Could not join', 'error', 6000);
});

// ---------- actions ----------
const act = (ev, payload) => async () => {
  const r = await sync.emit(ev, payload);
  if (!r?.ok) toast(r?.error || 'Failed', 'error');
};
const next = act('nav:next');
const prev = act('nav:prev');
$('#next').addEventListener('click', next);
$('#prev').addEventListener('click', prev);
$('#tStart').addEventListener('click', () => sync.emit('timer', { action: sync.state?.timer?.running ? 'pause' : 'start' }));
$('#tReset').addEventListener('click', () => sync.emit('timer', { action: 'reset' }));
$('#dismiss').addEventListener('click', () => { if (sync.state?.message) sessionStorage.setItem(`ss_msg_${token}`, String(sync.state.message.at)); draw(); });
$('#mode').textContent = loadTheme().mode === 'light' ? '☾' : '☀';
$('#mode').addEventListener('click', () => { const t = toggleMode(); $('#mode').textContent = t.mode === 'light' ? '☾' : '☀'; });

bindHotkeys({ next, prev, first: act('nav:first'), last: act('nav:last'), fullscreen: () => toggleFullscreen() }, { mouse: false });

// notes font size
const NS = 'ss_notes_size';
let size = Number(localStorage.getItem(NS)) || 22;
const setSize = (v) => { size = Math.max(12, Math.min(56, v)); document.documentElement.style.setProperty('--notes-size', `${size}px`); try { localStorage.setItem(NS, size); } catch { /* ignore */ } };
setSize(size);
$('#fMinus').addEventListener('click', () => setSize(size - 2));
$('#fPlus').addEventListener('click', () => setSize(size + 2));

// swipe on the slide area: left = next, right = prev
let touch = null;
$('#main').addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY, at: Date.now() }; }, { passive: true });
$('#main').addEventListener('touchend', (e) => {
  if (!touch || e.target.closest('.pc-notes')) { touch = null; return; }
  const t = e.changedTouches[0];
  const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - touch.at < 800) (dx < 0 ? next : prev)();
  touch = null;
}, { passive: true });

// ---------- jump grid ----------
$('#jump').addEventListener('click', () => {
  const { deck, state } = sync;
  if (!deck) return;
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  const thumbs = (list, temp) => list.map((s, i) => `<button data-id="${esc(s.id)}" data-temp="${temp ? 1 : 0}" class="${state?.program.slideId === s.id && !!state.program.temp === temp ? 'cur' : ''}"><div class="thumb-box" data-thumb="${i}"></div><span class="n">${temp ? 'Temp' : i + 1}. ${esc(s.title || 'Untitled')}</span></button>`).join('');
  const vis = visibleSlides(deck);
  back.innerHTML = `<div class="modal glass" style="width:min(960px,100%)"><div class="row"><h2 class="grow">Jump to slide</h2><button class="btn icon" data-close>✕</button></div>
    <div class="jump-grid" data-list="deck">${thumbs(vis, false)}</div>
    ${deck.tempSlides?.length ? `<h3 style="font-size:13px;margin:18px 0 8px" class="muted">TEMP SLIDES</h3><div class="jump-grid" data-list="temp">${thumbs(deck.tempSlides, true)}</div>` : ''}</div>`;
  document.body.appendChild(back);
  const fill = (sel, list) => back.querySelectorAll(`[data-list=${sel}] [data-thumb]`).forEach((box) => { try { box.appendChild(renderer.renderThumb(list[box.dataset.thumb], deck)); } catch (e) { console.warn(e); } });
  fill('deck', vis);
  fill('temp', deck.tempSlides || []);
  back.addEventListener('click', async (e) => {
    if (e.target === back || e.target.closest('[data-close]')) return back.remove();
    const btn = e.target.closest('button[data-id]');
    if (!btn) return;
    back.remove();
    const r = await sync.emit('nav:goto', { slideId: btn.dataset.id, temp: btn.dataset.temp === '1' });
    if (!r?.ok) toast(r?.error || 'Failed', 'error');
  });
});

// ---------- PIN ----------
$('#pinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('#pin').value.trim();
  $('#pinErr').textContent = '';
  try {
    await api(`/api/decks/${token}/pin`, { method: 'POST', body: { pin }, headers: { 'x-pin': pin } });
    sync.setCreds({ pin });
  } catch (err) { $('#pinErr').textContent = err.status === 403 ? 'Wrong PIN' : err.message; }
});

keepAwake();
