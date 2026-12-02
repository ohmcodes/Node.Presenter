// /:token/presenter — presenter console (PIN or edit key). Current + next slide, notes (per click step
// when the slide uses step notes), timer (elapsed or countdown to a shared target), clock, a message
// drawer (history, recipient picker, quick messages), screen toggles (blackout / freeze / hold),
// layout presets, big Prev/Next, touch gestures, hotkeys and a jump-to-slide grid.
import { toggleMode, loadTheme } from '../core/theme.js';
import { connect, slideAt, tokenFromPath } from '../core/sync.js';
import { bindHotkeys, toggleFullscreen, bindTouch, gestureFeedback } from '../core/hotkeys.js';
import { api, toast, $, esc } from '../core/api.js';
import {
  loadRenderer, createPlayer, nextSlideFrom, slideIndex, slideSteps, visibleSlides, tempReturnNumber,
  timerView, timerTargetOptions, pickTimerTarget, beep, notesHtml, keepAwake, preloadSlide, stepNotesView, plainText,
} from './common.js';
import { mountAnnotator, annotKeyFor } from './annotate.js';
import { mountQuickList } from './quickMessages.js';
import { mountTouchSettings } from '../studio/hotkey-settings.js';
import { rememberRecent } from '../editor/recent.js';
import {
  isMine, unreadCount, recipientOptions, toLabel, fromLabel, legacyMessage, sameAlert, byName,
} from './messages.js';

const token = tokenFromPath();
const renderer = await loadRenderer();
const curHost = $('#cur');
const nxtHost = $('#nxt');
const curStage = renderer.createStage(curHost, { interactive: false });
// The ON AIR monitor mirrors /live: overlays (state.overlays, never previewOverlays), blackout, hold and freeze.
const player = createPlayer(curStage, curHost, renderer, { kind: 'program' });
let nxtStage = null;
let nxtKey = null;
const MUTE_KEY = 'ss_presenter_mute';
const muted = () => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } };

const sync = connect({ role: 'presenter', name: 'Presenter' });

// Annotation layer on the ON AIR monitor (private to this console; one drawing per slide + step).
const annot = mountAnnotator(curHost.parentElement, {
  onActive: (on) => { $('#annot').classList.toggle('on', on); $('#annot').setAttribute('aria-pressed', String(on)); },
  onChange: () => pushAnnot(),
});
let annotKey = null;

// Share the drawing with the projector / crew screens (state.annotation). Off by default each visit.
let annotShared = false;
let annotTimer = null;
function pushAnnot(now = false) {
  clearTimeout(annotTimer);
  const send = () => {
    annotTimer = null;
    if (!annotShared && !annotSent) return;
    annotSent = annotShared;
    sync.emit('annot:set', { key: annotKey, shared: annotShared, items: annotShared ? annot.items() : [] }).then((r) => { if (!r?.ok && r?.error !== 'timeout') toast(r?.error || 'Could not share the drawing', 'error'); });
  };
  if (now) send(); else annotTimer = setTimeout(send, 80); // coalesce a stroke's updates
}
let annotSent = false; // something is currently shown on the screens
function drawAnnotShare() {
  const b = $('#annotShare');
  b.classList.toggle('on', annotShared);
  b.setAttribute('aria-pressed', String(annotShared));
  b.title = annotShared ? 'Your drawing is shown on the projector and crew screens (click to hide)' : 'Show your drawing on the projector and crew screens: off';
}
$('#annotShare').addEventListener('click', () => { annotShared = !annotShared; drawAnnotShare(); pushAnnot(true); toast(annotShared ? 'Drawing is shown on the projector' : 'Drawing hidden from the projector', 'ok', 1400); });

// ---------- render ----------
function draw() {
  const { deck, state } = sync;
  if (!state || !deck) return;
  player.update(deck, state, sync.serverNow());
  const pos = state.program;
  const slide = state.programSlide || slideAt(deck, pos);
  const ak = annotKeyFor(pos);
  if (ak !== annotKey) { annotKey = ak; annot.setKey(ak); if (annotShared) pushAnnot(true); } // the server cleared the old step's drawing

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

  // notes: whole-slide notes, or (notesMode 'steps') the note of the current click step with the
  // whole-slide notes collapsed beneath.
  const nv = stepNotesView(slide, pos.step || 0);
  const html = nv.steps
    ? `<div class="pc-step-label">Step ${nv.step} / ${nv.total}${nv.fallback ? ' · slide notes' : ''}</div><div class="pc-step-note">${notesHtml(nv.text)}</div>`
      + (!nv.fallback && nv.slideNotes ? `<details class="pc-slide-notes"><summary>Whole-slide notes</summary><div>${notesHtml(nv.slideNotes)}</div></details>` : '')
    : notesHtml(nv.text);
  const notesEl = $('#notes');
  if (notesEl.dataset.src !== html) {
    const open = notesEl.querySelector('details')?.open;
    notesEl.innerHTML = html; notesEl.dataset.src = html; notesEl.scrollTop = 0;
    if (open && notesEl.querySelector('details')) notesEl.querySelector('details').open = true;
  }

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
    // first step note of the next slide, as a caption on the NEXT monitor
    const first = n?.notesMode === 'steps' && Array.isArray(n.stepNotes) ? plainText(n.stepNotes[0]) : '';
    $('#nxtNote').textContent = first;
    $('#nxtNote').classList.toggle('hidden', !first);
  }
  $('#next').disabled = false;

  // crew message on state (legacy path, also set by msg:send to presenter/all)
  const m = state.message;
  const sk = m ? `s:${m.at}` : '';
  if (sk !== stateMsgKey) {
    stateMsgKey = sk;
    if (m) {
      if (!sync.msgSupported) logLegacy(legacyMessage(m, 'crew'));
      if (sessionStorage.getItem(`ss_msg_${token}`) !== String(m.at)) alertMessage({ text: m.text, from: byName(m.by), source: 'state' });
    } else if (banner?.source === 'state') hideBanner();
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

  drawLastCrew();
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
sync.on('joined', () => { try { rememberRecent({ token, title: sync.deck?.title, role: 'presenter' }); } catch { /* ignore */ } });
sync.on('connection', (ok) => { $('#conn').className = `dot ${ok ? 'ok' : 'bad'}`; });
sync.on('joined', () => { $('#pinScreen').classList.add('hidden'); drawMessages(); });
sync.on('denied', (a) => {
  if (a?.blocked) return; // the kicked screen (sync.js) says it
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
$('#mode').textContent = loadTheme().mode === 'light' ? '☾' : '☀';
$('#mode').addEventListener('click', () => { const t = toggleMode(); $('#mode').textContent = t.mode === 'light' ? '☾' : '☀'; });

const handlers = {
  next, prev, first: act('nav:first'), last: act('nav:last'), fullscreen: () => toggleFullscreen(),
  blackout: () => toggle('blackout'), freeze: () => toggle('freeze'), hold: () => toggle('hold'),
};
bindHotkeys(handlers, { mouse: false });
$('#annot').addEventListener('click', () => annot.toggle());
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyD' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  e.preventDefault(); annot.toggle();
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'KeyM' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  e.preventDefault(); setDrawer(!drawerOpen);
});

// ---------- touch gestures on the monitors (notes keep normal scrolling) ----------
for (const el of document.querySelectorAll('.pc-cur, .pc-next')) bindTouch(handlers, { target: el, onFire: gestureFeedback });
$('#touchCfg').addEventListener('click', () => {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = '<div class="modal glass tc-modal"><div class="row"><h2 class="grow">Touch gestures</h2><button class="btn icon" data-close aria-label="Close">✕</button></div><div class="tc-settings"></div></div>';
  document.body.appendChild(back);
  mountTouchSettings(back.querySelector('.tc-settings'));
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) back.remove(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') back.remove(); });
});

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

// ---------- messages: banner, drawer with history, recipient picker, quick messages ----------
// With a server that speaks msg:send (join ack carries `messages`) the log comes from the server.
// Otherwise the drawer keeps a local log of state.message changes and what this console sent, and
// sending falls back to the old message:crew (whole crew only).
const READ_KEY = `ss_msg_read_${token}`;
const CREW_DEFAULTS = ['Running late', 'Mic issue', 'Need water', 'Skip to Q&A', 'Slide is wrong', 'Ready'];
let banner = null;          // { text, source, at }
let stateMsgKey = null;
let drawerOpen = false;
let localLog = [];
const myIds = new Set();
let lastRead = (() => { try { return Number(localStorage.getItem(READ_KEY)) || 0; } catch { return 0; } })();
const me = () => ({ socketId: sync.socket.id, ids: myIds });
const allMessages = () => (sync.msgSupported ? sync.messages : localLog);

function logLegacy(m) { if (!localLog.some((x) => x.id === m.id)) { localLog = [...localLog, m].slice(-200); drawMessages(); } }

function markRead(at) {
  if (!(at > lastRead)) return;
  lastRead = at;
  try { localStorage.setItem(READ_KEY, String(at)); } catch { /* ignore */ }
}

function alertMessage({ text, from = 'crew', source = 'msg' }) {
  if (!text) return;
  if (sameAlert(banner, text)) {
    if (source === 'state') banner.source = 'state';
    else $('#msgFrom').textContent = `Message from ${from}`; // the msg event knows the sender best
    return;
  }
  banner = { text, source, at: Date.now() };
  $('#msgFrom').textContent = `Message from ${from}`;
  $('#msg').textContent = text;
  const b = $('#banner');
  b.classList.remove('hidden');
  b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); // restart the attention animation
  if (!muted()) beep();
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* ignore */ }
}
function hideBanner() { banner = null; $('#banner').classList.add('hidden'); }

$('#dismiss').addEventListener('click', () => { if (sync.state?.message) sessionStorage.setItem(`ss_msg_${token}`, String(sync.state.message.at)); hideBanner(); });
$('#bannerOpen').addEventListener('click', () => setDrawer(true));

sync.on('msg', (m) => {
  if (isMine(m, me())) { markRead(m.at); return; }
  if (drawerOpen) markRead(m.at);
  alertMessage({ text: m.text, from: fromLabel(m, me()), source: 'msg' });
});
sync.on('messages', () => drawMessages());
sync.on('presence', () => drawRecipients());

function drawMessages() {
  const list = allMessages();
  const presence = sync.presence || [];
  if (drawerOpen && list.length) markRead(Math.max(...list.map((m) => m.at || 0)));
  const n = unreadCount(list, me(), lastRead);
  $('#unread').textContent = n > 99 ? '99+' : String(n);
  $('#unread').classList.toggle('hidden', !n);
  $('#msgBtn').classList.toggle('has-unread', !!n);
  if (!drawerOpen) return;
  const el = $('#msgList');
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  el.innerHTML = list.length
    ? list.map((m) => {
      const mine = isMine(m, me());
      const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `<div class="pc-msg${mine ? ' mine' : ''}" ${!mine && m.from?.id ? `data-reply="${esc(m.from.id)}" title="Tap to reply"` : ''}>
        <div class="meta"><b>${esc(fromLabel(m, me()))}</b> → ${esc(toLabel(m.to, presence, sync.socket.id))} <span class="t">${esc(time)}</span></div>
        <div class="txt">${esc(m.text)}</div></div>`;
    }).join('')
    : `<div class="muted pc-msg-empty">No messages yet.${sync.msgSupported ? '' : ' (This server keeps no message history; only this session is shown.)'}</div>`;
  if (atBottom || el.dataset.first !== '1') { el.scrollTop = el.scrollHeight; el.dataset.first = '1'; }
}

function drawRecipients() {
  const sel = $('#msgTo');
  const cur = sel.value || 'crew';
  const opts = recipientOptions(sync.presence || [], sync.socket.id, { addressed: sync.msgSupported });
  sel.innerHTML = opts.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
  sel.value = opts.some((o) => o.value === cur) ? cur : 'crew';
}

function drawLastCrew() {
  const m = sync.state?.crewMessage;
  $('#msgLast').innerHTML = m ? `On the crew screen: <b>${esc(m.text)}</b>` : 'No message on the crew screen.';
}

function setDrawer(on) {
  drawerOpen = on;
  $('#msgDrawer').classList.toggle('hidden', !on);
  $('#msgBack').classList.toggle('hidden', !on);
  $('#msgBtn').setAttribute('aria-expanded', String(on));
  if (on) {
    $('#msgList').dataset.first = '';
    drawRecipients(); drawLastCrew(); drawMessages();
    if (sync.msgSupported) sync.loadMessages();
    if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => $('#msgText').focus(), 30);
  }
}

async function sendMessage(text, to = $('#msgTo').value || 'crew') {
  text = String(text || '').trim().slice(0, 500);
  if (!text) return false;
  if (sync.msgSupported) {
    const r = await sync.emit('msg:send', { text, to });
    if (r?.ok) {
      if (r.message?.id) { myIds.add(r.message.id); markRead(r.message.at); }
      toast(`Sent to ${toLabel(to, sync.presence || [], sync.socket.id)}`, 'ok', 1500);
      drawMessages();
      return true;
    }
    if (r?.error !== 'timeout') { toast(r?.error || 'Failed', 'error'); return false; }
  }
  // Older server: only the whole crew can be reached.
  if (to !== 'crew' && to !== 'all') { toast('This server can only message the whole crew.', 'error'); return false; }
  const r = await sync.emit('message:crew', { text });
  if (!r?.ok) { toast(r?.error || 'Failed', 'error'); return false; }
  const m = { id: `l${Date.now()}`, text, at: Date.now(), from: { id: sync.socket.id, role: 'presenter', name: 'Presenter' }, to: 'crew' };
  myIds.add(m.id); markRead(m.at); logLegacy(m);
  toast('Sent to crew', 'ok', 1500);
  return true;
}

$('#msgBtn').addEventListener('click', () => setDrawer(!drawerOpen));
$('#msgClose').addEventListener('click', () => setDrawer(false));
$('#msgBack').addEventListener('click', () => setDrawer(false));
$('#msgDrawer').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); setDrawer(false); } });
$('#msgList').addEventListener('click', (e) => {
  const id = e.target.closest('[data-reply]')?.dataset.reply;
  if (!id) return;
  const sel = $('#msgTo');
  if ([...sel.options].some((o) => o.value === id)) { sel.value = id; toast(`Replying to ${sel.selectedOptions[0].textContent}`, 'ok', 1200); }
});
mountQuickList($('#msgQuick'), { storageKey: `ss_pq_${token}`, defaults: CREW_DEFAULTS, onPick: (t) => sendMessage(t) });
const ta = $('#msgText');
const sendTyped = async () => { if (await sendMessage(ta.value)) ta.value = ''; };
ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendTyped(); } });
$('#msgSend').addEventListener('click', sendTyped);
$('#msgClear').addEventListener('click', async () => {
  const r = await sync.emit('message:crew', { text: '' });
  if (!r?.ok) toast(r?.error || 'Failed', 'error'); else toast('Cleared on the crew screen', 'ok', 1200);
});
drawRecipients();

// notes font size
const NS = 'ss_notes_size';
let size = Number(localStorage.getItem(NS)) || 22;
const setSize = (v) => { size = Math.max(12, Math.min(56, v)); document.documentElement.style.setProperty('--notes-size', `${size}px`); try { localStorage.setItem(NS, size); } catch { /* ignore */ } };
setSize(size);
$('#fMinus').addEventListener('click', () => setSize(size - 2));
$('#fPlus').addEventListener('click', () => setSize(size + 2));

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

// ---------- scripture: add a passage to the Temp bin without the editor ----------
$('#scripture').addEventListener('click', async () => {
  try {
    const { openBiblePicker } = await import('../studio/bible.js');
    openBiblePicker({ sync, deck: sync.deck, onInsert: (slides) => toast(`${slides.length} scripture slide${slides.length === 1 ? '' : 's'} added to the Temp bin. Open ▦ to show ${slides.length === 1 ? 'it' : 'them'}.`, 'ok', 3500) });
  } catch (err) { toast(`Scripture picker unavailable: ${err.message}`, 'error'); }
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
