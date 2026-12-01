// Right panel: tabs Design (element list + selected elements, or quick insert) · Animate · Slide · Deck.
// Panels are rebuilt from the store; while the user is typing in a field we skip rebuilds so focus and
// caret position are never lost.
import { store } from './state.js';
import { ops } from './ops.js';
import { h, field, numInput, textInput, selectInput, colorInput, toggle, rangeInput, section, debounce } from './ui.js';
import { EFFECTS, TWO_COLOR_EFFECTS } from '../render/effects.js';
import { parseTable } from '../render/elements.js';
import { openGallery, applyTextStyle } from './gallery.js';
import { mountAnimPanel } from './animpanel.js';
import { slidePanel, deckPanel } from './slidepanel.js';
import { uploadFiles, pickFiles, insert, openEmoji } from './insert.js';
import { elementListPanel } from './elementlist.js';

const SHADOWS = [['', 'None'], ['0 8px 24px rgba(0,0,0,.35)', 'Soft'], ['0 20px 60px rgba(0,0,0,.55)', 'Strong'], ['0 0 30px var(--deck-accent)', 'Glow'], ['6px 6px 0 rgba(0,0,0,.6)', 'Hard']];
const WEIGHTS = [['', 'Default'], ['300', 'Light'], ['400', 'Regular'], ['600', 'Semibold'], ['700', 'Bold'], ['900', 'Black']];
const TYPE_LABEL = { text: 'Text', shape: 'Shape', image: 'Image', video: 'Video', audio: 'Audio', embed: 'Embed', code: 'Code', chart: 'Chart', table: 'Table', icon: 'Icon', svg: 'Graphic' };

export function fontOptions() {
  const fonts = (store.catalog?.fonts || []).map((f) => [f.family, f.family]);
  return [['', 'Default'], ['var(--deck-font-heading)', 'Theme heading'], ['var(--deck-font-body)', 'Theme body'], ...fonts];
}

export function mountInspector(root) {
  const tabs = h('div.tabs.insp-tabs');
  const body = h('div.insp-body.scroll');
  root.append(tabs, body);
  const TABS = [['design', 'Design'], ['animate', 'Animate'], ['slide', 'Slide'], ['deck', 'Deck']];
  let tab = 'design';
  for (const [k, l] of TABS) tabs.append(h('button.tab', { 'data-k': k, text: l, on: { click: () => { tab = k; build(true); } } }));
  const anim = mountAnimPanel();

  function build(force = false) {
    if (!force && body.contains(document.activeElement) && document.activeElement !== body) return;
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    const scroll = body.scrollTop;
    body.innerHTML = '';
    if (!store.deck) return;
    // Design: the slide's element list (collapsible) on top, then the selected element's properties, or
    // quick-insert buttons when nothing is selected. Slide settings live in the Slide tab only.
    if (tab === 'design') body.append(elementListPanel(), ...(store.selection.length ? elementPanel() : insertPanel()));
    if (tab === 'animate') body.append(...anim.build());
    if (tab === 'slide') body.append(...slidePanel());
    if (tab === 'deck') body.append(...deckPanel());
    body.scrollTop = scroll;
  }
  const soon = debounce(() => build(false), 120);

  store.on('selection', () => { if (tab === 'design' || tab === 'animate') build(true); });
  store.on('select', () => build(true));
  store.on('slide', soon);
  store.on('deck', soon);
  store.on('catalog', () => build(true));
  store.on('show-inspector', (k) => { tab = k; build(true); });
  return { build };
}

// ---- nothing selected: quick insert ----------------------------------------------------------------
function insertPanel() {
  const b = (icon, label, fn, title = label) => h('button.btn.tiny.qi', { type: 'button', title, on: { click: (e) => fn(e) } }, h('span.qi-icon', { text: icon }), h('span', { text: label }));
  return [
    section('Quick insert',
      h('div.qi-grid.wide', {},
        b('H', 'Heading', insert.heading), b('T', 'Text', insert.text), b('•', 'Bullets', insert.bullets),
        b('🖼', 'Image', insert.image, 'Upload an image'), b('◆', 'Shape', () => insert.shape('rect')), b('●', 'Circle', () => insert.shape('ellipse')),
        b('▦', 'Table', insert.table), b('📊', 'Chart', () => insert.chart('bar')), b('{}', 'Code', insert.code),
        b('★', 'Graphic', () => openGallery('graphics'), 'Icons and graphics'), b('😀', 'Emoji', (e) => openEmoji(e.currentTarget)), b('🌐', 'Embed', insert.embed, 'YouTube, Vimeo or a web page'),
        b('🎬', 'Video', insert.video, 'Upload a video'), b('🕒', 'Clock', () => insert.live('clock'), 'Live clock'), b('⏱', 'Countdown', () => insert.live('countdown'), 'Live countdown'))),
    h('div.empty.muted', { html: 'Select an element on the canvas or in the list above to edit it.<br><br>Tip: double-click text to type, drag handles to resize, <kbd>Shift</kbd> to keep ratio, <kbd>Alt</kbd> to skip snapping. Slide background, layout and timing are in the <b>Slide</b> tab.' }),
  ];
}

// ---- element panel -------------------------------------------------------------------------------
function elementPanel() {
  const els = store.selectedEls();
  if (!els.length) return [];
  const one = els.length === 1 ? els[0] : null;
  const ids = els.map((e) => e.id);
  const first = els[0];
  // Apply fn to every selected element as one (coalesced) edit.
  const set = (key, fn, { render = true } = {}) => store.editSlide(() => els.forEach(fn), { coalesce: `insp:${key}:${ids.join()}`, elIds: render ? ids : null, render });
  const setStyle = (k, v) => set(`style.${k}`, (e) => { if (v == null || v === '') delete e.style[k]; else e.style[k] = v; });
  const setProp = (k, v) => set(`props.${k}`, (e) => { e.props = { ...(e.props || {}), [k]: v }; });
  const st = first.style || {};
  const types = new Set(els.map((e) => e.type));
  const hasText = [...types].some((t) => ['text', 'shape', 'table', 'code', 'chart'].includes(t));
  const out = [];

  out.push(h('div.insp-head', {},
    h('span.badge', { text: one ? TYPE_LABEL[one.type] || one.type : `${els.length} elements` }),
    h('div.grow'),
    h('button.btn.icon.ghost.tiny', { title: first.locked ? 'Unlock' : 'Lock', text: first.locked ? '🔒' : '🔓', on: { click: ops.toggleLock } }),
    h('button.btn.icon.ghost.tiny', { title: 'Duplicate (Ctrl+D)', text: '⧉', on: { click: ops.duplicate } }),
    h('button.btn.icon.ghost.tiny', { title: 'Delete (Del)', text: '🗑', on: { click: () => ops.remove() } })));

  if (one) {
    const g = (k) => numInput(Math.round(one[k] * 100) / 100, (v) => set(`geo.${k}`, (e) => { e[k] = v ?? 0; }));
    out.push(section('Position & size', field('X', g('x')), field('Y', g('y')), field('W', g('w')), field('H', g('h')), field('Rotate°', g('rotate')),
      field('Opacity', rangeInput(one.opacity ?? 1, (v) => set('opacity', (e) => { e.opacity = v; }), { min: 0, max: 1, step: 0.05 }))));
  } else {
    out.push(section('Opacity', field('Opacity', rangeInput(first.opacity ?? 1, (v) => set('opacity', (e) => { e.opacity = v; }), { min: 0, max: 1, step: 0.05 }), { wide: true })));
  }

  const ab = (label, title, fn) => h('button.btn.icon.tiny', { title, text: label, on: { click: fn } });
  out.push(section('Arrange',
    h('div.btn-row.wide', {}, ab('⤒', 'Bring to front', () => ops.zOrder('front')), ab('↑', 'Forward', () => ops.zOrder('forward')), ab('↓', 'Backward', () => ops.zOrder('backward')), ab('⤓', 'Send to back', () => ops.zOrder('back')),
      h('span.sep'), ab('▣', 'Group (Ctrl+G)', ops.group), ab('▢', 'Ungroup', ops.ungroup)),
    h('div.btn-row.wide', {}, ab('⇤', 'Align left', () => ops.align('left')), ab('↔', 'Align centre', () => ops.align('hcenter')), ab('⇥', 'Align right', () => ops.align('right')),
      ab('⤒', 'Align top', () => ops.align('top')), ab('↕', 'Align middle', () => ops.align('vmiddle')), ab('⤓', 'Align bottom', () => ops.align('bottom')),
      h('span.sep'), ab('⋯', 'Distribute horizontally', () => ops.distribute('h')), ab('⋮', 'Distribute vertically', () => ops.distribute('v')))));

  if (hasText) {
    const presets = [['', '— none —'], ...(store.catalog?.textStyles || []).map((t) => [t.id, t.name])];
    out.push(section('Text',
      field('Style preset', h('div.row', {}, selectInput(st.textStyle || '', presets, (v) => { const p = store.catalog?.textStyles.find((t) => t.id === v); if (p) applyTextStyle(p, els); else setStyle('textStyle', null); }), h('button.btn.tiny', { text: 'Browse', on: { click: () => openGallery('textStyles') } })), { wide: true }),
      field('Font', selectInput(st.fontFamily || '', fontOptions(), (v) => setStyle('fontFamily', v)), { wide: true }),
      field('Size', numInput(st.fontSize, (v) => setStyle('fontSize', v), { min: 6, max: 600 })),
      field('Weight', selectInput(st.fontWeight || '', WEIGHTS, (v) => setStyle('fontWeight', v))),
      field('Colour', colorInput(st.color, (v) => setStyle('color', v)), { wide: true }),
      h('div.btn-row.wide', {},
        ...['left', 'center', 'right', 'justify'].map((a) => h(`button.btn.icon.tiny${(st.align || 'left') === a ? '.on' : ''}`, { title: `Align ${a}`, text: { left: '⯇', center: '≡', right: '⯈', justify: '☰' }[a], on: { click: () => setStyle('align', a) } })),
        h('span.sep'),
        ...['top', 'middle', 'bottom'].map((a) => h(`button.btn.icon.tiny${(st.valign || 'top') === a ? '.on' : ''}`, { title: `Vertical ${a}`, text: { top: '⤒', middle: '↕', bottom: '⤓' }[a], on: { click: () => setStyle('valign', a) } })),
        h('span.sep'),
        h(`button.btn.icon.tiny${st.italic ? '.on' : ''}`, { title: 'Italic', html: '<i>I</i>', on: { click: () => setStyle('italic', !st.italic || null) } }),
        h(`button.btn.icon.tiny${st.underline ? '.on' : ''}`, { title: 'Underline', html: '<u>U</u>', on: { click: () => setStyle('underline', !st.underline || null) } })),
      field('Line height', numInput(st.lineHeight, (v) => setStyle('lineHeight', v), { step: 0.05, min: 0.5, max: 4 })),
      field('Letter spacing', numInput(st.letterSpacing, (v) => setStyle('letterSpacing', v), { step: 0.5 })),
      field('Case', selectInput(st.textTransform || '', [['', 'Normal'], ['uppercase', 'UPPER'], ['lowercase', 'lower'], ['capitalize', 'Title']], (v) => setStyle('textTransform', v)))));
    out.push(section('Effect',
      field('Effect', selectInput(st.effect || '', [['', 'None'], ...EFFECTS.map((e) => [e, e])], (v) => setStyle('effect', v)), { wide: true }),
      st.effect && !['rainbow', 'chrome', 'typewriter', 'curved'].includes(st.effect) ? field(st.effect === 'shimmer' ? 'Base colour' : 'Colour 1', colorInput(st.effectColor, (v) => setStyle('effectColor', v)), { wide: true }) : null,
      TWO_COLOR_EFFECTS.includes(st.effect) ? field(st.effect === 'shimmer' ? 'Sheen colour' : 'Colour 2', colorInput(st.effectColor2, (v) => setStyle('effectColor2', v)), { wide: true }) : null,
      st.effect === 'curved' ? field('Curve', rangeInput(st.curve ?? 0.35, (v) => setStyle('curve', v), { min: -1, max: 1, step: 0.05 }), { wide: true }) : null));
  }

  if (![...types].every((t) => ['icon', 'svg', 'audio'].includes(t))) {
    out.push(section(types.has('shape') ? 'Fill & stroke' : 'Box',
      field(types.has('shape') ? 'Fill' : 'Background', colorInput(st.fill, (v) => setStyle('fill', v)), { wide: true }),
      field('Border / stroke', colorInput(st.stroke, (v) => setStyle('stroke', v)), { wide: true }),
      field('Stroke width', numInput(st.strokeWidth, (v) => setStyle('strokeWidth', v), { min: 0, max: 80 })),
      field('Radius', numInput(st.radius, (v) => setStyle('radius', v), { min: 0, max: 2000 })),
      field('Padding', numInput(st.padding, (v) => setStyle('padding', v), { min: 0, max: 400 })),
      field('Shadow', selectInput(st.shadow || '', SHADOWS, (v) => setStyle('shadow', v)))));
  } else {
    out.push(section('Colour', field('Colour', colorInput(st.color, (v) => setStyle('color', v)), { wide: true }),
      field('Shadow', selectInput(st.shadow || '', SHADOWS, (v) => setStyle('shadow', v))),
      types.has('icon') ? field('Line width', numInput(st.strokeWidth, (v) => setStyle('strokeWidth', v), { min: 0.5, max: 6, step: 0.25 })) : null));
  }

  if (one) out.push(...typePanel(one, setProp, set));
  return out;
}

function typePanel(el, setProp, set) {
  const p = el.props || {};
  const mediaSrc = (accept) => h('div.row.wide', {}, textInput(p.src, (v) => setProp('src', v.trim()), { live: false, placeholder: 'URL or upload' }),
    h('button.btn.tiny', { text: 'Upload', on: { click: async () => { const f = await pickFiles(accept, { multiple: false }); if (!f.length) return; const [it] = await uploadFiles(f); if (it) setProp('src', it.url); } } }),
    h('button.btn.tiny', { text: 'Library', on: { click: () => openGallery('media', { onPick: (k, it) => setProp('src', it.url), title: 'Choose media' }) } }));
  const mediaFlags = () => [toggle('Autoplay', p.autoplay !== false, (v) => setProp('autoplay', v)), toggle('Loop', !!p.loop, (v) => setProp('loop', v)), toggle('Muted', !!p.muted, (v) => setProp('muted', v)), toggle('Controls', !!p.controls, (v) => setProp('controls', v)),
    field('Start (s)', numInput(p.start, (v) => setProp('start', v), { min: 0, step: 0.1 })), field('End (s)', numInput(p.end, (v) => setProp('end', v), { min: 0, step: 0.1 }))];
  const fit = () => field('Fit', selectInput(p.fit || 'cover', [['cover', 'Cover (crop)'], ['contain', 'Contain'], ['fill', 'Stretch']], (v) => setProp('fit', v)));
  switch (el.type) {
    case 'text':
      return [section('Live text', field('Shows', selectInput(p.live || '', [['', 'Static text'], ['clock', 'Clock (HH:MM)'], ['countdown', 'Countdown']], (v) => setProp('live', v || null))),
        p.live === 'countdown' ? field('Minutes', numInput(p.minutes ?? 5, (v) => setProp('minutes', v), { min: 0.1, step: 0.5 })) : null,
        p.live === 'countdown' ? h('p.hint.wide.muted', { text: 'Uses the studio countdown overlay end time when it is running, otherwise counts down from when the slide appears.' }) : null)];
    case 'shape':
      return [section('Shape', field('Kind', selectInput(p.shape || 'rect', ['rect', 'ellipse', 'triangle', 'star', 'arrow', 'line', 'callout', 'hexagon', 'polygon'], (v) => setProp('shape', v))),
        p.shape === 'polygon' ? field('Points (0–1)', textInput(p.points || '0.5,0 1,1 0,1', (v) => setProp('points', v), { live: false }), { wide: true }) : null,
        h('p.hint.wide.muted', { text: 'Double-click the shape to add a label.' }))];
    case 'image':
      return [section('Image', field('Source', mediaSrc('image/*'), { wide: true }), fit(), field('Alt text', textInput(p.alt, (v) => setProp('alt', v), { live: false })))];
    case 'video':
      return [section('Video', field('Source', mediaSrc('video/*'), { wide: true }), fit(), ...mediaFlags(), h('p.hint.wide.muted', { text: 'Browsers only autoplay muted video until someone interacts with the page.' }))];
    case 'audio':
      return [section('Audio', field('Source', mediaSrc('audio/*'), { wide: true }), ...mediaFlags(), h('p.hint.wide.muted', { text: 'Without controls the audio element is invisible on the live screen.' }))];
    case 'embed':
      return [section('Embed', field('URL', textInput(p.src, (v) => setProp('src', v.trim()), { live: false }), { wide: true }), h('p.hint.wide.muted', { text: 'YouTube/Vimeo links are converted automatically. Some sites block embedding.' }))];
    case 'code': {
      const ta = h('textarea.code-edit', { rows: 10, spellcheck: false, value: el.content });
      ta.addEventListener('input', debounce(() => set('content', (e) => { e.content = ta.value; }), 250));
      return [section('Code', field('Language', textInput(p.language, (v) => setProp('language', v), { live: false, placeholder: 'js, py, html…' })), field('Source', ta, { wide: true }))];
    }
    case 'chart': {
      const ta = h('textarea', { rows: 8, value: (p.data || []).map((r) => `${r[0]}, ${r[1]}`).join('\n') });
      ta.addEventListener('input', debounce(() => setProp('data', ta.value.split('\n').map((l) => l.split(/[,\t;]/)).filter((r) => r[0]?.trim()).map((r) => [r[0].trim(), Number(r[1]) || 0])), 300));
      return [section('Chart', field('Kind', selectInput(p.kind || 'bar', ['bar', 'line', 'pie'], (v) => setProp('kind', v))), p.kind === 'pie' ? toggle('Donut', !!p.donut, (v) => setProp('donut', v)) : null, field('Data (label, value per line)', ta, { wide: true }))];
    }
    case 'table': {
      const ta = h('textarea', { rows: 8, value: parseTable(el.content).map((r) => r.join(' | ')).join('\n') });
      ta.addEventListener('input', debounce(() => set('content', (e) => { e.content = JSON.stringify(ta.value.split('\n').filter((l) => l.trim()).map((l) => l.split('|').map((c) => c.trim()))); }), 300));
      return [section('Table', field('Rows (cells separated by |, first row = header)', ta, { wide: true }))];
    }
    case 'icon': {
      const icons = (store.catalog?.graphics || []).filter((g) => g.category === 'icons');
      return [section('Icon', field('Icon', selectInput(p.name || '', icons.map((g) => [g.id.replace(/^icon-/, ''), g.name]), (v) => setProp('name', v)), { wide: true }))];
    }
    case 'svg': {
      const gs = (store.catalog?.graphics || []).filter((g) => g.category !== 'icons');
      return [section('Graphic', field('Graphic', selectInput(p.graphic || '', [['', 'Custom SVG'], ...gs.map((g) => [g.id, `${g.category} · ${g.name}`])], (v) => setProp('graphic', v || null)), { wide: true }), toggle('Stretch to box', !!p.stretch, (v) => setProp('stretch', v)))];
    }
    default: return [];
  }
}
