// Offline HTML player page (index.html of the "html" export).
// Why blob modules: browsers refuse ES module imports from file:// pages, so the renderer sources
// are embedded as text and linked through blob: URLs. A fetch shim answers /api/templates and the
// template SVGs from embedded copies, so the player works from disk and from any static host.
// If the renderer is unavailable, a tiny fallback renderer draws text, shapes, images and video.

const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Runs in the browser. Kept as a real function so it is syntax-checked with the server code.
/* eslint-disable no-undef */
function playerMain() {
  const read = (id) => JSON.parse(document.getElementById(id).textContent);
  const deck = read('ss-deck');
  const MODULES = read('ss-modules');
  const TEXT = read('ss-text');
  const VARS = read('ss-vars');
  const root = document.documentElement;
  for (const [k, v] of Object.entries(VARS)) root.style.setProperty(k, v);

  // Absolute server paths → paths relative to index.html.
  const rel = (u) => String(u).replace(/^\/(assets|media)\//, '$1/');
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const key = url.replace(location.href.replace(/[^/]*$/, ''), '/').replace(/^\.\//, '/');
    for (const k of [url, key, `/${key.replace(/^\//, '')}`]) {
      if (k in TEXT) return Promise.resolve(new Response(TEXT[k], { status: 200, headers: { 'content-type': k.endsWith('.svg') ? 'image/svg+xml' : 'application/json' } }));
    }
    return origFetch(typeof input === 'string' ? rel(input) : input, init);
  };
  // Renderer-injected @font-face / style urls that point at /assets → relative.
  const fixNode = (n) => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'STYLE' && /url\(\s*['"]?\/(assets|media)\//.test(n.textContent)) n.textContent = n.textContent.replace(/url\(\s*(['"]?)\/(assets|media)\//g, 'url($1$2/');
    for (const a of ['src', 'poster', 'href']) { const v = n.getAttribute?.(a); if (v && /^\/(assets|media)\//.test(v)) n.setAttribute(a, rel(v)); }
    const st = n.getAttribute?.('style');
    if (st && /url\(\s*['"]?\/(assets|media)\//.test(st)) n.setAttribute('style', st.replace(/url\(\s*(['"]?)\/(assets|media)\//g, 'url($1$2/'));
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') fixNode(m.target);
      else m.addedNodes.forEach((n) => { fixNode(n); n.querySelectorAll?.('*').forEach(fixNode); });
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'style', 'poster', 'href'] });

  function loadModules(entry) {
    const urls = {};
    const visiting = new Set();
    const resolve = (from, spec) => {
      if (spec.startsWith('/public/')) return spec.slice(8);
      if (spec.startsWith('/')) return spec.slice(1);
      return new URL(spec, `http://x/${from}`).pathname.slice(1);
    };
    const build = (p) => {
      if (urls[p]) return urls[p];
      if (visiting.has(p)) throw new Error(`circular import: ${p}`);
      visiting.add(p);
      const src = MODULES[p].replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\2/g, (m, kw, q, spec) => {
        if (!/^[./]/.test(spec)) return m;
        const r = resolve(p, spec);
        return r in MODULES ? `${kw}${q}${build(r)}${q}` : m;
      });
      urls[p] = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      return urls[p];
    };
    return import(build(entry));
  }

  // ---- Fallback renderer (used only when the real renderer cannot load) ----
  function fallbackStage(host) {
    const stage = document.createElement('div');
    stage.className = 'fb-stage';
    host.appendChild(stage);
    const fit = () => { const s = Math.min(host.clientWidth / 1920, host.clientHeight / 1080); stage.style.transform = `translate(${(host.clientWidth - 1920 * s) / 2}px, ${(host.clientHeight - 1080 * s) / 2}px) scale(${s})`; };
    addEventListener('resize', fit); fit();
    const css = (v) => String(v ?? '');
    return {
      render(slide) {
        stage.innerHTML = '';
        const bg = slide.background || deck.settings.background || {};
        stage.style.background = bg.type === 'image' ? `center/${bg.fit || 'cover'} no-repeat url("${rel(bg.value)}") var(--deck-bg)` : bg.type === 'color' || bg.type === 'gradient' ? css(bg.value) : 'var(--deck-bg)';
        for (const el of [...slide.elements].sort((a, b) => (a.z || 0) - (b.z || 0))) {
          const d = document.createElement('div');
          const st = el.style || {};
          Object.assign(d.style, { position: 'absolute', left: `${el.x}px`, top: `${el.y}px`, width: `${el.w}px`, height: `${el.h}px`, transform: `rotate(${el.rotate || 0}deg)`, opacity: el.opacity ?? 1 });
          if (el.type === 'text') {
            Object.assign(d.style, { color: css(st.color || 'var(--deck-text)'), fontSize: `${st.fontSize || 40}px`, fontFamily: css(st.fontFamily || 'var(--deck-font-body)'), fontWeight: st.fontWeight || 400, fontStyle: st.italic ? 'italic' : 'normal', textAlign: st.align || 'left', lineHeight: st.lineHeight || 1.2, display: 'flex', flexDirection: 'column', justifyContent: { middle: 'center', bottom: 'flex-end' }[st.valign] || 'flex-start', padding: `${st.padding || 0}px`, boxSizing: 'border-box' });
            d.innerHTML = el.content || '';
          } else if (el.type === 'shape') {
            Object.assign(d.style, { background: css(st.fill || 'var(--deck-accent)'), border: st.strokeWidth ? `${st.strokeWidth}px solid ${css(st.stroke)}` : '0', borderRadius: el.props?.shape === 'ellipse' ? '50%' : `${st.radius || 0}px`, boxSizing: 'border-box' });
            if (el.props?.shape === 'line') Object.assign(d.style, { background: 'none', border: 0, borderTop: `${st.strokeWidth || 4}px solid ${css(st.stroke || st.fill || 'var(--deck-text)')}`, top: `${el.y + el.h / 2}px`, height: '0' });
          } else if (el.type === 'image' || el.type === 'video') {
            const m = document.createElement(el.type === 'image' ? 'img' : 'video');
            m.src = rel(el.props?.src || '');
            Object.assign(m.style, { width: '100%', height: '100%', objectFit: el.props?.fit || 'contain' });
            if (el.type === 'video') { m.controls = !!el.props?.controls; m.autoplay = !!el.props?.autoplay; m.loop = !!el.props?.loop; m.muted = !!el.props?.muted; m.playsInline = true; }
            d.appendChild(m);
          } else if (el.type === 'audio') {
            const a = document.createElement('audio'); a.src = rel(el.props?.src || ''); a.controls = true; d.appendChild(a);
          }
          stage.appendChild(d);
        }
      },
      setStep() {},
      setBlackout(on) { stage.style.visibility = on ? 'hidden' : 'visible'; },
    };
  }

  const slides = deck.slides.filter((s) => !s.hidden);
  const host = document.getElementById('stage');
  const counter = document.getElementById('counter');
  const stepsOf = (s) => (s.elements || []).reduce((n, e) => n + (e.animations || []).filter((a) => (a.trigger || 'click') === 'click').length, 0);
  let stage; let R = null; let i = 0; let step = 0; let blackout = false; let timer = null;

  function show(n, { back = false, animate = true } = {}) {
    if (!slides.length) return;
    i = Math.max(0, Math.min(slides.length - 1, n));
    const s = slides[i];
    step = back ? stepsOf(s) : 0;
    stage.render(s, deck, { step, animate, transition: animate ? s.transition || deck.settings.transition : null });
    counter.textContent = `${i + 1} / ${slides.length}`;
    history.replaceState(null, '', `#${i + 1}`);
    clearTimeout(timer);
    if (s.duration) timer = setTimeout(next, s.duration);
  }
  function next() {
    if (step < stepsOf(slides[i])) { step++; stage.setStep?.(step, { animate: true }); return; }
    if (i < slides.length - 1) show(i + 1); else if (deck.settings.loop) show(0);
  }
  function prev() {
    if (step > 0) { step--; stage.setStep?.(step, { animate: false }); return; }
    if (i > 0) show(i - 1, { back: true });
  }
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'd', 'D', 'n', 'N'].includes(k)) { e.preventDefault(); next(); } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'a', 'A', 'p', 'P'].includes(k)) { e.preventDefault(); prev(); } else if (k === 'Home') show(0);
    else if (k === 'End') show(slides.length - 1);
    else if (k === 'f' || k === 'F') fullscreen();
    else if (k === 'b' || k === 'B' || k === '.') { blackout = !blackout; stage.setBlackout?.(blackout); }
  });
  host.addEventListener('click', (e) => { if (!e.target.closest('a,video,audio,button')) next(); });
  host.addEventListener('contextmenu', (e) => { e.preventDefault(); prev(); });
  host.addEventListener('dblclick', (e) => e.preventDefault());
  document.getElementById('fs').addEventListener('click', (e) => { e.stopPropagation(); fullscreen(); });

  (async () => {
    try {
      if (!MODULES['js/render/renderer.js']) throw new Error('renderer not bundled');
      R = await loadModules('js/render/renderer.js');
      stage = R.createStage(host, { interactive: false, fit: 'contain' });
      R.loadDeckFonts?.(deck);
      R.applyDeckTheme?.(host, deck);
    } catch (e) {
      console.warn('StageSync player: using the fallback renderer.', e);
      stage = fallbackStage(host);
    }
    show((parseInt(location.hash.slice(1), 10) || 1) - 1, { animate: false });
  })();
}
/* eslint-enable no-undef */

export function playerHtml({ title, deck, modules = {}, text = {}, vars = {}, styles = [] }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="StageSync offline player">
<title>${escHtml(title)}</title>
${styles.map((s) => `<link rel="stylesheet" href="${escHtml(s)}">`).join('\n')}
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  #stage { position: fixed; inset: 0; cursor: pointer; }
  .fb-stage { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; overflow: hidden; background: var(--deck-bg); }
  .fb-stage p { margin: 0 0 .3em; }
  #hud { position: fixed; right: 12px; bottom: 10px; display: flex; gap: 8px; align-items: center; font: 12px system-ui, sans-serif; color: #fff; opacity: 0; transition: opacity .3s; z-index: 10; }
  body:hover #hud { opacity: .7; }
  #hud button { background: rgba(0,0,0,.5); color: #fff; border: 1px solid rgba(255,255,255,.3); border-radius: 6px; padding: 4px 8px; cursor: pointer; }
</style>
</head>
<body>
<div id="stage" aria-label="Slides — arrows, space, A/D, click or right-click to navigate, F for fullscreen"></div>
<div id="hud"><span id="counter"></span><button id="fs" type="button" title="Fullscreen (F)">⛶</button></div>
<script type="application/json" id="ss-deck">${json(deck)}</script>
<script type="application/json" id="ss-modules">${json(modules)}</script>
<script type="application/json" id="ss-text">${json(text)}</script>
<script type="application/json" id="ss-vars">${json(vars)}</script>
<script type="module">(${playerMain.toString()})();</script>
</body>
</html>
`;
}
