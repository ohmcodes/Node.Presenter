// Template gallery modal: backgrounds, layouts, themes, text styles, graphics and the deck's media.
// Each tab has a default action; callers can pass onPick to use the gallery as a picker instead.
import { renderThumb } from '../render/renderer.js';
import { sanitizeSvg } from '../render/sanitize.js';
import { store, withNewIds, blankSlide, clone } from './state.js';
import { ops } from './ops.js';
import { h, modal, toggle } from './ui.js';

const TABS = [['backgrounds', 'Backgrounds'], ['layouts', 'Layouts'], ['themes', 'Themes'], ['textStyles', 'Text styles'], ['graphics', 'Graphics'], ['media', 'Media']];

const sample = (els, extra = {}) => ({ id: 'preview', elements: els.map((e, i) => ({ id: `p${i}`, rotate: 0, z: 1, opacity: 1, props: {}, animations: [], style: {}, content: '', ...e })), ...extra });

export function applyTheme(theme) {
  store.editSettings({ ...clone(theme.settings || {}), theme: theme.id });
}

export function applyTextStyle(preset, els = store.selectedEls().filter((e) => e.type === 'text' || e.type === 'shape')) {
  if (!els.length) {
    ops.add('text', { w: 1200, h: 220, content: 'Your text', style: { fontSize: 110, align: 'center', valign: 'middle', ...clone(preset.style), textStyle: preset.id } });
    return;
  }
  store.editSlide(() => {
    for (const e of els) {
      // Reset look-related keys, keep layout keys (size, alignment) chosen by the user.
      for (const k of ['fontFamily', 'fontWeight', 'italic', 'underline', 'color', 'effect', 'effectColor', 'effectColor2', 'letterSpacing', 'shadow', 'curve']) delete e.style[k];
      Object.assign(e.style, clone(preset.style), { textStyle: preset.id });
    }
  }, { elIds: els.map((e) => e.id) });
}

export function insertGraphic(g) {
  if (g.category === 'icons') return ops.add('icon', { w: 200, h: 200, style: { color: 'var(--deck-accent)' }, props: { name: g.id.replace(/^icon-/, '') } });
  const vb = (g.svg.match(/viewBox="([^"]+)"/)?.[1] || '0 0 100 100').split(/\s+/).map(Number);
  const ratio = vb[2] / vb[3] || 1;
  const w = ratio >= 1 ? 600 : Math.round(600 * ratio), hh = ratio >= 1 ? Math.round(600 / ratio) : 600;
  return ops.add('svg', { w, h: hh, style: { color: 'var(--deck-accent)' }, props: { graphic: g.id } });
}

export function insertMedia(item, at) {
  const t = String(item.type || '');
  const kind = t.startsWith('video/') ? 'video' : t.startsWith('audio/') ? 'audio' : 'image';
  const base = at ? { x: Math.round(at.x - 400), y: Math.round(at.y - 225) } : {};
  if (kind === 'audio') return ops.add('audio', { ...base, w: 600, h: 80, props: { src: item.url, autoplay: true, loop: false, muted: false, controls: true } });
  if (kind === 'video') return ops.add('video', { ...base, w: 1280, h: 720, style: { radius: 16 }, props: { src: item.url, fit: 'contain', autoplay: true, loop: true, muted: true, controls: false } });
  return ops.add('image', { ...base, w: 800, h: 450, style: { radius: 12 }, props: { src: item.url, fit: 'contain', alt: item.name || '' } });
}

export function openGallery(tab = 'backgrounds', { onPick = null, title = 'Template gallery' } = {}) {
  const m = modal(title, { wide: true });
  const cat = store.catalog || {};
  const tabsEl = h('div.tabs');
  const content = h('div.gallery-grid.scroll');
  let deckDefault = false;
  const extras = h('div.gallery-extras');
  m.body.append(tabsEl, extras, content);

  const pick = (kind, value) => {
    if (onPick) { onPick(kind, value); m.close(); return; }
    defaults[kind]?.(value);
    if (kind !== 'textStyles') m.close();
  };

  const defaults = {
    backgrounds: (b) => {
      const bg = { type: 'template', value: b.id };
      if (deckDefault) store.editSettings({ background: bg });
      else store.editSlide((s) => { s.background = bg; });
    },
    layouts: (l) => {
      const i = store.deck.slides.findIndex((s) => s.id === store.slideId);
      const ns = withNewIds(blankSlide(clone(l.slide)));
      store.editDeck((d) => { d.slides.splice(i + 1, 0, ns); });
      store.selectSlide(ns.id, false);
    },
    themes: applyTheme,
    textStyles: (t) => applyTextStyle(t),
    graphics: insertGraphic,
    media: (item) => insertMedia(item),
  };

  const tile = (label, preview, onClick, sub) => {
    const t = h('button.g-tile', { title: label }, h('div.g-prev', {}, preview), h('div.g-label', {}, h('span', { text: label }), sub ? h('small.muted', { text: sub }) : null));
    t.addEventListener('click', onClick);
    return t;
  };

  const render = {
    backgrounds() {
      extras.replaceChildren(onPick ? '' : toggle('Apply as deck default (all slides without their own background)', deckDefault, (v) => { deckDefault = v; }));
      for (const b of cat.backgrounds || []) content.append(tile(b.name, renderThumb(sample([], { background: { type: 'template', value: b.id } }), store.deck), () => pick('backgrounds', b), `${b.category} · ${b.tone}`));
    },
    layouts() {
      for (const l of cat.layouts || []) content.append(tile(l.name, renderThumb(sample(l.slide.elements || [], { background: l.slide.background || null }), store.deck), () => pick('layouts', l)));
    },
    themes() {
      const titleL = (cat.layouts || []).find((l) => l.id === 'title');
      for (const t of cat.themes || []) {
        const deck = { ...store.deck, settings: { ...store.deck.settings, ...t.settings, theme: t.id } };
        const s = sample(titleL ? clone(titleL.slide.elements) : [], {});
        if (s.elements[0]) s.elements[0].content = t.name;
        content.append(tile(t.name, renderThumb(s, deck), () => pick('themes', t), t.description));
      }
    },
    textStyles() {
      extras.replaceChildren(h('span.muted', { text: store.selectedEls().some((e) => e.type === 'text') ? 'Click a style to apply it to the selected text.' : 'Click a style to insert a new text box with it.' }));
      for (const t of cat.textStyles || []) {
        const s = sample([{ type: 'text', x: 60, y: 240, w: 1800, h: 600, content: t.name, style: { fontSize: 200, align: 'center', valign: 'middle', ...t.style, textStyle: t.id } }]);
        content.append(tile(t.name, renderThumb(s, store.deck), () => pick('textStyles', t)));
      }
    },
    graphics() {
      const cats = [...new Set((cat.graphics || []).map((g) => g.category))];
      let active = cats[0];
      const sub = h('div.tabs.sub');
      const fill = () => {
        content.innerHTML = '';
        sub.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === active));
        for (const g of (cat.graphics || []).filter((x) => x.category === active)) {
          const p = h('div.g-svg');
          const svg = sanitizeSvg(g.svg);
          if (svg) p.append(svg);
          content.append(tile(g.name, p, () => pick('graphics', g)));
        }
      };
      cats.forEach((c) => sub.append(h('button.tab', { 'data-c': c, text: c, on: { click: () => { active = c; fill(); } } })));
      extras.replaceChildren(sub);
      fill();
    },
    media() {
      const items = store.deck.media || [];
      if (!items.length) content.append(h('div.empty.muted', { text: 'No uploads yet — use Insert → Image / Video / Audio or drop files on the canvas.' }));
      for (const it of items) {
        const t = String(it.type);
        const prev = t.startsWith('image/') ? h('img', { src: it.url, alt: '', loading: 'lazy' }) : h('div.g-svg', { text: t.startsWith('video/') ? '🎬' : t.startsWith('audio/') ? '🔊' : '📄' });
        content.append(tile(it.name || it.id, prev, () => pick('media', it), `${Math.round((it.size || 0) / 1024)} KB`));
      }
    },
  };

  const show = (key) => {
    tabsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === key));
    content.innerHTML = '';
    extras.replaceChildren();
    render[key]?.();
  };
  for (const [k, label] of TABS) {
    if (onPick && onPick.only && !onPick.only.includes(k)) continue;
    tabsEl.append(h('button.tab', { 'data-k': k, text: label, on: { click: () => show(k) } }));
  }
  show(tab);
  return m;
}
