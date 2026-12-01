// /:token/presenter — presenter console (PIN or edit key). Current + next slide, notes, timer
// (elapsed or countdown to a shared target), clock, crew messages both ways, screen toggles
// (blackout / freeze / hold), layout presets, big Prev/Next, swipe, hotkeys and a jump-to-slide grid.
import { toggleMode, loadTheme } from '../core/theme.js';
import { connect, slideAt, tokenFromPath } from '../core/sync.js';
import { bindHotkeys, toggleFullscreen } from '../core/hotkeys.js';
import { api, toast, $, esc } from '../core/api.js';
import {
  loadRenderer, createPlayer, nextSlideFrom, slideIndex, slideSteps, visibleSlides, tempReturnNumber,
  timerView, timerTargetOptions, pickTimerTarget, beep, notesHtml, keepAwake, preloadSlide,
} from './common.js';
import { mountQuickList } from './quickMessages.js';

const token = tokenFromPath();
const renderer = await loadRenderer();
const curHost = $('#cur');
const nxtHost = $('#nxt');
const curStage = renderer.createStage(curHost, { interactive: false });
// The ON AIR monitor mirrors /live: overlays, blackout, hold and freeze included.
const player = createPlayer(curStage, curHost, renderer, { kind: 'program' });
let nxtStage = null;
let nxtKey = null;
let lastMsgAt = null;
const MUTE_KEY = 'ss_presenter_mute';
const muted = () => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } };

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
  if (show && lastMsgAt !== m.at) {
    lastMsgAt = m.at;
    $('#msg').textContent = m.text;
    const b = $('#banner');
    b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); // restart the attention animation
    if (!muted()) beep();
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* ignore */ }
  }

  // screen toggles
  document.querySelectorAll('[data-toggle]').forEach((btn) => {
    const on = !!state[btn.dataset.toggle];
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  $('[data-toggle=freeze]').textContent = state.freeze ? 'Unfreeze' : 'Freeze';

  // countdown target (shared with the crew through state.timer.target)
  const tgt = state.timer?.target || 0;
  const sel = $('#tTarget');
  if (document.activeElement !== sel && sel.dataset.v !== String(tgt)) {
    sel.dataset.v = String(tgt);
    sel.innerHTML = timerTargetOptions(tgt);
    sel.value = String(tgt / 60000);
  }

  drawTimer();
}

function drawTimer() {
  const t = sync.state?.timer;
  const v = timerView(t, sync.serverNow());
  const el = $('#timer');
  el.textContent = v.text;
  el.classList.toggle('running', !!t?.running);
  el.classList.toggle('countdown', v.mode === 'countdown');
  el.classList.toggle('warn', v.warn && !v.over);
  el.classList.toggle('over', v.over);
  el.title = v.mode === 'countdown' ? (v.over ? 'Over time' : 'Time left') : 'Presentation timer (elapsed)';
  $('#tStart').textContent = t?.running ? '❚❚' : '▶';
}

setInterval(() => {
  $('#clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  drawTimer();
}, 500);
setInterval(() => player.tick(sync.serverNow()), 1000); // clock / countdown overlays on the ON AIR monitor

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
$('#tTarget').innerHTML = timerTargetOptions(0);
$('#tTarget').addEventListener('change', async (e) => {
  const cur = sync.state?.timer?.target || 0;
  const ms = pickTimerTarget(e.target, cur);
  e.target.blur();
  if (ms == null) return;
  const r = await sync.emit('timer', { action: 'target', target: ms });
  if (!r?.ok) toast(r?.error || 'Failed', 'error');
});
const toggle = (key) => act('studio:set', { key, value: !sync.state?.[key] })();
document.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => toggle(b.dataset.toggle)));
const drawMute = () => { $('#mute').textContent = muted() ? '🔕' : '🔔'; $('#mute').title = muted() ? 'Message beep is muted (click to unmute)' : 'Message beep is on (click to mute)'; };
$('#mute').addEventListener('click', () => { try { localStorage.setItem(MUTE_KEY, muted() ? '0' : '1'); } catch { /* ignore */ } drawMute(); if (!muted()) beep({ times: 1 }); });
drawMute();
$('#dismiss').addEventListener('click', () => { if (sync.state?.message) sessionStorage.setItem(`ss_msg_${token}`, String(sync.state.message.at)); draw(); });
$('#mode').textContent = loadTheme().mode === 'light' ? '☾' : '☀';
$('#mode').addEventListener('click', () => { const t = toggleMode(); $('#mode').textContent = t.mode === 'light' ? '☾' : '☀'; });

bindHotkeys({
  next, prev, first: act('nav:first'), last: act('nav:last'), fullscreen: () => toggleFullscreen(),
  blackout: () => toggle('blackout'), freeze: () => toggle('freeze'), hold: () => toggle('hold'),
}, { mouse: false });

// ---------- layout presets (CSS classes on the main grid, remembered per browser) ----------
const LAYOUT_KEY = 'ss_presenter_layout';
const LAYOUTS = ['balanced', 'notes', 'live', 'next', 'prompter'];
const setLayout = (v) => {
  const l = LAYOUTS.includes(v) ? v : 'balanced';
  LAYOUTS.forEach((x) => $('#main').classList.toggle(`lay-${x}`, x === l));
  $('#layout').value = l;
  try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* ignore */ }
};
setLayout((() => { try { return localStorage.getItem(LAYOUT_KEY); } catch { return null; } })());
$('#layout').addEventListener('change', (e) => { setLayout(e.target.value); e.target.blur(); });

// ---------- presenter → crew messages ----------
const CREW_DEFAULTS = ['Running late', 'Mic issue', 'Need water', 'Skip to Q&A', 'Slide is wrong', 'Ready'];
async function sendCrew(text) {
  const r = await sync.emit('message:crew', { text });
  if (!r?.ok) { toast(r?.error || 'Failed', 'error'); return false; }
  if (text) toast('Sent to crew', 'ok', 1500);
  return true;
}
$('#crewBtn').addEventListener('click', () => {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal glass pc-crew-modal"><div class="row"><h2 class="grow">Message the crew</h2><button class="btn icon" data-close>✕</button></div>
    <div data-quick></div>
    <textarea data-text rows="2" maxlength="500" placeholder="Type a message… (Enter sends)"></textarea>
    <div class="row"><button class="btn primary" data-send>Send</button><button class="btn ghost" data-clear>Clear on crew screen</button></div>
    <div class="muted pc-crew-last" data-last></div></div>`;
  document.body.appendChild(back);
  const close = () => back.remove();
  const last = () => { const m = sync.state?.crewMessage; back.querySelector('[data-last]').innerHTML = m ? `On the crew screen: <b>${esc(m.text)}</b>` : 'No message on the crew screen.'; };
  last();
  mountQuickList(back.querySelector('[data-quick]'), {
    storageKey: `ss_pq_${token}`, defaults: CREW_DEFAULTS,
    onPick: async (t) => { if (await sendCrew(t)) close(); },
  });
  const ta = back.querySelector('[data-text]');
  const send = async () => { const t = ta.value.trim(); if (t && await sendCrew(t)) close(); };
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  back.querySelector('[data-send]').addEventListener('click', send);
  back.querySelector('[data-clear]').addEventListener('click', async () => { await sendCrew(''); last(); });
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  setTimeout(() => ta.focus(), 30);
});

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
  if (!touch || e.target.closest('.pc-notes, button, select, a')) { touch = null; return; }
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
