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
const TOGGLES = [
  ['onAir', 'ON AIR', 'Records stats and marks the show live'],
  ['followMode', 'Auto-follow', 'Selecting a slide puts it straight on air'],
  ['holdEdits', 'Hold edits', 'Edits to the on-air slide wait for Take or Push'],
];
const SCREEN_TOGGLES = [
  ['blackout', 'Blackout', 'B'],
  ['freeze', 'Freeze', 'Z'],
  ['hold', 'Hold screen', 'H'],
];
const TAB_KEY = 'ss_studio_tab';

export function mountStudio(root, sync) {
  let dead = false;
  let R = null;              // renderer module
  let pv = null, pg = null;  // { stage, player }
  const thumbs = new Map();  // `${temp}:${id}` -> { json, el }
  let tab = (() => { try { return localStorage.getItem(TAB_KEY) || 'temp'; } catch { return 'temp'; } })();
  let presence = [];
  let lastStateMsg = null;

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
      <header><span class="badge preview">PREVIEW</span><span class="st-mon-title" data-out="pvTitle"></span></header>
      <div class="st-screen"><div class="host" data-host="pv"></div></div>
      <footer>
        <button class="btn" data-emit="studio:previewPrev" title="Preview previous">◀</button>
        <span class="muted grow" data-out="pvMode"></span>
        <button class="btn" data-emit="studio:previewNext" title="Preview next">▶</button>
      </footer>
    </section>

    <section class="st-center glass">
      <label class="field">Transition
        <select data-in="trType"><option value="">Auto (slide / deck)</option>${TRANSITIONS.map((t) => `<option value="${t}">${t}</option>`).join('')}</select>
      </label>
      <label class="field">Duration <span data-out="trDur">600 ms</span>
        <input type="range" min="0" max="3000" step="50" value="600" data-in="trDuration">
      </label>
      <button class="st-take" data-act="take" title="Take preview to program (T)">TAKE</button>
      <button class="btn big st-cut" data-act="cut" title="Take with a hard cut">CUT</button>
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
      ${[['temp', 'Temp bin'], ['overlays', 'Overlays'], ['presenter', 'Presenter'], ['crew', 'Crew'], ['stats', 'Stats'], ['keys', 'Hotkeys']]
        .map(([k, l]) => `<button class="st-tab" data-tab="${k}">${l}<span class="st-tab-n" data-count="${k}"></span></button>`).join('')}
    </nav>
    <div class="st-pane" data-pane="temp">
      <p class="st-explain" data-out="tempExplain"></p>
      <div class="st-temp-grid" data-out="tempGrid"></div>
    </div>
    <div class="st-pane" data-pane="overlays">
      <div class="st-ov-grid">
        <fieldset><legend>Lower third</legend>
          <input data-ov="lt-title" placeholder="Title (e.g. speaker name)">
          <input data-ov="lt-sub" placeholder="Subtitle (e.g. role, company)">
          <div class="row"><button class="btn" data-ovact="lt-show">Show</button><button class="btn ghost" data-ovact="lt-hide">Hide</button><span class="st-ov-state" data-ovstate="lowerThird"></span></div>
        </fieldset>
        <fieldset><legend>Ticker</legend>
          <input data-ov="tk-text" placeholder="Scrolling text">
          <div class="row"><button class="btn" data-ovact="tk-show">Show</button><button class="btn ghost" data-ovact="tk-hide">Hide</button><span class="st-ov-state" data-ovstate="ticker"></span></div>
        </fieldset>
        <fieldset><legend>Countdown</legend>
          <div class="row"><input data-ov="cd-min" type="number" min="0.1" max="600" step="0.5" value="5" style="width:80px"><span class="muted">min</span><input data-ov="cd-label" placeholder="Label (e.g. Break ends in)" class="grow"></div>
          <div class="row"><button class="btn" data-ovact="cd-start">Start</button><button class="btn ghost" data-ovact="cd-hide">Hide</button><span class="st-ov-state" data-ovstate="countdown"></span></div>
        </fieldset>
        <fieldset><legend>Clock &amp; logo</legend>
          <div class="row"><button class="btn st-tog" data-ovtoggle="clock">Clock</button><button class="btn st-tog" data-ovtoggle="logo">Logo</button></div>
          <span class="muted" style="font-size:12px">The clock uses the server time, so every screen shows the same time.</span>
        </fieldset>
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
    <div class="st-pane" data-pane="crew"><div class="st-presence" data-out="presence"></div></div>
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
  const overlay = (name, data) => emit('overlay:set', { name, data });
  const sendMsg = (text) => emit('message:send', { text }).then((r) => { if (r?.ok && text) toast('Message sent to presenter', 'ok', 1500); });

  const setTab = (t) => {
    tab = t;
    try { localStorage.setItem(TAB_KEY, t); } catch { /* ignore */ }
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    root.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== t));
    if (t === 'stats') stats.load();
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
    if (d.crewDismiss) { try { sessionStorage.setItem(CREW_DISMISS, d.crewDismiss); } catch { /* ignore */ } return drawState(); }
    if (d.crewClear != null) return emit('message:crew', { text: '' });
    if (d.tempEdit) return window.dispatchEvent(new CustomEvent('ss:edit-slide', { detail: { slideId: d.tempEdit, temp: true } }));
    if (d.cdPreset) return setTempMinutes(d.cdId, Number(d.cdPreset));
    if (d.tempTakeCd) return takeWithCountdown(d.tempTakeCd);
    if (d.ovtoggle) return overlay(d.ovtoggle, { visible: !sync.state?.overlays?.[d.ovtoggle]?.visible });
    if (d.ovact) return overlayAct(d.ovact);
    if (d.tempPreview) return emit('studio:preview', { slideId: d.tempPreview, temp: true });
    if (d.tempTake) return airEmit('studio:temp', { slideId: d.tempTake, transition: pickedTransition() });
    if (d.slide) return emit('studio:preview', { slideId: d.slide, temp: d.temp === '1' });
    switch (d.act) {
      case 'take': return take();
      case 'cut': return cut();
      case 'push': return emit('studio:pushEdits');
      case 'share': return openShare(sync);
      case 'popup': return openLiveWindow(`${location.origin}/${sync.token}/live`);
      case 'msgSend': return sendMsg(q('[data-in=msg]').value.trim()).then(() => { q('[data-in=msg]').value = ''; });
      case 'msgClear': return sendMsg('');
      default:
    }
  });
  root.addEventListener('dblclick', async (e) => {
    const b = e.target.closest('[data-slide]');
    if (!b) return;
    await sync.emit('studio:preview', { slideId: b.dataset.slide, temp: b.dataset.temp === '1' });
    take();
  });
  q('[data-in=msg]').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); q('[data-act=msgSend]').click(); } });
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
  out('tempGrid').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.cdMin != null) setTempMinutes(t.dataset.cdMin, t.value);
    else if (t.dataset.tempText != null) setTempText(t.dataset.tempText, t.value);
  });
  out('tempGrid').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });

  q('[data-in=trType]').addEventListener('change', () => emit('studio:transition', { transition: pickedTransition() || null }));
  q('[data-in=trDuration]').addEventListener('input', (e) => { out('trDur').textContent = `${e.target.value} ms`; });
  q('[data-in=trDuration]').addEventListener('change', () => { if (q('[data-in=trType]').value) emit('studio:transition', { transition: pickedTransition() }); });

  function overlayAct(a) {
    const v = (k) => q(`[data-ov="${k}"]`).value;
    switch (a) {
      case 'lt-show': return overlay('lowerThird', { visible: true, title: v('lt-title'), subtitle: v('lt-sub') });
      case 'lt-hide': return overlay('lowerThird', { visible: false });
      case 'tk-show': return overlay('ticker', { visible: true, text: v('tk-text') });
      case 'tk-hide': return overlay('ticker', { visible: false });
      case 'cd-start': {
        const min = Math.max(0.05, Number(v('cd-min')) || 5);
        return overlay('countdown', { visible: true, endsAt: sync.serverNow() + Math.round(min * 60000), label: v('cd-label') });
      }
      case 'cd-hide': return overlay('countdown', { visible: false });
      default:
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
      <b>Take now</b> puts one on air and remembers the deck slide that was on air. The next <b>Next</b> from anyone
      ${resume ? 'goes <b>back to that same slide</b> (resume mode)' : 'continues with <b>the slide after it</b>'}; <b>Prev</b> goes back to it.
      Change this in deck settings (<i>Temp return</i>).`;
    const sig = JSON.stringify(list) + !!R;
    const grid = out('tempGrid');
    // Don't rebuild under the cursor: a re-render would drop what the crew member is typing.
    const typing = document.activeElement?.tagName === 'INPUT' && grid.contains(document.activeElement);
    if (grid.dataset.sig !== sig && !typing) {
      grid.dataset.sig = sig;
      grid.innerHTML = list.length ? '' : '<div class="muted">No temp slides yet. Add them in the editor\'s Temp bin (templates: Break, Q&amp;A, Sponsor, Technical difficulties…).</div>';
      for (const s of list) {
        const card = document.createElement('div');
        card.className = 'st-temp-card';
        card.dataset.id = s.id;
        card.append(thumbOf(s, deck));
        const id = esc(s.id);
        const main = mainTextEl(s);
        const cds = countdownEls(s);
        const min = Number(cds[0]?.props?.minutes) || 5;
        card.insertAdjacentHTML('beforeend', `<div class="row"><div class="ttl grow">${esc(s.title || 'Temp slide')}</div><button class="btn ghost icon" data-temp-edit="${id}" title="Edit this slide in the editor">✎ Edit</button></div>
          ${main ? `<input class="st-temp-text" data-temp-text="${id}" value="${esc(plainText(main.content))}" maxlength="300" title="Main text (Enter or leave the field to save)" aria-label="Main text">` : ''}
          ${cds.length ? `<div class="st-temp-cd"><span class="muted">Countdown</span><input type="number" min="0.1" max="600" step="0.5" value="${min}" data-cd-min="${id}" aria-label="Countdown minutes"><span class="muted">min</span>
            ${CD_PRESETS.map((p) => `<button class="btn tiny${p === min ? ' on' : ''}" data-cd-preset="${p}" data-cd-id="${id}">${p}</button>`).join('')}</div>` : ''}
          <div class="row"><button class="btn" data-temp-preview="${id}">Preview</button><button class="btn live grow" data-temp-take="${id}" title="Put on air now${cds.length ? ' (its countdown restarts unless the countdown overlay is running)' : ''}">Take now</button></div>
          ${cds.length ? `<button class="btn" data-temp-take-cd="${id}" title="Start the countdown overlay with these minutes and take this slide">Take + countdown overlay</button>` : ''}`);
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

    root.querySelectorAll('[data-toggle]').forEach((b) => b.classList.toggle('on', !!state[b.dataset.toggle]));
    q('[data-toggle=onAir]').classList.toggle('live', !!state.onAir);
    q('[data-toggle=blackout]').classList.toggle('danger', !!state.blackout);
    const push = q('[data-act=push]');
    push.classList.toggle('hidden', !state.holdEdits);
    push.classList.toggle('pending', !!state.pendingEdits);
    push.textContent = state.pendingEdits ? 'Push edits ●' : 'Push edits';

    out('pvTitle').textContent = posLabel(deck, state.preview);
    out('pgTitle').textContent = posLabel(deck, state.program);
    out('pvMode').textContent = state.followMode ? 'Auto-follow: clicks go straight to air' : state.previewMode === 'next' ? 'Auto: next position' : 'Manual pick';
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

    // overlays
    const ov = state.overlays || {};
    for (const [name, o] of Object.entries(ov)) {
      const s = q(`[data-ovstate="${name}"]`); if (s) { s.textContent = o.visible ? 'ON AIR' : ''; s.classList.toggle('on', !!o.visible); }
      const tg = q(`[data-ovtoggle="${name}"]`); if (tg) tg.classList.toggle('on', !!o.visible);
    }
    const fill = (k, v) => { const el = q(`[data-ov="${k}"]`); if (el && document.activeElement !== el && !el.value && v) el.value = v; };
    fill('lt-title', ov.lowerThird?.title); fill('lt-sub', ov.lowerThird?.subtitle); fill('tk-text', ov.ticker?.text); fill('cd-label', ov.countdown?.label);

    // message
    const m = state.message;
    if (m?.at !== lastStateMsg) {
      lastStateMsg = m?.at;
      out('msgCur').innerHTML = m ? `<span class="muted">On presenter screen:</span> <b>${esc(m.text)}</b>` : '<span class="muted">No message on the presenter screen.</span>';
    }

    // presenter → crew message: pulsing banner + tab badge until dismissed (per browser tab)
    const cm = state.crewMessage;
    const fresh = cm && String(cm.at) !== crewDismissed();
    const cb = out('crewMsg');
    if (fresh) {
      if (cb.dataset.at !== String(cm.at)) {
        cb.dataset.at = String(cm.at);
        const when = new Date(cm.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        cb.innerHTML = `<span class="st-crew-icon" aria-hidden="true">✉</span><span class="st-crew-from">From ${esc(cm.by?.name || 'presenter')} · ${when}</span>
          <b class="grow st-crew-text">${esc(cm.text)}</b><button class="btn" data-crew-dismiss="${esc(String(cm.at))}">Dismiss</button>`;
      }
    } else cb.dataset.at = '';
    cb.classList.toggle('hidden', !fresh);
    q('[data-tab=presenter]').classList.toggle('alert', !!fresh);
    q('[data-count=presenter]').textContent = fresh ? ' ●' : '';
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
    out('presence').innerHTML = list.length ? `<table><thead><tr><th>Role</th><th>Name</th><th>Access</th><th>Latency</th><th>Joined</th></tr></thead><tbody>${list.map((p) => `
      <tr class="${p.id === sync.socket?.id ? 'me' : ''}"><td><span class="badge st-role-${esc(p.role)}">${esc(p.role)}</span></td><td>${esc(p.name || '')}${p.id === sync.socket?.id ? ' <span class="muted">(you)</span>' : ''}</td>
      <td class="muted">${esc(p.access)}</td><td>${rtt(p.rtt)}</td><td class="muted">${new Date(p.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td></tr>`).join('')}</tbody></table>`
      : '<div class="muted">Nobody connected yet.</div>';
    q('[data-count=crew]').textContent = list.length ? ` ${list.length}` : '';
  }

  function tick() {
    if (dead) return;
    const now = sync.serverNow();
    pg?.player.tick(now);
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
  sync.on('presence', (list) => { if (dead) return; presence = list || []; drawPresence(); });
  sync.on('connection', (ok) => { if (!dead) out('conn').className = `dot ${ok ? 'ok' : 'bad'}`; });
  out('conn').className = `dot ${sync.connected ? 'ok' : 'bad'}`;
  setTab(tab);
  drawPresence();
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
      window.removeEventListener('keydown', onKey, true);
      pv?.stage.destroy?.(); pg?.stage.destroy?.();
      root.innerHTML = '';
      root.classList.remove('st');
    },
  };
}
