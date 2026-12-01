// Deck schema helpers: defaults, normalisation and slide factories.
// The canonical description lives in docs/ARCHITECTURE.md — keep both in sync.
import { newId } from './tokens.js';

export const STAGE = { width: 1920, height: 1080 };

export function defaultSettings() {
  return {
    width: STAGE.width,
    height: STAGE.height,
    mode: 'slides',            // 'slides' | 'canvas' (Prezi-style zoom world)
    theme: 'neon-future',      // theme template id (assets/templates/themes.json)
    accent: '#00e5ff',
    fontHeading: 'Orbitron',
    fontBody: 'Inter',
    background: { type: 'template', value: 'neon-grid' },
    transition: { type: 'fade', duration: 500 },
    publicDownload: true,     // viewers may download a self-contained HTML copy from /view and /live
    tempReturn: 'next',        // 'next' → leaving a temp slide goes to returnTo+1, 'resume' → back to returnTo
    loop: false,
  };
}

export function newSlide(partial = {}) {
  return {
    id: newId(),
    title: '',
    hidden: false,
    section: null,
    notes: '',
    notesMode: 'slide',        // 'slide' = one notes field | 'steps' = stepNotes per click step (+ notes)
    stepNotes: null,           // null | string[]; index = click step (0 = on entry, before the first click)
    layout: 'blank',
    background: null,          // null = inherit deck background
    transition: null,          // null = inherit deck transition
    canvas: null,              // { x, y, scale, rotate } in canvas mode
    duration: null,            // ms auto-advance, null = manual
    elements: [],
    ...partial,
  };
}

export function newElement(type, partial = {}) {
  return {
    id: newId(),
    type,                      // text|shape|image|video|audio|embed|code|chart|table|icon|svg
    x: 160, y: 140, w: 800, h: 200,
    rotate: 0,
    z: 1,
    opacity: 1,
    locked: false,
    style: {},
    content: '',
    props: {},
    animations: [],
    ...partial,
  };
}

export function newDeck({ title = 'Untitled presentation', slides, settings } = {}) {
  const deck = {
    title,
    settings: { ...defaultSettings(), ...(settings || {}) },
    slides: slides?.length ? slides : [titleSlide(title)],
    tempSlides: [],
    media: [],
  };
  return normalizeDeck(deck);
}

export function titleSlide(title = 'Untitled presentation', subtitle = 'Made with StageSync') {
  return newSlide({
    title,
    layout: 'title',
    elements: [
      newElement('text', { x: 160, y: 380, w: 1600, h: 200, content: escapeHtml(title), style: { fontFamily: 'var(--deck-font-heading)', fontSize: 96, fontWeight: 700, align: 'center', valign: 'middle', color: 'var(--deck-text)', effect: 'neon' } }),
      newElement('text', { x: 360, y: 600, w: 1200, h: 90, content: escapeHtml(subtitle), style: { fontFamily: 'var(--deck-font-body)', fontSize: 40, align: 'center', valign: 'middle', color: 'var(--deck-muted)' } }),
    ],
  });
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Fill in missing fields so older / imported decks always render.
export function normalizeDeck(deck) {
  const d = deck && typeof deck === 'object' ? deck : {};
  d.title = String(d.title || 'Untitled presentation').slice(0, 200);
  d.settings = { ...defaultSettings(), ...(d.settings || {}) };
  d.slides = Array.isArray(d.slides) ? d.slides.map(normalizeSlide) : [];
  if (!d.slides.length) d.slides.push(titleSlide(d.title));
  d.tempSlides = Array.isArray(d.tempSlides) ? d.tempSlides.map(normalizeSlide) : [];
  d.media = Array.isArray(d.media) ? d.media : [];
  return d;
}

export function normalizeSlide(s) {
  const slide = newSlide({ ...(s || {}) });
  if (!slide.id) slide.id = newId();
  slide.elements = Array.isArray(slide.elements) ? slide.elements.map((e) => newElement(e?.type || 'text', e)) : [];
  slide.elements.forEach(normalizeElementFlags);
  slide.notes = typeof slide.notes === 'string' ? slide.notes : String(slide.notes ?? '');
  slide.notesMode = slide.notesMode === 'steps' ? 'steps' : 'slide';
  slide.stepNotes = normalizeStepNotes(slide.stepNotes);
  return slide;
}

export const MAX_STEP_NOTES = 200;

// stepNotes: null or an array of strings (index = click step). Non-strings become ''; trailing empty
// entries are kept (the editor may show them), but an all-empty array collapses to null.
export function normalizeStepNotes(v) {
  if (!Array.isArray(v)) return null;
  const out = v.slice(0, MAX_STEP_NOTES).map((x) => (typeof x === 'string' ? x.slice(0, 20000) : x == null ? '' : String(x).slice(0, 20000)));
  return out.some((x) => x.trim()) ? out : null;
}

// Element flags used by the editor's element list: `hidden` (skipped by every non-edit render) and an
// optional display `name`. Both are omitted when unset so stored decks stay small.
function normalizeElementFlags(e) {
  if (!e.id) e.id = newId();
  if (!Array.isArray(e.animations)) e.animations = [];
  if (e.hidden) e.hidden = true; else delete e.hidden;
  const name = typeof e.name === 'string' ? e.name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80) : '';
  if (name) e.name = name; else delete e.name;
}

// Number of click "steps" a slide has = count of animations triggered 'click'.
export function slideSteps(slide) {
  let n = 0;
  for (const el of slide?.elements || []) for (const a of el.animations || []) if ((a.trigger || 'click') === 'click') n++;
  return n;
}

export const visibleSlides = (deck) => deck.slides.filter((s) => !s.hidden);
