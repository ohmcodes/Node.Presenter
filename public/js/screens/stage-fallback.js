// Minimal stand-in for public/js/render/renderer.js (same API, see docs/ARCHITECTURE.md §7).
// Used only when the real renderer fails to load: draws the slide title in a letterboxed 16:9 box,
// so the live screens and studio keep working while the renderer is missing or broken.
const css = (el, s) => Object.assign(el.style, s);
// DOMParser documents are inert: no image loads, no event handlers (a live-document div would fire onerror).
const textOf = (html) => (new DOMParser().parseFromString(`<body>${String(html || '')}</body>`, 'text/html').body.textContent || '').trim();

function slideLabel(slide) {
  if (!slide) return '';
  if (slide.title) return slide.title;
  const t = (slide.elements || []).find((e) => e.type === 'text' && e.content);
  return t ? textOf(t.content).slice(0, 120) : '';
}

function bgOf(slide, deck) {
  const b = slide?.background || deck?.settings?.background;
  if (!b) return '#05070d';
  if (b.type === 'color' || b.type === 'gradient') return b.value;
  if (b.type === 'image') return `#000 center / ${b.fit || 'cover'} no-repeat url("${String(b.value).replace(/"/g, '')}")`;
  return '#05070d';
}

export function applyDeckTheme(el, deck) {
  if (!el || !deck) return;
  const s = deck.settings || {};
  el.style.setProperty('--deck-accent', s.accent || '#00e5ff');
  el.style.setProperty('--deck-text', '#ffffff');
  el.style.setProperty('--deck-font-heading', `'${s.fontHeading || 'Orbitron'}', sans-serif`);
  el.style.setProperty('--deck-font-body', `'${s.fontBody || 'Inter'}', sans-serif`);
}

export function loadDeckFonts() { /* fallback: uses the app fonts already loaded by theme.css */ }

function box(host) {
  const frame = document.createElement('div');
  css(frame, { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center', overflow: 'hidden' });
  const stage = document.createElement('div');
  css(stage, { position: 'relative', width: '100%', maxHeight: '100%', aspectRatio: '16 / 9', overflow: 'hidden', containerType: 'size', background: '#05070d' });
  frame.appendChild(stage);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(frame);
  // keep 16:9 letterboxed inside any host shape
  const fit = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (w / h > 16 / 9) css(stage, { width: `${h * 16 / 9}px`, height: `${h}px` });
    else css(stage, { width: `${w}px`, height: `${w * 9 / 16}px` });
  };
  const ro = new ResizeObserver(fit); ro.observe(host); fit();
  return { frame, stage, ro };
}

function paint(stage, slide, deck) {
  stage.innerHTML = '';
  stage.style.background = bgOf(slide, deck);
  const t = document.createElement('div');
  css(t, { position: 'absolute', inset: '8%', display: 'grid', placeItems: 'center', textAlign: 'center', color: 'var(--deck-text, #fff)',
    font: '700 6cqw/1.15 var(--deck-font-heading, Orbitron, sans-serif)', textShadow: '0 0 2cqw rgba(0,0,0,.5)' });
  t.textContent = slideLabel(slide);
  stage.appendChild(t);
}

export function renderThumb(slide, deck) {
  const el = document.createElement('div');
  css(el, { position: 'relative', width: '100%', aspectRatio: '16 / 9', overflow: 'hidden', containerType: 'size', background: bgOf(slide, deck), borderRadius: '4px' });
  const t = document.createElement('div');
  css(t, { position: 'absolute', inset: '6%', display: 'grid', placeItems: 'center', textAlign: 'center', color: '#fff', font: '600 9cqw/1.1 Inter, sans-serif', overflow: 'hidden' });
  t.textContent = slideLabel(slide);
  el.appendChild(t);
  return el;
}

export function createStage(host) {
  const { frame, stage, ro } = box(host);
  const content = document.createElement('div');
  css(content, { position: 'absolute', inset: '0', transition: 'opacity .3s' });
  stage.appendChild(content);
  const overlays = document.createElement('div');
  css(overlays, { position: 'absolute', inset: '0', pointerEvents: 'none', color: '#fff', font: '600 2.2cqw/1.2 Inter, sans-serif', zIndex: 5 });
  stage.appendChild(overlays);
  const black = document.createElement('div');
  css(black, { position: 'absolute', inset: '0', background: '#000', opacity: '0', transition: 'opacity .4s', zIndex: 10, pointerEvents: 'none' });
  stage.appendChild(black);
  const hold = document.createElement('div');
  css(hold, { position: 'absolute', inset: '0', background: '#05070d', display: 'none', placeItems: 'center', color: '#fff', font: '700 5cqw Orbitron, sans-serif', zIndex: 9 });
  stage.appendChild(hold);
  let current = null;

  return {
    render(slide, deck, { transition = null } = {}) {
      current = slide;
      const dur = transition && transition.type !== 'cut' ? Math.min(transition.duration || 400, 1500) : 0;
      if (dur) { content.style.transition = 'none'; content.style.opacity = '0'; paint(content, slide, deck); requestAnimationFrame(() => { content.style.transition = `opacity ${dur}ms`; content.style.opacity = '1'; }); }
      else { content.style.opacity = '1'; paint(content, slide, deck); }
    },
    setStep() { /* fallback has no animations */ },
    setBlackout(on) { black.style.opacity = on ? '1' : '0'; },
    setHold(on, deck) { hold.style.display = on ? 'grid' : 'none'; hold.textContent = deck?.title || ''; },
    setOverlays(o = {}, { now = Date.now() } = {}) {
      const parts = [];
      if (o.lowerThird?.visible) parts.push(`<div style="position:absolute;left:4%;bottom:12%;background:rgba(0,0,0,.7);padding:1cqw 2cqw;border-left:.5cqw solid var(--deck-accent,#00e5ff)"><div>${esc(o.lowerThird.title)}</div><div style="font-size:1.6cqw;opacity:.8">${esc(o.lowerThird.subtitle)}</div></div>`);
      if (o.ticker?.visible) parts.push(`<div style="position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.8);padding:.6cqw 2cqw;white-space:nowrap;overflow:hidden">${esc(o.ticker.text)}</div>`);
      if (o.clock?.visible) parts.push(`<div style="position:absolute;right:2%;top:3%">${new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>`);
      if (o.countdown?.visible && o.countdown.endsAt) {
        const left = Math.max(0, Math.round((o.countdown.endsAt - now) / 1000));
        parts.push(`<div style="position:absolute;left:2%;top:3%">${esc(o.countdown.label)} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</div>`);
      }
      overlays.innerHTML = parts.join('');
    },
    element() { return null; },
    get slide() { return current; },
    destroy() { ro.disconnect(); frame.remove(); },
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
