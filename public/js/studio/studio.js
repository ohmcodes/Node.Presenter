// Back-crew live studio (broadcast-style Preview → Take → Program). Mounted by the editor inside #studio-root:
//   const studio = mountStudio(rootEl, sync);   // sync = the editor's connect() ctx
//   studio.destroy();
// The server is authoritative: every control sends an intent and the UI redraws from `state`.
import { loadBindings } from '../core/hotkeys.js';
import { toast, esc } from '../core/api.js';
import { slideAt } from '../core/sync.js';
import {
  loadRenderer, createPlayer, visibleSlides, slideIndex, slideSteps, tempReturnNumber, fmtDuration,
  timerView, timerTargetOptions, pickTimerTarget,
} from '../screens/common.js';
import { mountQuickList } from '../screens/quickMessages.js';
import { openShare, openLiveWindow } from './share.js';
import { mountStats } from './stats.js';
import { mountHotkeySettings, capture } from './hotkey-settings.js';

const TRANSITIONS = ['cut', 'fade', 'slide-left', 'slide-up', 'zoom', 'flip', 'blur', 'wipe'];
const CANNED = ['Wrap up', '5 min left', 'Slow down', 'Speak up', 'Q&A next'];
const CD_PRESETS = [1, 5, 10, 15];
const POS9 = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const OV_NAMES = ['lowerThird', 'ticker', 'countdown', 'clock', 'logo'];
const OV_LABEL = { lowerThird: 'Lower third', ticker: 'Ticker', countdown: 'Countdown', clock: 'Clock', logo: 'Logo' };
const BLOCK_TIMES = [[15, '15 min'], [60, '1 hour'], [1440, '24 hours']];
const MUTE_KEY = 'ss_msg_mute';

// Temp-card quick edits. The "main text" is the largest non-live text element; countdown elements
// are text elements with props.live === 'countdown'.
const plainText = (html) => { const d = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html'); return d.body.textContent.trim(); };
const mainTextEl = (s) => (s.elements || []).filter((e) => e.type === 'text' && !e.props?.live && plainText(e.content))
  .sort((a, b) => (Number(b.style?.fontSize) || 0) - (Number(a.style?.fontSize) || 0) || (b.w * b.h) - (a.w * a.h))[0] || null;
const countdownEls = (s) => (s.elements || []).filter((e) => e.type === 'text' && e.props?.live === 'countdown');
// Replace the text of rich-text HTML: keeps the wrapper when there is exactly one text node.
function withText(html, text) {
  const d = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const root = d.body.firstChild;
  const nodes = [];
  const w = d.createTreeWalker(root, 4); // NodeFilter.SHOW_TEXT
  while (w.nextNode()) if (w.currentNode.data.trim()) nodes.push(w.currentNode);
  if (nodes.length === 1) { nodes[0].data = text; return root.innerHTML; }
  return esc(text);
}
// A copy of a slide with fresh slide / element / animation ids (same rules as the editor's withNewIds).
const uid = () => { const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; const r = crypto.getRandomValues(new Uint8Array(12)); return [...r].map((n) => a[n % a.length]).join(''); };
function withNewIds(slide) {
  const s = structuredClone(slide);
  s.id = uid();
  const groups = new Map();
  for (const e of s.elements || []) {
    e.id = uid();
    if (e.group) { if (!groups.has(e.group)) groups.set(e.group, uid()); e.group = groups.get(e.group); }
    for (const a of e.animations || []) a.id = uid();
  }
  return s;
}
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Short WebAudio "ding" for incoming presenter messages. Browsers only allow audio after a user
// gesture on the page; before that it fails silently (the banner still flashes).
let audioCtx = null;
function beep() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.15);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.17);
    });
  } catch { /* no audio */ }
}

const TOGGLES = [
  ['onAir', 'ON AIR', 'Records stats and marks the show live'],
  ['followMode', 'Auto-follow', 'Selecting or stepping a slide (click steps included) puts it straight on air'],
  ['holdEdits', 'Hold edits', 'Edits to the on-air slide wait for Take or Push'],
];
const SCREEN_TOGGLES = [
  ['blackout', 'Blackout', 'B'],
  ['freeze', 'Freeze', 'Z'],
  ['hold', 'Hold screen', 'H'],
];
const TAB_KEY = 'ss_studio_tab';
const TABS = [['temp', 'Temp bin'], ['overlays', 'Overlays'], ['messages', 'Messages'], ['presenter', 'Presenter'], ['crew', 'Crew'], ['stats', 'Stats'], ['keys', 'Hotkeys']];

const posGrid = (name) => `<div class="st-pos9" data-pos-for="${name}" role="group" aria-label="Position">${POS9.map((p) => `<button type="button" data-pos="${p}" title="${p.replace('-', ' ')}" aria-label="${p.replace('-', ' ')}"></button>`).join('')}</div>`;
const ovButtons = (name) => `<div class="row st-ov-btns">
  <button class="btn" data-ovpv="${name}" title="Show or hide it on the Preview monitor only (crew)">Preview</button>
  <button class="btn live" data-ovlive="${name}" title="Put it on air (program, /live, presenter)">Live</button>
  <button class="btn ghost" data-ovhide="${name}" title="Take it off air">Hide</button>
  <span class="st-ov-state" data-ovstate="${name}"></span></div>`;
const imagePicker = (key) => `<div class="st-img-pick"><select data-ovmedia="${key}" aria-label="Image from the media library"><option value="">Media library…</option></select>
  <input data-ov="${key}" placeholder="…or image URL (https://…)" aria-label="Image URL"></div>`;

export function mountStudio(root, sync) {
  let dead = false;
  let R = null;              // renderer module
  let pv = null, pg = null;  // { stage, player }
  const thumbs = new Map();  // `${temp}:${id}` -> { json, el }
  let tab = (() => { try { const t = localStorage.getItem(TAB_KEY) || 'temp'; return TABS.some(([k]) => k === t) ? t : 'temp'; } catch { return 'temp'; } })();
  let presence = [];
  let lastStateMsg = null;
  let pvOvKey = null;        // last previewOverlays drawn on the Preview monitor
  let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();
  let unread = 0;            // messages since the Messages tab was last looked at
  let alertMsg = null;       // latest unseen presenter message (banner)
  let blocks = [];
  let canScripture = false;

  root.classList.add('st');
  root.innerHTML = `
  <div class="st-bar glass">
    ${TOGGLES.map(([k, l, t]) => `<button class="btn st-tog" data-toggle="${k}" title="${esc(t)}">${l}</button>`).join('')}
    <button class="btn st-push" data-act="push" title="Send held edits of the on-air slide to the live output">Push edits</button>
    <span class="st-sep"></span>
    ${SCREEN_TOGGLES.map(([k, l, key]) => `<button class="btn st-tog" data-toggle="${k}" title="${l} (${key})">${l}</button>`).join('')}
    <span class="st-sep"></span>
    <button class="btn" data-act="popup" title="Open the live output in a window you can drag to a projector">⧉ Live window</button>
    <button class="btn primary" data-act="share">Share</button>
    <a class="btn icon" href="/help" target="_blank" rel="noopener" title="Help (opens in a new tab)">?</a>
    <span class="dot" data-out="conn" title="Connection"></span>
  </div>

  <div class="st-crew-msg hidden" data-out="crewMsg" role="alert" aria-live="assertive"></div>
  <div class="st-temp-banner hidden" data-out="tempBanner"></div>

  <div class="st-monitors">
    <section class="st-mon st-pv">
      <header><span class="badge preview">PREVIEW</span><span class="st-mon-title" data-out="pvTitle"></span><span class="grow"></span><span class="st-pv-ov" data-out="pvOv"></span></header>
      <div class="st-screen"><div class="host" data-host="pv"></div></div>
      <footer>
        <button class="btn" data-emit="studio:previewPrev" title="Preview previous">◀</button>
        <span class="muted grow" data-out="pvMode"></span>
        <button class="btn" data-emit="studio:previewNext" title="Preview next">▶</button>
      </footer>
    </section>

    <section class="st-center glass">
      <label class="field">Transition
        <select data-in="trType" title="Used by TAKE. Auto = the slide's own transition, else the deck's"><option value="">Auto (slide / deck)</option>${TRANSITIONS.map((t) => `<option value="${t}">${t}</option>`).join('')}</select>
      </label>
      <label class="field">Duration <span data-out="trDur">600 ms</span>
        <input type="range" min="0" max="3000" step="50" value="600" data-in="trDuration">
      </label>
      <div class="st-go">
        <button class="st-take" data-act="take" title="TAKE: put the Preview slide on air using the selected transition (fade, zoom…). Shortcut T">TAKE</button>
        <span class="st-go-sub">with transition</span>
      </div>
      <div class="st-go">
        <button class="btn big st-cut" data-act="cut" title="CUT: put the Preview slide on air instantly, with no transition">CUT</button>
        <span class="st-go-sub">instant, no transition</span>
      </div>
      <button class="btn ghost tiny st-howto" data-act="howto" aria-expanded="false" title="How Preview → Program works">? How it works</button>
      <div class="st-howto-box hidden" data-out="howto">
        <b>Preview</b> (green, left) is what you are getting ready. Nobody else sees it.<br>
        <b>Program</b> (red, right) is on air: the projector, /live and the presenter's ON AIR monitor.<br>
        <b>TAKE</b> copies Preview to Program with the transition above. <b>CUT</b> does the same instantly.<br>
        With <b>Auto-follow</b> on, every slide you pick (and every click step) goes straight to Program.
      </div>
      <div class="muted st-hint"><kbd>T</kbd> take · <kbd>Space</kbd>/<kbd>→</kbd> next · <kbd>B</kbd> blackout · <kbd>H</kbd> hold</div>
    </section>

    <section class="st-mon st-pg">
      <header><span class="badge live">PROGRAM</span><span class="st-mon-title" data-out="pgTitle"></span><span class="grow"></span><span data-out="pgFlags"></span></header>
      <div class="st-screen"><div class="host" data-host="pg"></div></div>
      <footer>
        <button class="btn" data-emit="nav:first" title="First slide">⏮</button>
        <button class="btn" data-emit="nav:prev" title="Program previous">◀</button>
        <span class="muted grow" data-out="pgCount"></span>
        <button class="btn" data-emit="nav:next" title="Program next">▶</button>
        <button class="btn" data-emit="nav:last" title="Last slide">⏭</button>
      </footer>
    </section>
  </div>

  <div class="st-strip glass scroll" data-out="strip" title="Click: preview · Double-click: take"></div>

  <div class="st-panel glass">
    <nav class="st-tabs">
      ${TABS.map(([k, l]) => `<button class="st-tab" data-tab="${k}">${l}<span class="st-tab-n" data-count="${k}"></span></button>`).join('')}
    </nav>
    <div class="st-pane" data-pane="temp">
      <div class="st-temp-head"><p class="st-explain" data-out="tempExplain"></p>
        <button class="btn" data-act="scripture" hidden title="Make temp slides from a Bible passage">📖 Scripture</button></div>
      <div class="st-temp-grid" data-out="tempGrid"></div>
    </div>
    <div class="st-pane" data-pane="overlays">
      <div class="st-ov-top row">
        <span class="muted grow">Edit an overlay and watch it on the <b>Preview</b> monitor, then press <b>Live</b> to put it on air.</span>
        <button class="btn live" data-act="ovTakeAll" title="Copy every overlay from Preview to Program (on air)">Take all overlays to live</button>
      </div>
      <div class="st-ov-grid">
        <fieldset data-ovbox="lowerThird"><legend>Lower third</legend>
          <input data-ov="lt-title" placeholder="Title (e.g. speaker name)" maxlength="200">
          <input data-ov="lt-sub" placeholder="Subtitle (e.g. role, company)" maxlength="300">
          <label class="muted st-mini">Image beside the text</label>
          ${imagePicker('lt-image')}
          <div class="st-ov-pos"><span class="muted st-mini">Position</span>${posGrid('lowerThird')}</div>
          ${ovButtons('lowerThird')}
        </fieldset>
        <fieldset data-ovbox="ticker"><legend>Ticker</legend>
          <input data-ov="tk-text" placeholder="Scrolling text" maxlength="1000">
          <div class="row st-wrap">
            <label class="check"><input type="checkbox" data-ov="tk-showLabel" checked> Label</label>
            <input data-ov="tk-label" placeholder="LIVE" maxlength="40" class="st-tk-label" aria-label="Ticker label">
            <label class="check" title="Show the logo (Logo overlay image, or the StageSync logo) instead of the label"><input type="checkbox" data-ov="tk-useLogo"> Logo instead</label>
          </div>
          <div class="row st-wrap"><span class="muted st-mini">Position</span>
            <div class="st-seg" data-tkpos role="group" aria-label="Ticker position">${['top', 'middle', 'bottom'].map((p) => `<button type="button" class="btn tiny" data-tkpos="${p}">${p}</button>`).join('')}</div></div>
          ${ovButtons('ticker')}
        </fieldset>
        <fieldset data-ovbox="countdown"><legend>Countdown</legend>
          <div class="row st-wrap"><input data-ov="cd-min" type="number" min="0.1" max="600" step="0.5" value="5" class="st-num" aria-label="Minutes"><span class="muted">min</span><input data-ov="cd-label" placeholder="Label (e.g. Break ends in)" class="grow" maxlength="120"></div>
          <div class="st-ov-pos"><span class="muted st-mini">Position</span>${posGrid('countdown')}</div>
          ${ovButtons('countdown')}
          <span class="muted st-mini">Live starts the countdown from the minutes above.</span>
        </fieldset>
        <fieldset data-ovbox="clock"><legend>Clock</legend>
          <div class="st-ov-pos"><span class="muted st-mini">Position</span>${posGrid('clock')}</div>
          ${ovButtons('clock')}
          <span class="muted st-mini">The clock uses the server time, so every screen shows the same time.</span>
        </fieldset>
        <fieldset data-ovbox="logo"><legend>Logo</legend>
          ${imagePicker('lg-image')}
          <span class="muted st-mini">Empty = the StageSync logo.</span>
          <div class="st-ov-pos"><span class="muted st-mini">Position</span>${posGrid('logo')}</div>
          ${ovButtons('logo')}
        </fieldset>
      </div>
    </div>
    <div class="st-pane" data-pane="messages">
      <div class="st-msgs">
        <div class="st-msg-compose">
          <div class="row st-wrap">
            <label class="field st-msg-to">To <select data-in="msgTo" aria-label="Recipient"></select></label>
            <span class="grow"></span>
            <button class="btn ghost tiny" data-act="mute" data-out="muteBtn" title="Sound for messages from the presenter"></button>
          </div>
          <textarea data-in="msg2" rows="2" maxlength="500" placeholder="Message… (Enter sends, Shift+Enter new line)"></textarea>
          <div class="row"><button class="btn primary" data-act="msg2Send">Send</button><span class="muted st-mini grow" data-out="msgHint"></span></div>
        </div>
        <div class="st-msg-log scroll" data-out="msgLog" aria-live="polite"></div>
      </div>
    </div>
    <div class="st-pane" data-pane="presenter">
      <div class="st-two">
        <fieldset><legend>Message to presenter</legend>
          <div class="st-canned" data-out="canned"></div>
          <textarea data-in="msg" rows="2" maxlength="500" placeholder="Type a message… (Enter sends)"></textarea>
          <div class="row"><button class="btn primary" data-act="msgSend">Send</button><button class="btn ghost" data-act="msgClear">Clear</button></div>
          <div class="st-msg-cur" data-out="msgCur"></div>
          <div class="st-msg-cur" data-out="crewMsgCur"></div>
        </fieldset>
        <fieldset><legend>Presenter timer</legend>
          <div class="st-timer" data-out="timer">0:00</div>
          <div class="muted" data-out="timerMode" style="font-size:12px"></div>
          <div class="row"><button class="btn" data-timer="start">▶ Start</button><button class="btn" data-timer="pause">❚❚ Pause</button><button class="btn ghost" data-timer="reset">↺ Reset</button></div>
          <label class="field">Countdown <select data-in="tTarget" title="Elapsed = count up; a length = count down, shared with the presenter"></select></label>
        </fieldset>
      </div>
    </div>
    <div class="st-pane" data-pane="crew">
      <div class="st-presence" data-out="presence"></div>
      <div class="st-crew-safety">
        <fieldset><legend>Blocked</legend><div data-out="blocks"><div class="muted">Nobody is blocked.</div></div></fieldset>
        <fieldset><legend>Access</legend>
          <span class="muted st-mini">Someone has the PIN or the editor link who shouldn't? Make new ones. Everyone using the old one is disconnected.</span>
          <div class="row st-wrap"><button class="btn" data-act="rotatePin">↻ New presenter PIN</button><button class="btn danger" data-act="rotateKey">↻ New edit key</button></div>
          <div class="st-msg-cur" data-out="rotated"></div>
        </fieldset>
      </div>
    </div>
    <div class="st-pane" data-pane="stats"></div>
    <div class="st-pane" data-pane="keys"></div>
  </div>`;

  const q = (sel) => root.querySelector(sel);
  const out = (k) => q(`[data-out="${k}"]`);
  const stats = mountStats(q('[data-pane=stats]'), sync);
  mountHotkeySettings(q('[data-pane=keys]'));
  mountQuickList(out('canned'), { storageKey: `ss_canned_${sync.token}`, defaults: CANNED, onPick: (t) => sendMsg(t) });
  const CREW_DISMISS = `ss_cmsg_${sync.token}`;
  const crewDismissed = () => { try { return sessionStorage.getItem(CREW_DISMISS); } catch { return null; } };

  // ---------- actions ----------
  const emit = async (ev, payload) => {
    const r = await sync.emit(ev, payload);
    if (!r?.ok) toast(`${ev}: ${r?.error || 'failed'}`, 'error');
    return r;
  };
  const pickedTransition = () => {
    const type = q('[data-in=trType]').value;
    return type ? { type, duration: type === 'cut' ? 0 : Number(q('[data-in=trDuration]').value) } : undefined;
  };
  // In the editor, unsaved edits are flushed (and acknowledged) before anything goes on air.
  const flushed = async () => { if (!sync.beforeAir) return true; const ok = await sync.beforeAir(); if (!ok) toast('Unsaved edits could not be saved: not taken', 'error'); return ok; };
  const airEmit = async (ev, payload) => ((await flushed()) ? emit(ev, payload) : null);
  const take = () => airEmit('studio:take', { transition: pickedTransition() });
  const cut = () => airEmit('studio:take', { transition: { type: 'cut', duration: 0 } });
  const toggle = (key) => emit('studio:set', { key, value: !sync.state?.[key] });
  // Crew → presenter. msg:send (logged, addressed) on servers that have it, else the old message:send.
  const sendMsg = async (text) => {
    if (!text) return emit('message:send', { text: '' });
    const r = sync.msgSupported ? await emit('msg:send', { text, to: 'presenter' }) : await emit('message:send', { text });
    if (r?.ok) toast('Message sent to presenter', 'ok', 1500);
    return r;
  };

  const setTab = (t) => {
    tab = t;
    try { localStorage.setItem(TAB_KEY, t); } catch { /* ignore */ }
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    root.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== t));
    if (t === 'stats') stats.load();
    if (t === 'crew') loadBlocks();
    if (t === 'messages') { unread = 0; drawMessages(); }
    drawAlerts();
  };

  root.addEventListener('click', (e) => {
    const t = e.target;
    const btn = t.closest('button');
    if (!btn || !root.contains(btn)) return;
    const d = btn.dataset;
    if (d.toggle) return toggle(d.toggle);
    if (d.emit) return emit(d.emit);
    if (d.tab) return setTab(d.tab);
    if (d.timer) return emit('timer', { action: d.timer });
    if (d.crewDismiss) { try { sessionStorage.setItem(CREW_DISMISS, d.crewDismiss); } catch { /* ignore */ } alertMsg = null; drawAlerts(); return drawState(); }
    if (d.crewClear != null) return emit('message:crew', { text: '' });
    if (d.tempEdit) return window.dispatchEvent(new CustomEvent('ss:edit-slide', { detail: { slideId: d.tempEdit, temp: true } }));
    if (d.cdPreset) return setTempMinutes(d.cdId, Number(d.cdPreset));
    if (d.tempTakeCd) return takeWithCountdown(d.tempTakeCd);
    if (d.tempInsert) return insertTemp(d.tempInsert);
    if (d.ovpv) return ovPreviewToggle(d.ovpv);
    if (d.ovlive) return ovLive(d.ovlive);
    if (d.ovhide) return emit('overlay:set', { name: d.ovhide, data: { visible: false }, target: 'program' });
    if (d.pos && btn.closest('[data-pos-for]')) return ovPreview(btn.closest('[data-pos-for]').dataset.posFor, { position: d.pos });
    if (d.tkpos) return ovPreview('ticker', { position: d.tkpos });
    if (d.tempPreview) return emit('studio:preview', { slideId: d.tempPreview, temp: true });
    if (d.tempTake) return airEmit('studio:temp', { slideId: d.tempTake, transition: pickedTransition() });
    if (d.slide) return emit('studio:preview', { slideId: d.slide, temp: d.temp === '1' });
    if (d.kick) return kickPerson(d.kick, false);
    if (d.block) return kickPerson(d.block, true);
    if (d.unblock) return emit('crew:unblock', { id: d.unblock }).then((r) => { if (r?.ok) { blocks = r.blocks || []; drawBlocks(); } });
    if (d.msgTo) { q('[data-in=msgTo]').value = d.msgTo; setTab('messages'); q('[data-in=msg2]').focus(); return null; }
    switch (d.act) {
      case 'take': return take();
      case 'cut': return cut();
      case 'howto': { const box = out('howto'); box.classList.toggle('hidden'); btn.setAttribute('aria-expanded', String(!box.classList.contains('hidden'))); return null; }
      case 'push': return emit('studio:pushEdits');
      case 'share': return openShare(sync);
      case 'popup': return openLiveWindow(`${location.origin}/${sync.token}/live`);
      case 'msgSend': return sendMsg(q('[data-in=msg]').value.trim()).then((r) => { if (r?.ok) q('[data-in=msg]').value = ''; });
      case 'msgClear': return sendMsg('');
      case 'msg2Send': return sendMsg2();
      case 'mute': muted = !muted; try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* ignore */ } if (!muted) beep(); return drawMute();
      case 'ovTakeAll': return emit('overlay:take', {}).then((r) => { if (r?.ok) toast('All overlays are live', 'ok', 1500); });
      case 'scripture': return openScripture();
      case 'rotatePin': return rotate('pin');
      case 'rotateKey': return rotate('editKey');
      default:
    }
    return null;
  });
  root.addEventListener('dblclick', async (e) => {
    const b = e.target.closest('[data-slide]');
    if (!b) return;
    await sync.emit('studio:preview', { slideId: b.dataset.slide, temp: b.dataset.temp === '1' });
    take();
  });
  q('[data-in=msg]').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); q('[data-act=msgSend]').click(); } });
  q('[data-in=msg2]').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg2(); } });
  q('[data-in=tTarget]').addEventListener('change', (e) => {
    const ms = pickTimerTarget(e.target, sync.state?.timer?.target || 0);
    e.target.blur();
    if (ms != null) emit('timer', { action: 'target', target: ms });
  });

  // ---------- temp slide quick edits (deck:slide, crew) ----------
  const tempSlide = (id) => (sync.deck?.tempSlides || []).find((s) => s.id === id);
  const saveTemp = (slide) => emit('deck:slide', { slide, temp: true });
  function setTempMinutes(id, minutes) {
    const s = tempSlide(id);
    const min = Math.max(0.1, Math.min(600, Number(minutes) || 0));
    if (!s || !min) return null;
    const next = structuredClone(s);
    countdownEls(next).forEach((el) => { el.props = { ...el.props, minutes: min }; });
    return saveTemp(next);
  }
  function setTempText(id, text) {
    const s = tempSlide(id);
    if (!s) return null;
    const next = structuredClone(s);
    const el = next.elements.find((e) => e.id === mainTextEl(s)?.id);
    if (!el || !text.trim()) return null;
    el.content = withText(el.content, text.trim());
    return saveTemp(next);
  }
  // Starts the countdown overlay with the card's minutes, then puts the slide on air. Countdown
  // elements on the slide follow the overlay's endsAt, so slide and overlay show the same time.
  async function takeWithCountdown(id) {
    const s = tempSlide(id);
    const min = Number(countdownEls(s || {})[0]?.props?.minutes) || 5;
    if (!(await flushed())) return;
    const r = await emit('overlay:set', { name: 'countdown', data: { visible: true, endsAt: sync.serverNow() + Math.round(min * 60000), label: s?.title || '' } });
    if (r?.ok) emit('studio:temp', { slideId: id, transition: pickedTransition() });
  }
  // "Insert into running order": a copy of the temp slide (fresh ids) goes into deck.slides after the
  // current program slide (or after slide number N), so Next reaches it; its live countdown counts
  // from the moment it goes on air (programSince).
  async function insertTemp(id) {
    const s = tempSlide(id);
    const deck = sync.deck;
    if (!s || !deck) return;
    const card = q(`.st-temp-card[data-id="${CSS.escape(id)}"]`);
    const raw = String(card?.querySelector('[data-insert-at]')?.value ?? '').trim();
    const n = raw === '' ? NaN : Number(raw); // empty = after the slide on air
    const vis = visibleSlides(deck);
    let anchorId;
    if (Number.isInteger(n) && n >= 0) anchorId = n === 0 ? null : vis[Math.min(n, vis.length) - 1]?.id;
    else { const st = sync.state; anchorId = st?.program?.temp ? st.returnTo : st?.program?.slideId; }
    if (!(await flushed())) return;
    const copy = withNewIds(s);
    copy.hidden = false;
    const next = structuredClone(deck);
    const at = anchorId ? next.slides.findIndex((x) => x.id === anchorId) + 1 : 0;
    next.slides.splice(at > 0 ? at : (anchorId ? next.slides.length : 0), 0, copy);
    const r = await emit('deck:replace', { deck: next, baseVersion: sync.deckVersion });
    if (r?.ok) {
      sync.noteVersion?.(r.version);
      const num = slideIndex({ slides: next.slides }, copy.id) + 1;
      toast(`“${s.title || 'Temp slide'}” is now slide ${num} of the running order`, 'ok', 2500);
    } else if (r?.error === 'stale') toast('The deck just changed: try again', 'error');
  }
  out('tempGrid').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.cdMin != null) setTempMinutes(t.dataset.cdMin, t.value);
    else if (t.dataset.tempText != null) setTempText(t.dataset.tempText, t.value);
  });
  out('tempGrid').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });

  // Scripture picker (studio/bible.js). The button stays hidden when the module is not there.
  import('./bible.js').then((m) => { if (!dead && typeof m.openBiblePicker === 'function') { canScripture = true; q('[data-act=scripture]').hidden = false; } }).catch(() => { canScripture = false; });
  async function openScripture() {
    if (!canScripture) return;
    try {
      const { openBiblePicker } = await import('./bible.js');
      openBiblePicker({
        sync,
        deck: sync.deck,
        onInsert: (slides) => {
          const n = Array.isArray(slides) ? slides.length : 0;
          toast(n ? `${n} scripture slide${n === 1 ? '' : 's'} added to the Temp bin` : 'Scripture added to the Temp bin', 'ok', 2000);
          setTab('temp');
        },
      });
    } catch (err) { q('[data-act=scripture]').hidden = true; toast(`Scripture picker unavailable: ${err.message}`, 'error'); }
  }

  q('[data-in=trType]').addEventListener('change', () => emit('studio:transition', { transition: pickedTransition() || null }));
  q('[data-in=trDuration]').addEventListener('input', (e) => { out('trDur').textContent = `${e.target.value} ms`; });
  q('[data-in=trDuration]').addEventListener('change', () => { if (q('[data-in=trType]').value) emit('studio:transition', { transition: pickedTransition() }); });

  // ---------- overlays: edit in preview, then Live ----------
  const ovIn = (k) => q(`[data-ov="${k}"]`);
  const cdEndsAt = () => sync.serverNow() + Math.round(Math.max(0.05, Number(ovIn('cd-min').value) || 5) * 60000);
  // The form's current values for one overlay (no `visible`).
  function ovFields(name) {
    switch (name) {
      case 'lowerThird': return { title: ovIn('lt-title').value, subtitle: ovIn('lt-sub').value, image: ovIn('lt-image').value.trim() || null };
      case 'ticker': return { text: ovIn('tk-text').value, label: ovIn('tk-label').value, showLabel: ovIn('tk-showLabel').checked, useLogo: ovIn('tk-useLogo').checked };
      case 'countdown': return { label: ovIn('cd-label').value };
      case 'logo': return { image: ovIn('lg-image').value.trim() || null };
      default: return {};
    }
  }
  const ovPreview = (name, data) => emit('overlay:set', { name, data, target: 'preview' });
  function ovPreviewToggle(name) {
    const on = !sync.state?.previewOverlays?.[name]?.visible;
    const data = { ...ovFields(name), visible: on };
    if (name === 'countdown' && on) data.endsAt = cdEndsAt();
    return ovPreview(name, data);
  }
  async function ovLive(name) {
    const data = { ...ovFields(name), visible: true };
    if (name === 'countdown') data.endsAt = cdEndsAt();
    const r = await ovPreview(name, data);
    if (r?.ok) emit('overlay:take', { name });
  }
  // Typing updates the preview overlay (debounced), so the Preview monitor shows it as you type.
  const ovTimers = new Map();
  const ovNameOf = (el) => el.closest('[data-ovbox]')?.dataset.ovbox;
  function ovTyped(el) {
    const name = ovNameOf(el);
    if (!name) return;
    clearTimeout(ovTimers.get(name));
    ovTimers.set(name, setTimeout(() => {
      ovTimers.delete(name);
      const data = ovFields(name);
      if (name === 'countdown' && el.dataset.ov === 'cd-min' && sync.state?.previewOverlays?.countdown?.visible) data.endsAt = cdEndsAt();
      ovPreview(name, data);
    }, 250));
  }
  q('[data-pane=overlays]').addEventListener('input', (e) => { if (e.target.matches('[data-ov]')) ovTyped(e.target); });
  q('[data-pane=overlays]').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.ovmedia != null) { if (t.value) { ovIn(t.dataset.ovmedia).value = t.value; ovTyped(ovIn(t.dataset.ovmedia)); } t.value = ''; }
    else if (t.type === 'checkbox' && t.matches('[data-ov]')) ovTyped(t);
  });

  // Form fields follow the staged (preview) overlay unless someone is typing in them.
  function fillOverlayForm(pvo) {
    const set = (k, v) => {
      const el = ovIn(k);
      if (!el || document.activeElement === el || ovTimers.has(ovNameOf(el))) return;
      if (el.type === 'checkbox') el.checked = !!v; else if (el.value !== (v ?? '')) el.value = v ?? '';
    };
    set('lt-title', pvo.lowerThird?.title); set('lt-sub', pvo.lowerThird?.subtitle); set('lt-image', pvo.lowerThird?.image || '');
    set('tk-text', pvo.ticker?.text); set('tk-label', pvo.ticker?.label ?? 'LIVE');
    set('tk-showLabel', pvo.ticker?.showLabel !== false); set('tk-useLogo', !!pvo.ticker?.useLogo);
    set('cd-label', pvo.countdown?.label); set('lg-image', pvo.logo?.image || '');
    ovIn('tk-label').disabled = ovIn('tk-showLabel').checked === false || ovIn('tk-useLogo').checked;
  }
  function fillMediaSelects(deck) {
    const imgs = (deck?.media || []).filter((m) => String(m.type || '').startsWith('image/'));
    const html = `<option value="">${imgs.length ? 'Media library…' : 'Media library (empty)'}</option>${imgs.map((m) => `<option value="${esc(m.url)}">${esc(m.name || m.url)}</option>`).join('')}`;
    root.querySelectorAll('[data-ovmedia]').forEach((s) => { if (s.dataset.sig !== html) { s.dataset.sig = html; s.innerHTML = html; } });
  }
  function drawOverlays(state) {
    const ov = state.overlays || {};
    const pvo = state.previewOverlays || {};
    for (const name of OV_NAMES) {
      const live = !!ov[name]?.visible, staged = !!pvo[name]?.visible;
      const s = q(`[data-ovstate="${name}"]`);
      if (s) { s.textContent = live ? 'ON AIR' : staged ? 'IN PREVIEW' : ''; s.classList.toggle('on', live); s.classList.toggle('pv', !live && staged); }
      q(`[data-ovpv="${name}"]`)?.classList.toggle('on', staged);
      q(`[data-ovhide="${name}"]`)?.toggleAttribute('disabled', !live);
      // Differs from what is on air → the Live button glows.
      const differs = JSON.stringify({ ...pvo[name], visible: undefined, endsAt: undefined }) !== JSON.stringify({ ...ov[name], visible: undefined, endsAt: undefined }) || staged !== live;
      q(`[data-ovlive="${name}"]`)?.classList.toggle('pending', staged && differs);
      const grid = q(`[data-pos-for="${name}"]`);
      grid?.querySelectorAll('[data-pos]').forEach((b) => b.classList.toggle('on', b.dataset.pos === (pvo[name]?.position || '')));
    }
    root.querySelectorAll('[data-tkpos]').forEach((b) => { if (b.dataset.tkpos) b.classList.toggle('on', b.dataset.tkpos === (pvo.ticker?.position || 'bottom')); });
    const n = OV_NAMES.filter((k) => pvo[k]?.visible).length;
    out('pvOv').textContent = n ? `+ ${n} overlay${n === 1 ? '' : 's'}` : '';
    fillOverlayForm(pvo);
    q('[data-count=overlays]').textContent = OV_NAMES.some((k) => ov[k]?.visible) ? ' ●' : '';
  }
  // Staged overlays on the Preview monitor (createPlayer only draws state.overlays on program monitors).
  function drawPreviewOverlays(state, now) {
    if (!pv) return;
    const o = state.previewOverlays || {};
    const key = JSON.stringify(o);
    const ticking = o.clock?.visible || o.countdown?.visible;
    if (key !== pvOvKey || ticking) { pvOvKey = key; pv.stage.setOverlays?.(o, { now }); }
  }

  // ---------- messages ----------
  const myId = () => sync.socket?.id;
  const nameOf = (id) => presence.find((p) => p.id === id)?.name || null;
  const toLabel = (to) => {
    if (to === 'all') return 'Everyone';
    if (to === 'crew') return 'Crew';
    if (to === 'presenter') return 'Presenter';
    if (to === myId()) return 'you';
    const p = presence.find((x) => x.id === to);
    return p ? `${p.name || p.role}` : 'one person (left)';
  };
  function drawRecipients() {
    const sel = q('[data-in=msgTo]');
    const people = presence.filter((p) => p.access !== 'public' && p.id !== myId());
    const html = `<option value="all">Everyone</option><option value="presenter">Presenter</option><option value="crew">Crew</option>${people.length ? `<optgroup label="One person">${people.map((p) => `<option value="${esc(p.id)}">${esc(p.name || p.role)} (${esc(p.role)})</option>`).join('')}</optgroup>` : ''}`;
    if (sel.dataset.sig === html) return;
    const cur = sel.value || 'presenter';
    sel.dataset.sig = html;
    sel.innerHTML = html;
    sel.value = [...sel.options].some((o) => o.value === cur) ? cur : 'presenter';
  }
  async function sendMsg2() {
    const ta = q('[data-in=msg2]');
    const text = ta.value.trim();
    if (!text) return;
    const to = q('[data-in=msgTo]').value || 'presenter';
    if (!sync.msgSupported) { // older server: only crew → presenter exists
      if (to !== 'presenter' && to !== 'all') { toast('This server can only message the presenter', 'error'); return; }
      const r = await emit('message:send', { text });
      if (r?.ok) ta.value = '';
      return;
    }
    const r = await emit('msg:send', { text, to });
    if (r?.ok) ta.value = '';
  }
  function drawMessages() {
    const list = sync.messages || [];
    const el = out('msgLog');
    out('msgHint').textContent = sync.msgSupported ? 'Everyone / Presenter also show on the presenter screen.' : 'Message history needs a newer server.';
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;
    el.innerHTML = list.length ? list.map((m) => {
      const mine = m.from?.id === myId();
      const fromP = m.from?.role === 'presenter';
      return `<div class="st-msg${mine ? ' mine' : ''}${fromP ? ' from-presenter' : ''}">
        <div class="st-msg-meta"><b>${esc(mine ? 'You' : m.from?.name || m.from?.role || '?')}</b><span class="badge st-role-${fromP ? 'presenter' : 'editor'}">${fromP ? 'presenter' : 'crew'}</span>
          <span class="muted">→ ${esc(toLabel(m.to))}</span><span class="grow"></span><span class="muted">${hhmm(m.at)}</span>
          ${!mine && m.from?.id && presence.some((p) => p.id === m.from.id) ? `<button class="btn ghost tiny" data-msg-to="${esc(m.from.id)}" title="Reply to ${esc(m.from.name || 'them')} only">Reply</button>` : ''}</div>
        <div class="st-msg-text">${esc(m.text)}</div></div>`;
    }).join('') : '<div class="muted">No messages yet. Messages between the crew and the presenter appear here with their time, sender and recipient.</div>';
    if (atBottom || tab === 'messages') el.scrollTop = el.scrollHeight;
    q('[data-count=messages]').textContent = unread ? ` ${unread}` : '';
  }
  function drawMute() {
    const b = out('muteBtn');
    b.textContent = muted ? '🔕 Sound off' : '🔔 Sound on';
    b.setAttribute('aria-pressed', String(!muted));
  }
  // Banner + flashing tabs for an unseen presenter message.
  function drawAlerts() {
    const lit = !!alertMsg;
    const flashMsgs = lit || (unread > 0 && tab !== 'messages');
    q('.st-tab[data-tab=messages]').classList.toggle('alert', flashMsgs && tab !== 'messages');
    q('.st-tab[data-tab=presenter]').classList.toggle('alert', lit && !sync.msgSupported);
    q('[data-count=presenter]').textContent = lit && !sync.msgSupported ? ' ●' : '';
    const cb = out('crewMsg');
    if (lit) {
      if (cb.dataset.at !== String(alertMsg.at)) {
        cb.dataset.at = String(alertMsg.at);
        cb.innerHTML = `<span class="st-crew-icon" aria-hidden="true">✉</span><span class="st-crew-from">From ${esc(alertMsg.from?.name || 'presenter')} · ${hhmm(alertMsg.at)}${alertMsg.to && alertMsg.to !== 'crew' && alertMsg.to !== 'all' ? ' · to you' : ''}</span>
          <b class="grow st-crew-text">${esc(alertMsg.text)}</b>${sync.msgSupported ? '<button class="btn" data-tab="messages">Open</button>' : ''}<button class="btn" data-crew-dismiss="${esc(String(alertMsg.at))}">Dismiss</button>`;
        cb.classList.remove('flash'); void cb.offsetWidth; cb.classList.add('flash'); // restart the flash
      }
    } else cb.dataset.at = '';
    cb.classList.toggle('hidden', !lit);
  }
  function onMsg(m) {
    if (dead || !m) return;
    if (m.from?.id !== myId() && tab !== 'messages') unread++;
    if (m.from?.role === 'presenter' && m.from?.id !== myId() && String(m.at) !== crewDismissed()) {
      alertMsg = m;
      if (!muted) beep();
    }
    drawMessages();
    drawAlerts();
  }
  sync.on('msg', onMsg);
  sync.on('messages', () => { if (!dead) drawMessages(); });

  // ---------- crew: kick / block / rotate ----------
  async function loadBlocks() {
    const r = await sync.emit('crew:blocks', {});
    if (dead || !r?.ok) return;
    blocks = r.blocks || [];
    drawBlocks();
  }
  function drawBlocks() {
    out('blocks').innerHTML = blocks.length ? `<table><tbody>${blocks.map((b) => `<tr><td>${esc(b.name || '(no name)')} <span class="muted">${esc(b.role || '')}</span></td>
      <td class="muted">until ${hhmm(b.until)}</td><td><button class="btn tiny" data-unblock="${esc(b.id)}">Unblock</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="muted">Nobody is blocked.</div>';
  }
  async function kickPerson(id, block) {
    const p = presence.find((x) => x.id === id);
    if (!p) return;
    const who = `${p.name || p.role} (${p.role})`;
    let minutes = 60;
    if (block) {
      const sel = q(`[data-block-min="${CSS.escape(id)}"]`);
      minutes = Number(sel?.value) || 60;
      const label = BLOCK_TIMES.find(([m]) => m === minutes)?.[1] || `${minutes} min`;
      if (!window.confirm(`Block ${who} for ${label}?\n\nThey are disconnected now and can't rejoin this deck from the same network for ${label}. Crew with the edit key are never blocked: use "New edit key" for that.`)) return;
    } else if (!window.confirm(`Remove ${who} from this deck now?\n\nThey can join again with the link (block them to stop that).`)) return;
    const r = await emit('crew:kick', { id, block, minutes });
    if (r?.ok) { toast(block ? `${p.name || p.role} blocked` : `${p.name || p.role} removed`, 'ok', 2000); if (block) loadBlocks(); }
  }
  async function rotate(what) {
    const msg = what === 'pin'
      ? 'Make a new presenter PIN?\n\nEveryone who joined with the old PIN is disconnected and must enter the new one.'
      : 'Make a new edit key?\n\nEvery other crew screen is disconnected. Your editor reloads with the new link: save it, the old link stops working.';
    if (!window.confirm(msg)) return;
    const r = await emit('deck:rotate', { what });
    if (!r?.ok) return;
    if (what === 'pin') {
      out('rotated').innerHTML = `New presenter PIN: <b class="st-newpin">${esc(r.pin)}</b> <span class="muted">(also in Share)</span>`;
      toast('New PIN made', 'ok', 2000);
    } else {
      const link = `${location.origin}/${sync.token}/editor?k=${encodeURIComponent(r.editKey)}`;
      try { sessionStorage.setItem(`ss_key_${sync.token}`, r.editKey); } catch { /* ignore */ }
      out('rotated').innerHTML = `New editor link (keep it private): <input readonly class="st-newkey" value="${esc(link)}"> <button class="btn primary tiny" data-act="reloadKey">Reload with it</button>`;
      const inp = out('rotated').querySelector('input'); inp.addEventListener('focus', () => inp.select());
      try { await navigator.clipboard.writeText(link); toast('New editor link copied', 'ok', 2500); } catch { /* ignore */ }
      out('rotated').querySelector('[data-act=reloadKey]').addEventListener('click', () => { location.href = link; });
    }
  }

  // ---------- studio hotkeys (only while the studio is visible) ----------
  const visible = () => root.isConnected && root.getClientRects().length > 0 && !document.querySelector('body > .modal-backdrop');
  const isTyping = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const keyActions = {
    take, next: () => emit('nav:next'), prev: () => emit('nav:prev'), first: () => emit('nav:first'), last: () => emit('nav:last'),
    blackout: () => toggle('blackout'), hold: () => toggle('hold'), freeze: () => toggle('freeze'),
  };
  const onKey = (e) => {
    if (dead || capture.active || !visible() || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const b = loadBindings();
    const action = Object.keys(keyActions).find((a) => b[a]?.includes(e.code));
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    keyActions[action]();
  };
  window.addEventListener('keydown', onKey, true);

  // ---------- rendering ----------
  const thumbOf = (slide, deck) => { const box = document.createElement('div'); box.className = 'thumb-box'; try { if (R) box.appendChild(R.renderThumb(slide, deck)); } catch (e) { console.warn(e); } return box; };

  function drawStrip(deck, state) {
    const host = out('strip');
    const all = deck?.slides || [];
    const seen = new Set();
    let visIdx = 0;
    all.forEach((s) => {
      const key = `0:${s.id}`;
      seen.add(key);
      const num = s.hidden ? '–' : String(++visIdx);
      const json = JSON.stringify(s) + num + !!R;
      let t = thumbs.get(key);
      if (!t || t.json !== json) {
        const el = document.createElement('button');
        el.className = `st-thumb${s.hidden ? ' hidden-slide' : ''}`;
        el.dataset.slide = s.id; el.dataset.temp = '0';
        el.title = `${s.title || 'Untitled'}${s.hidden ? ' (hidden)' : ''} · click: preview, double-click: take`;
        el.append(thumbOf(s, deck));
        el.insertAdjacentHTML('beforeend', `<span class="num">${num}</span><span class="ttl">${esc(s.title || 'Untitled')}</span>`);
        t?.el.remove();
        t = { json, el };
        thumbs.set(key, t);
      }
      host.appendChild(t.el); // keeps running order
    });
    for (const [k, t] of thumbs) if (k.startsWith('0:') && !seen.has(k)) { t.el.remove(); thumbs.delete(k); }
    const p = state?.preview, g = state?.program;
    for (const [k, t] of thumbs) {
      if (!k.startsWith('0:')) continue;
      const id = k.slice(2);
      t.el.classList.toggle('pv', !!p && !p.temp && p.slideId === id);
      t.el.classList.toggle('pg', !!g && !g.temp && g.slideId === id);
    }
  }

  function drawTemp(deck, state) {
    const list = deck?.tempSlides || [];
    const resume = deck?.settings?.tempReturn === 'resume';
    out('tempExplain').innerHTML = `Temp slides interrupt the show (break, sponsor, Q&amp;A) without touching the running order.
      <b>Preview</b> shows one on the Preview monitor only${state?.followMode ? ' (<b>Auto-follow is on</b>: it goes straight to air)' : ''}; <b>Take now</b> puts it on air and remembers the deck slide that was on air.
      The next <b>Next</b> ${resume ? 'goes <b>back to that same slide</b> (resume mode)' : 'continues with <b>the slide after it</b>'}; <b>Prev</b> goes back to it.
      <b>Insert</b> copies it into the running order instead, so Next reaches it.`;
    const sig = JSON.stringify(list) + !!R;
    const grid = out('tempGrid');
    // Don't rebuild under the cursor: a re-render would drop what the crew member is typing.
    const typing = document.activeElement?.tagName === 'INPUT' && grid.contains(document.activeElement);
    if (grid.dataset.sig !== sig && !typing) {
      grid.dataset.sig = sig;
      grid.innerHTML = list.length ? '' : '<div class="muted">No temp slides yet. Add them in the editor\'s Temp bin (templates: Break, Q&amp;A, Sponsor, Technical difficulties…) or with 📖 Scripture.</div>';
      for (const s of list) {
        const card = document.createElement('div');
        card.className = 'st-temp-card';
        card.dataset.id = s.id;
        card.append(thumbOf(s, deck));
        const id = esc(s.id);
        const main = mainTextEl(s);
        const cds = countdownEls(s);
        const min = Number(cds[0]?.props?.minutes) || 5;
        card.insertAdjacentHTML('beforeend', `<div class="st-temp-title"><div class="ttl" title="${esc(s.title || 'Temp slide')}">${esc(s.title || 'Temp slide')}</div><button class="btn ghost tiny" data-temp-edit="${id}" title="Edit this slide in the editor">✎ Edit</button></div>
          ${main ? `<input class="st-temp-text" data-temp-text="${id}" value="${esc(plainText(main.content))}" maxlength="300" title="Main text (Enter or leave the field to save)" aria-label="Main text">` : ''}
          ${cds.length ? `<div class="st-temp-cd"><input type="number" min="0.1" max="600" step="0.5" value="${min}" data-cd-min="${id}" aria-label="Countdown minutes" title="Countdown minutes"><span class="muted">min</span>
            <span class="st-temp-presets">${CD_PRESETS.map((p) => `<button class="btn tiny${p === min ? ' on' : ''}" data-cd-preset="${p}" data-cd-id="${id}" title="${p} min">${p}</button>`).join('')}</span></div>` : ''}
          <div class="st-temp-btns"><button class="btn" data-temp-preview="${id}" title="Show it on the Preview monitor (not on air)">Preview</button><button class="btn live" data-temp-take="${id}" title="Put on air now${cds.length ? ' (its countdown restarts unless the countdown overlay is running)' : ''}">Take now</button></div>
          ${cds.length ? `<button class="btn st-temp-wide" data-temp-take-cd="${id}" title="Start the countdown overlay with these minutes and take this slide">Take + countdown overlay</button>` : ''}
          <div class="st-temp-insert"><button class="btn ghost" data-temp-insert="${id}" title="Copy this slide into the running order, so Next reaches it">↳ Insert</button>
            <label class="muted">after slide <input type="number" min="0" step="1" data-insert-at placeholder="on air" aria-label="Insert after slide number (empty = after the slide on air)"></label></div>`);
        grid.appendChild(card);
      }
    }
    grid.querySelectorAll('.st-temp-card').forEach((c) => {
      c.classList.toggle('pg', !!state?.program?.temp && state.program.slideId === c.dataset.id);
      c.classList.toggle('pv', !!state?.preview?.temp && state.preview.slideId === c.dataset.id);
    });
    q('[data-count=temp]').textContent = list.length ? ` ${list.length}` : '';
  }

  const posLabel = (deck, pos) => {
    if (!pos?.slideId) return '—';
    const s = slideAt(deck, pos);
    const steps = slideSteps(s);
    const step = steps ? ` · step ${pos.step}/${steps}` : '';
    if (pos.temp) return `TEMP · ${s?.title || 'Temp slide'}${step}`;
    return `${slideIndex(deck, pos.slideId) + 1}. ${s?.title || 'Untitled'}${step}`;
  };

  function drawState() {
    const { deck, state } = sync;
    if (dead || !state) return;
    const now = sync.serverNow();
    pv?.player.update(deck, state, now);
    pg?.player.update(deck, state, now);
    drawPreviewOverlays(state, now);

    root.querySelectorAll('[data-toggle]').forEach((b) => b.classList.toggle('on', !!state[b.dataset.toggle]));
    q('[data-toggle=onAir]').classList.toggle('live', !!state.onAir);
    q('[data-toggle=blackout]').classList.toggle('danger', !!state.blackout);
    const push = q('[data-act=push]');
    push.classList.toggle('hidden', !state.holdEdits);
    push.classList.toggle('pending', !!state.pendingEdits);
    push.textContent = state.pendingEdits ? 'Push edits ●' : 'Push edits';

    out('pvTitle').textContent = posLabel(deck, state.preview);
    out('pgTitle').textContent = posLabel(deck, state.program);
    out('pvMode').textContent = state.followMode ? 'Auto-follow: picks and steps go straight to air' : state.previewMode === 'next' ? 'Auto: next position' : 'Manual pick';
    const total = visibleSlides(deck).length;
    out('pgCount').textContent = state.program.temp ? 'TEMP' : `${slideIndex(deck, state.program.slideId) + 1} / ${total}`;
    out('pgFlags').innerHTML = [
      state.blackout && '<span class="badge" style="background:#000;color:#fff">BLACKOUT</span>',
      state.freeze && '<span class="badge" style="background:#2979ff;color:#fff">FROZEN</span>',
      state.hold && '<span class="badge" style="background:#7c4dff;color:#fff">HOLD</span>',
      state.pendingEdits && '<span class="badge" style="background:var(--warn);color:#221500">EDITS HELD</span>',
    ].filter(Boolean).join(' ');

    // Temp-on-air banner
    const tb = out('tempBanner');
    if (state.program.temp) {
      const n = tempReturnNumber(deck, state);
      const back = slideIndex(deck, state.returnTo) + 1;
      tb.innerHTML = `<span class="badge temp">TEMP ON AIR</span> Next returns to <b>slide ${n ?? '?'}</b>${back > 0 ? ` <span class="muted">(was on slide ${back})</span>` : ''}
        <button class="btn" data-emit="nav:prev">◀ Back to ${back > 0 ? back : 'deck'}</button><button class="btn primary" data-emit="nav:next">Continue → ${n ?? ''}</button>`;
      tb.classList.remove('hidden');
    } else tb.classList.add('hidden');

    // transition picker mirrors a pending override from another crew member
    if (state.transition && document.activeElement?.dataset?.in !== 'trType') {
      q('[data-in=trType]').value = TRANSITIONS.includes(state.transition.type) ? state.transition.type : '';
      q('[data-in=trDuration]').value = state.transition.duration;
      out('trDur').textContent = `${state.transition.duration} ms`;
    }

    drawOverlays(state);
    fillMediaSelects(deck);

    // message
    const m = state.message;
    if (m?.at !== lastStateMsg) {
      lastStateMsg = m?.at;
      out('msgCur').innerHTML = m ? `<span class="muted">On presenter screen:</span> <b>${esc(m.text)}</b>` : '<span class="muted">No message on the presenter screen.</span>';
    }

    // presenter → crew message (state.crewMessage). On servers with the message log the `msg` event
    // drives the banner; this covers older servers.
    const cm = state.crewMessage;
    if (!sync.msgSupported) {
      const fresh = cm && String(cm.at) !== crewDismissed();
      if (fresh && alertMsg?.at !== cm.at) { alertMsg = { text: cm.text, at: cm.at, from: { name: cm.by?.name || 'presenter', role: 'presenter' }, to: 'crew' }; if (!muted) beep(); }
      if (!fresh) alertMsg = null;
      drawAlerts();
    }
    out('crewMsgCur').innerHTML = cm ? `<span class="muted">From presenter:</span> <b>${esc(cm.text)}</b> <button class="btn ghost tiny" data-crew-clear>Clear</button>` : '';

    const tgt = state.timer?.target || 0;
    const sel = q('[data-in=tTarget]');
    if (document.activeElement !== sel && sel.dataset.v !== String(tgt)) {
      sel.dataset.v = String(tgt);
      sel.innerHTML = timerTargetOptions(tgt);
      sel.value = String(tgt / 60000);
    }
    drawStrip(deck, state);
    drawTemp(deck, state);
    tick();
  }

  function drawPresence() {
    const rtt = (ms) => (ms == null ? '<span class="muted">–</span>' : `<span class="st-rtt ${ms < 80 ? 'ok' : ms < 200 ? 'warn' : 'bad'}">${ms} ms</span>`);
    const order = { editor: 0, presenter: 1, view: 2, live: 3 };
    const list = [...presence].sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || a.joinedAt - b.joinedAt);
    const me = myId();
    // Keep a block-duration choice across the 5 s presence refresh.
    const picked = new Map([...root.querySelectorAll('[data-block-min]')].map((s) => [s.dataset.blockMin, s.value]));
    const active = document.activeElement?.dataset?.blockMin;
    if (active) return; // don't rebuild under an open select
    out('presence').innerHTML = list.length ? `<table><thead><tr><th>Role</th><th>Name</th><th>Access</th><th>Latency</th><th>Joined</th><th></th></tr></thead><tbody>${list.map((p) => {
      const self = p.id === me;
      const id = esc(p.id);
      const actions = self ? '' : `<div class="st-crew-acts">
        ${p.access !== 'public' ? `<button class="btn ghost tiny" data-msg-to="${id}" title="Message ${esc(p.name || p.role)} only">✉</button>` : ''}
        <button class="btn tiny" data-kick="${id}" title="Disconnect this screen now">Kick</button>
        <select class="st-block-min" data-block-min="${id}" aria-label="Block for">${BLOCK_TIMES.map(([m, l]) => `<option value="${m}"${String(m) === (picked.get(p.id) || '60') ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn danger tiny" data-block="${id}" title="Disconnect and refuse this network for the chosen time">Block</button></div>`;
      return `<tr class="${self ? 'me' : ''}"><td><span class="badge st-role-${esc(p.role)}">${esc(p.role)}</span></td><td>${esc(p.name || '')}${self ? ' <span class="muted">(you)</span>' : ''}</td>
      <td class="muted">${esc(p.access)}</td><td>${rtt(p.rtt)}</td><td class="muted">${hhmm(p.joinedAt)}</td><td>${actions}</td></tr>`;
    }).join('')}</tbody></table>`
      : '<div class="muted">Nobody connected yet.</div>';
    q('[data-count=crew]').textContent = list.length ? ` ${list.length}` : '';
  }

  function tick() {
    if (dead) return;
    const now = sync.serverNow();
    pg?.player.tick(now);
    if (sync.state) drawPreviewOverlays(sync.state, now);
    const t = sync.state?.timer;
    const v = timerView(t, now);
    out('timer').textContent = v.text;
    out('timer').classList.toggle('running', !!t?.running);
    out('timer').classList.toggle('warn', v.warn && !v.over);
    out('timer').classList.toggle('over', v.over);
    out('timerMode').textContent = v.mode === 'countdown'
      ? `${v.over ? 'Over time' : 'Time left'} of ${fmtDuration(t.target)} · elapsed ${fmtDuration(v.elapsed)}`
      : 'Elapsed (no countdown set)';
    const cd = sync.state?.overlays?.countdown;
    const s = q('[data-ovstate=countdown]');
    if (cd?.visible && cd.endsAt) s.textContent = `ON AIR · ${fmtDuration(cd.endsAt - now)}`;
  }
  const timer = setInterval(tick, 1000);

  sync.on('state', drawState);
  sync.on('deck', drawState);
  sync.on('presence', (list) => { if (dead) return; presence = list || []; drawPresence(); drawRecipients(); });
  sync.on('connection', (ok) => { if (!dead) out('conn').className = `dot ${ok ? 'ok' : 'bad'}`; });
  out('conn').className = `dot ${sync.connected ? 'ok' : 'bad'}`;
  presence = sync.presence || [];
  setTab(tab);
  drawPresence();
  drawRecipients();
  drawMute();
  drawMessages();
  drawState();

  const ready = loadRenderer().then((mod) => {
    if (dead) return;
    R = mod;
    const mk = (name, kind) => {
      const host = q(`[data-host=${name}]`);
      const stage = R.createStage(host, { interactive: false, fit: 'contain' });
      return { stage, player: createPlayer(stage, host, R, { kind }) };
    };
    pv = mk('pv', 'preview');
    pg = mk('pg', 'program');
    pvOvKey = null;
    thumbs.clear(); out('strip').innerHTML = '';
    out('tempGrid').dataset.sig = '';
    drawState();
  });

  return {
    ready,
    refresh: drawState,
    destroy() {
      dead = true;
      clearInterval(timer);
      for (const t of ovTimers.values()) clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      pv?.stage.destroy?.(); pg?.stage.destroy?.();
      root.innerHTML = '';
      root.classList.remove('st');
    },
  };
}
