// Inspector → Slide and Deck panels (background, transition, timing, canvas frame, theme, mode…).
import { store, clone } from './state.js';
import { h, field, numInput, textInput, selectInput, colorInput, toggle, rangeInput, section } from './ui.js';
import { openGallery, applyTheme } from './gallery.js';
import { fontOptions } from './inspector.js';
import { uploadFiles, pickFiles } from './insert.js';
import { frameOf } from '../render/renderer.js';
import { TRANSITIONS, openTransitionPreview } from './transitionpreview.js';
const GRADIENTS = ['linear-gradient(135deg,#00e5ff,#7c4dff)', 'linear-gradient(160deg,#ff2bd6,#ff7a3d)', 'radial-gradient(circle at 30% 20%,#1b1f4a,#05060f 70%)', 'linear-gradient(180deg,#0f172a,#020617)', 'linear-gradient(135deg,#e0fff4,#c8f1ff)'];

// Background editor shared by slide (nullable = inherit) and deck default.
function backgroundEditor(bg, onChange, { inherit = false } = {}) {
  const b = bg || null;
  const type = b?.type || (inherit ? '' : 'color');
  const typeSel = selectInput(type, [...(inherit ? [['', 'Inherit deck']] : []), ['template', 'Template'], ['color', 'Colour'], ['gradient', 'Gradient'], ['image', 'Image'], ['video', 'Video']], (t) => {
    if (!t) return onChange(null);
    const defaults = { template: 'neon-grid', color: '#05060f', gradient: GRADIENTS[0], image: '', video: '' };
    onChange({ type: t, value: defaults[t], fit: 'cover', dim: 0 });
  });
  const kids = [field('Type', typeSel)];
  const upd = (patch) => onChange({ ...b, ...patch });
  if (b?.type === 'template') {
    const name = store.catalog?.backgrounds.find((x) => x.id === b.value)?.name || b.value;
    kids.push(field('Template', h('button.btn.tiny', { text: `${name} — change…`, on: { click: () => openGallery('backgrounds', { onPick: (k, x) => upd({ value: x.id }), title: 'Choose background' }) } })));
  }
  if (b?.type === 'color') kids.push(field('Colour', colorInput(b.value, (v) => upd({ value: v || '#000000' }), { allowClear: false }), { wide: true }));
  if (b?.type === 'gradient') kids.push(field('CSS gradient', textInput(b.value, (v) => upd({ value: v }), { live: false }), { wide: true }), h('div.btn-row.wide', {}, ...GRADIENTS.map((g) => h('button.swatch.big', { style: { background: g }, title: g, on: { click: () => upd({ value: g }) } }))));
  if (b?.type === 'image' || b?.type === 'video') {
    kids.push(field('URL', h('div.row', {}, textInput(b.value, (v) => upd({ value: v.trim() }), { live: false }),
      h('button.btn.tiny', { text: 'Upload', on: { click: async () => { const f = await pickFiles(`${b.type}/*`, { multiple: false }); if (!f.length) return; const [it] = await uploadFiles(f); if (it) upd({ value: it.url }); } } })), { wide: true }));
    kids.push(field('Fit', selectInput(b.fit || 'cover', ['cover', 'contain'], (v) => upd({ fit: v }))));
  }
  if (b) kids.push(field('Dim', rangeInput(b.dim || 0, (v) => upd({ dim: v }), { min: 0, max: 0.9, step: 0.05 })));
  return kids;
}

function transitionEditor(tr, onChange, { inherit = false } = {}) {
  // "▶ Preview" plays the effective transition (this one, or the deck default when inheriting) from the
  // previous slide to the current one; the modal also previews any transition on hover and can pick one.
  const effective = () => tr || store.deck.settings.transition || { type: 'fade', duration: 500 };
  return [
    field('Transition', selectInput(tr?.type || '', [...(inherit ? [['', 'Inherit deck']] : []), ...TRANSITIONS.map((t) => [t, t])], (v) => onChange(v ? { type: v, duration: tr?.duration || 500 } : null))),
    tr ? field('Duration ms', numInput(tr.duration ?? 500, (v) => onChange({ ...tr, duration: v ?? 500 }), { min: 0, step: 50 })) : null,
    h('button.btn.tiny.wide', { text: '▶ Preview transition', title: 'Play it from the previous slide to this one. Hover the options in the preview to compare.',
      on: { click: () => openTransitionPreview({ transition: effective(), onPick: (t) => onChange(t), title: inherit ? 'Slide transition' : 'Default transition' }) } }),
  ];
}

export function slidePanel() {
  const s = store.currentSlide();
  if (!s) return [];
  const set = (key, fn) => store.editSlide(fn, { coalesce: `slide:${key}` });
  const out = [];
  out.push(section(store.temp ? 'Temp slide' : 'Slide',
    field('Title', textInput(s.title, (v) => set('title', (x) => { x.title = v; })), { wide: true }),
    store.temp ? null : field('Section', textInput(s.section || '', (v) => store.editDeck((d) => { const x = d.slides.find((y) => y.id === s.id); if (x) x.section = v.trim() || null; }, { coalesce: 'section' }), { live: false })),
    field('Auto-advance (s)', numInput(s.duration ? s.duration / 1000 : null, (v) => set('duration', (x) => { x.duration = v ? Math.round(v * 1000) : null; }), { min: 0, step: 0.5, placeholder: 'manual' })),
    store.temp ? null : toggle('Hidden (skipped in show)', s.hidden, (v) => store.editDeck((d) => { const x = d.slides.find((y) => y.id === s.id); if (x) x.hidden = v; }))));
  out.push(section('Background', ...backgroundEditor(s.background, (bg) => set('bg', (x) => { x.background = bg; }), { inherit: true })));
  out.push(section('Transition in', ...transitionEditor(s.transition, (tr) => set('tr', (x) => { x.transition = tr; }), { inherit: true })));
  if (store.deck.settings.mode === 'canvas' && !store.temp) {
    const idx = store.deck.slides.findIndex((x) => x.id === s.id);
    const f = frameOf(s, idx);
    const cs = (k, v) => set(`canvas.${k}`, (x) => { x.canvas = { ...frameOf(x, idx), [k]: v ?? (k === 'scale' ? 1 : 0) }; });
    out.push(section('Canvas frame', field('X', numInput(f.x, (v) => cs('x', v))), field('Y', numInput(f.y, (v) => cs('y', v))),
      field('Scale', numInput(f.scale, (v) => cs('scale', v), { step: 0.05, min: 0.01 })), field('Rotate°', numInput(f.rotate, (v) => cs('rotate', v))),
      h('p.hint.wide.muted', { text: 'World coordinates. A frame with scale 0.2 placed inside another frame is “zoomed into” during the show.' }),
      h('button.btn.tiny.wide', { text: 'Reset to grid position', on: { click: () => set('canvas', (x) => { x.canvas = null; }) } })));
  }
  return out;
}

export function deckPanel() {
  const d = store.deck;
  const st = d.settings;
  const themes = store.catalog?.themes || [];
  const setS = (patch) => store.editSettings(patch);
  return [
    section('Presentation',
      field('Title', textInput(d.title, (v) => store.editSettings({}, v), { live: false }), { wide: true }),
      field('Theme', h('div.row', {}, selectInput(st.theme, themes.map((t) => [t.id, t.name]), (v) => { const t = themes.find((x) => x.id === v); if (t) applyTheme(t); }), h('button.btn.tiny', { text: 'Try theme…', title: 'Preview themes on the current slide before applying', on: { click: () => openGallery('themes', { title: 'Try a theme' }) } })), { wide: true }),
      field('Accent', colorInput(st.accent, (v) => setS({ accent: v || '#00e5ff' }), { allowClear: false }), { wide: true }),
      field('Heading font', selectInput(st.fontHeading, fontOptions().slice(3), (v) => setS({ fontHeading: v }))),
      field('Body font', selectInput(st.fontBody, fontOptions().slice(3), (v) => setS({ fontBody: v })))),
    section('Show',
      field('Mode', selectInput(st.mode || 'slides', [['slides', 'Slides'], ['canvas', 'Canvas (zoom world)']], (v) => setS({ mode: v }))),
      field('After a temp slide, Next…', selectInput(st.tempReturn || 'next', [['next', 'goes to the following slide'], ['resume', 'resumes the interrupted slide']], (v) => setS({ tempReturn: v })), { wide: true }),
      toggle('Loop at the end', !!st.loop, (v) => setS({ loop: v })),
      // settings.publicDownload (default true): viewers on /view and /live may download an HTML copy.
      toggle('Allow viewers to download this presentation', st.publicDownload !== false, (v) => setS({ publicDownload: v }))),
    section('Default background', ...backgroundEditor(st.background, (bg) => setS({ background: bg || { type: 'color', value: 'var(--deck-bg)' } }))),
    section('Default transition', ...transitionEditor(st.transition, (tr) => setS({ transition: tr || { type: 'cut', duration: 0 } }))),
    section('Apply to all slides', h('button.btn.tiny.wide', { text: 'Clear per-slide backgrounds & transitions', on: { click: () => store.editDeck((dd) => { dd.slides.forEach((x) => { x.background = null; x.transition = null; }); }) } })),
  ].map((x) => x);
}

export { clone };
