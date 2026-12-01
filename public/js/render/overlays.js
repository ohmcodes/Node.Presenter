// Broadcast-style overlays drawn above the slide: lower-third, ticker, clock, countdown, logo.
// Overlay state comes from the server (`state.overlays`, or `state.previewOverlays` on the studio's
// Preview monitor); this module only draws it. Shapes: docs/ARCHITECTURE.md → "Live state".
//   lowerThird { visible, title, subtitle, image, position }   position: one of POS9
//   ticker     { visible, text, label, showLabel, useLogo, position: 'top'|'middle'|'bottom' }
//   clock      { visible, position }
//   countdown  { visible, endsAt, label, position }
//   logo       { visible, image, position }
// Every new field is optional; missing ones fall back to the original look.
import { escapeHtml, safeUrl } from './sanitize.js';

const LOGO = '/assets/img/stagesync-logo.svg';
export const POS9 = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const DEFAULT_POS = { lowerThird: 'bottom-left', clock: 'top-right', countdown: 'center', logo: 'top-left' };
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

const posOf = (name, o) => (POS9.includes(o?.position) ? o.position : DEFAULT_POS[name]);
const imgUrl = (u) => (u ? safeUrl(String(u)) : '');

export function createOverlays(parent) {
  const root = document.createElement('div');
  root.className = 'ss-overlays';
  root.innerHTML = `
    <div class="ss-ov ss-ov-logo"><img src="${LOGO}" alt=""></div>
    <div class="ss-ov ss-ov-clock"></div>
    <div class="ss-ov ss-ov-countdown"><span class="ss-ov-label"></span><span class="ss-ov-time"></span></div>
    <div class="ss-ov ss-ov-lower"><div class="ss-ov-lower-bar"></div><img class="ss-ov-lower-img" alt="" hidden><div class="ss-ov-lower-text"><div class="ss-ov-title"></div><div class="ss-ov-sub"></div></div></div>
    <div class="ss-ov ss-ov-ticker"><div class="ss-ov-ticker-tag"><img class="ss-ov-ticker-logo" alt="" hidden><span class="ss-ov-ticker-label">LIVE</span></div><div class="ss-ov-ticker-track"><span class="ss-ov-ticker-text"></span></div></div>`;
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
  const setSrc = (img, url) => {
    if (img.getAttribute('src') !== url) { if (url) img.setAttribute('src', url); else img.removeAttribute('src'); }
    img.hidden = !url;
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
    // 9-grid positions (data-pos drives the CSS in render.css).
    q('.ss-ov-logo').dataset.pos = posOf('logo', current.logo);
    q('.ss-ov-clock').dataset.pos = posOf('clock', current.clock);
    q('.ss-ov-countdown').dataset.pos = posOf('countdown', current.countdown);
    q('.ss-ov-lower').dataset.pos = posOf('lowerThird', current.lowerThird);
    const tp = current.ticker?.position;
    q('.ss-ov-ticker').dataset.pos = tp === 'top' || tp === 'middle' ? tp : 'bottom';
    // A visible top / bottom ticker pushes the overlays on that edge out of its way.
    root.dataset.ticker = current.ticker?.visible ? q('.ss-ov-ticker').dataset.pos : '';
    // Two corner overlays in the same spot: the countdown moves below the clock.
    q('.ss-ov-countdown').classList.toggle('stacked', !!current.clock?.visible && posOf('clock', current.clock) === posOf('countdown', current.countdown));

    const logoSrc = imgUrl(current.logo?.image) || LOGO;
    setSrc(q('.ss-ov-logo img'), logoSrc);
    q('.ss-ov-logo').classList.toggle('custom', !!imgUrl(current.logo?.image));

    q('.ss-ov-title').textContent = current.lowerThird?.title || '';
    q('.ss-ov-sub').textContent = current.lowerThird?.subtitle || '';
    setSrc(q('.ss-ov-lower-img'), imgUrl(current.lowerThird?.image));
    q('.ss-ov-countdown .ss-ov-label').textContent = current.countdown?.label || '';

    // Ticker tag: a custom label (default "LIVE"), the deck logo instead, or nothing at all.
    const tk = current.ticker || {};
    const showTag = tk.showLabel !== false;
    const tag = q('.ss-ov-ticker-tag');
    tag.hidden = !showTag;
    tag.classList.toggle('logo', !!tk.useLogo);
    setSrc(q('.ss-ov-ticker-logo'), showTag && tk.useLogo ? logoSrc : '');
    const label = q('.ss-ov-ticker-label');
    label.textContent = tk.label == null ? 'LIVE' : String(tk.label);
    label.hidden = !!tk.useLogo || !label.textContent;
    if (showTag && !tk.useLogo && !label.textContent) tag.hidden = true;

    const text = String(tk.text || '');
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
