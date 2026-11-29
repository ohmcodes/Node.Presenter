// Broadcast-style overlays drawn above the slide: lower-third, ticker, clock, countdown, logo.
// Overlay state comes from the server (`state.overlays`); this module only draws it.
import { escapeHtml } from './sanitize.js';

const LOGO = '/assets/img/stagesync-logo.svg';
const pad = (n) => String(n).padStart(2, '0');

export function fmtClock(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtCountdown(msLeft) {
  const s = Math.max(0, Math.ceil(msLeft / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export function createOverlays(parent) {
  const root = document.createElement('div');
  root.className = 'ss-overlays';
  root.innerHTML = `
    <div class="ss-ov ss-ov-logo"><img src="${LOGO}" alt=""></div>
    <div class="ss-ov ss-ov-clock"></div>
    <div class="ss-ov ss-ov-countdown"><span class="ss-ov-label"></span><span class="ss-ov-time"></span></div>
    <div class="ss-ov ss-ov-lower"><div class="ss-ov-lower-bar"></div><div class="ss-ov-lower-text"><div class="ss-ov-title"></div><div class="ss-ov-sub"></div></div></div>
    <div class="ss-ov ss-ov-ticker"><div class="ss-ov-ticker-tag">LIVE</div><div class="ss-ov-ticker-track"><span class="ss-ov-ticker-text"></span></div></div>`;
  parent.appendChild(root);
  const q = (s) => root.querySelector(s);
  let current = {};
  let offset = 0;
  let timer = null;

  const tick = () => {
    const now = Date.now() + offset;
    if (current.clock?.visible) q('.ss-ov-clock').textContent = fmtClock(now);
    if (current.countdown?.visible) q('.ss-ov-countdown .ss-ov-time').textContent = fmtCountdown((Number(current.countdown.endsAt) || now) - now);
  };

  function set(overlays = {}, { now } = {}) {
    current = overlays || {};
    // `now` may be the server time (number) or a function returning it; we keep the offset.
    const t = typeof now === 'function' ? now() : now;
    if (Number.isFinite(t)) offset = t - Date.now();
    const vis = (cls, on) => q(cls).classList.toggle('on', !!on);
    vis('.ss-ov-logo', current.logo?.visible);
    vis('.ss-ov-clock', current.clock?.visible);
    vis('.ss-ov-countdown', current.countdown?.visible);
    vis('.ss-ov-lower', current.lowerThird?.visible);
    vis('.ss-ov-ticker', current.ticker?.visible);
    q('.ss-ov-title').textContent = current.lowerThird?.title || '';
    q('.ss-ov-sub').textContent = current.lowerThird?.subtitle || '';
    q('.ss-ov-countdown .ss-ov-label').textContent = current.countdown?.label || '';
    const text = String(current.ticker?.text || '');
    const tt = q('.ss-ov-ticker-text');
    if (tt.dataset.text !== text) {
      tt.dataset.text = text;
      // Two copies → seamless marquee; speed scales with text length.
      tt.innerHTML = `${escapeHtml(text)}<span class="ss-ov-sep">◆</span>${escapeHtml(text)}<span class="ss-ov-sep">◆</span>`;
      tt.style.animationDuration = `${Math.max(12, text.length * 0.28)}s`;
    }
    const needTick = current.clock?.visible || current.countdown?.visible;
    if (needTick && !timer) timer = setInterval(tick, 250);
    if (!needTick && timer) { clearInterval(timer); timer = null; }
    tick();
  }

  return { root, set, get offset() { return offset; }, destroy() { clearInterval(timer); root.remove(); } };
}
