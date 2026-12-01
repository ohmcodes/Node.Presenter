// Built-in template catalogue loaded from assets/templates/ (see docs/ARCHITECTURE.md → "Templates").
//   themes.json        [{ id, name, settings:{...deck.settings}, vars:{ '--deck-bg':..., ... } }]
//   backgrounds.json   [{ id, name, category, src:'/assets/templates/backgrounds/<id>.svg' | css }]
//   layouts.json       [{ id, name, slide:{...Slide without id} }]
//   temp-slides.json   [{ id, name, slide:{...} }]
//   text-styles.json   [{ id, name, style:{...element.style} }]
//   graphics.json      [{ id, name, category, svg }]
//   fonts.json         [{ family, file, category, license }]
//   demos/<id>.json    full deck JSON (without ids is fine – normalizeDeck assigns them); optional
//                      top-level "category" (Business, Education, Events, Marketing, Tech, Personal, Creative)
// Template ids accepted by deckFromTemplate: 'blank', 'demo:<file>', 'user:<id>' (functions/userTemplates.js),
// 'theme:<id>' or a bare theme id.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../libs/config.js';
import { newDeck, normalizeDeck, normalizeSlide } from './deckModel.js';
import { newId } from './tokens.js';
import { userTemplateDeck } from './userTemplates.js';

const DIR = path.join(ROOT, 'assets', 'templates');
const readJson = (file, fallback = []) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')); } catch { return fallback; } };

export function listTemplates() {
  const demos = fs.existsSync(path.join(DIR, 'demos'))
    ? fs.readdirSync(path.join(DIR, 'demos')).filter((f) => f.endsWith('.json')).map((f) => {
      const d = readJson(path.join('demos', f), {});
      return { id: `demo:${f.replace(/\.json$/, '')}`, name: d.title || f, description: d.description || '', category: typeof d.category === 'string' && d.category.trim() ? d.category.trim() : 'Other', slides: d.slides?.length || 0, thumbnail: d.thumbnail || null };
    })
    : [];
  return {
    themes: readJson('themes.json'),
    backgrounds: readJson('backgrounds.json'),
    layouts: readJson('layouts.json'),
    tempSlides: readJson('temp-slides.json'),
    textStyles: readJson('text-styles.json'),
    graphics: readJson('graphics.json'),
    fonts: readJson('fonts.json'),
    demos,
    blank: BLANK,
  };
}

// "Blank presentation": one empty slide on a neutral light theme, no temp slides.
export const BLANK = { id: 'blank', name: 'Blank presentation', description: 'One empty slide, neutral theme', category: 'Blank', theme: 'minimal-light' };

export function blankDeck(title) {
  const theme = readJson('themes.json').find((t) => t.id === BLANK.theme);
  const deck = newDeck({ title: title || 'Untitled presentation', settings: theme ? { ...theme.settings, theme: theme.id } : undefined });
  deck.settings.background = { type: 'color', value: '#ffffff' };
  deck.slides = [normalizeSlide({ title: '', layout: 'blank', elements: [] })];
  return deck;
}

// Deep-copy a slide and give it + its elements fresh ids.
export function cloneWithIds(slide) {
  const s = structuredClone(slide);
  s.id = newId();
  for (const e of s.elements || []) e.id = newId();
  return normalizeSlide(s);
}

// id formats: 'blank' → blank deck, 'demo:<file>' → demo deck, 'user:<id>' → user template,
// 'theme:<id>' (or bare theme id) → deck with that theme. Unknown ids fall back to the default theme.
export function deckFromTemplate(id, title) {
  if (String(id) === 'blank') return blankDeck(title);
  if (String(id).startsWith('user:')) {
    const d = userTemplateDeck(String(id).slice(5));
    if (d) {
      const deck = normalizeDeck(d);
      deck.slides = deck.slides.map(cloneWithIds);
      deck.tempSlides = deck.tempSlides.map(cloneWithIds);
      if (title) deck.title = title;
      return deck;
    }
  }
  if (String(id).startsWith('demo:')) {
    const name = String(id).slice(5).replace(/[^a-z0-9_-]/gi, '');
    const d = readJson(path.join('demos', `${name}.json`), null);
    if (d) {
      const deck = normalizeDeck(structuredClone(d));
      deck.slides = deck.slides.map(cloneWithIds);
      deck.tempSlides = deck.tempSlides.map(cloneWithIds);
      if (title) deck.title = title;
      return deck;
    }
  }
  const themeId = String(id).replace(/^theme:/, '');
  const theme = readJson('themes.json').find((t) => t.id === themeId);
  const deck = newDeck({ title: title || 'Untitled presentation', settings: theme ? { ...theme.settings, theme: theme.id } : undefined });
  const temps = readJson('temp-slides.json').slice(0, 4);
  deck.tempSlides = temps.map((t) => cloneWithIds({ ...t.slide, title: t.name }));
  return deck;
}
