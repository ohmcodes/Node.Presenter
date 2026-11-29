// StageSync native formats:
//   .stagesync = zip { deck.json, media/<file> } produced by exporters/stagesync.js
//   .json      = a raw deck JSON (media urls kept as-is)
import path from 'node:path';
import { normalizeDeck } from '../deckModel.js';
import { ImportError, MediaBag, LIMITS, loadZip, safeZipPath, mimeOf } from './util.js';

function parseDeckJson(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new ImportError('The file is not valid JSON.'); }
  const deck = d?.deck && Array.isArray(d.deck.slides) ? d.deck : d; // accept { deck } wrappers (GET /api/decks/:t)
  if (!deck || !Array.isArray(deck.slides)) throw new ImportError('JSON does not look like a StageSync deck (missing "slides").');
  if (deck.slides.length > LIMITS.maxSlides) throw new ImportError(`Too many slides (max ${LIMITS.maxSlides}).`);
  return deck;
}

const result = (deck, media = []) => {
  const n = normalizeDeck(structuredClone(deck));
  return { title: n.title, slides: n.slides, tempSlides: n.tempSlides, settings: n.settings, media, warnings: [] };
};

export function importJson(buffer) {
  const deck = parseDeckJson(buffer.toString('utf8'));
  deck.media = []; // media entries point at another deck's folder; urls inside slides still work
  return result(deck);
}

export async function importStagesync(buffer) {
  const zip = await loadZip(buffer);
  const entry = zip.file('deck.json');
  if (!entry) throw new ImportError('Not a .stagesync file (deck.json missing).', 415);
  let text = await entry.async('string');
  const bag = new MediaBag();
  // Replace "media/<file>" references in the JSON text with ssref placeholders for the stored copies.
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    const p = safeZipPath(f.name);
    if (!p || !p.startsWith('media/') || p.split('/').length !== 2) continue;
    const file = path.posix.basename(p);
    if (!/^[A-Za-z0-9._-]+$/.test(file)) continue;
    const ref = bag.add(await f.async('nodebuffer'), file, mimeOf(file), p);
    const esc = file.replace(/[.]/g, '\\.');
    text = text.replace(new RegExp(`(["'(=])media/${esc}(?=["')\\\\\\s?#])`, 'g'), `$1${ref}`);
  }
  const deck = parseDeckJson(text);
  // The media library is rebuilt from the bundled files when they are stored (routes/import.js).
  deck.media = [];
  return result(deck, bag.items);
}
