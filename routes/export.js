// Export routes.
//   GET /api/decks/:token/export/:format (crew). Formats: pptx | odp | stagesync | json | html.
//     PDF is produced client-side (print view in public/js/io/io.js), so it answers 400 with a hint.
//   GET /api/decks/:token/public/html (anyone with the link): one self-contained HTML file for the
//     end viewer (/view and /live menus). No speaker notes, no hidden slides, no temp slides, no
//     media library. Answers 403 when the deck setting `settings.publicDownload` is false.
import { Router } from 'express';
import { deckParam, requireAccess } from '../libs/auth.js';
import { m, timed } from '../libs/metrics.js';
import { getDeck } from '../functions/deckStore.js';
import { exportDeck, exportFileName, FORMATS } from '../functions/exporters/index.js';
import { buildPublicHtml } from '../functions/exporters/htmlSingle.js';
import { slugify } from '../functions/exporters/common.js';

export const router = Router();

router.get('/api/decks/:token/export/:format', deckParam, requireAccess('crew'), async (req, res) => {
  const format = String(req.params.format || '').toLowerCase();
  if (format === 'pdf') return res.status(400).json({ error: 'PDF is exported from the browser: Export → PDF opens a print view (choose "Save as PDF").' });
  if (!FORMATS[format]) return res.status(400).json({ error: `Unknown format. Use one of: ${Object.keys(FORMATS).join(', ')}, pdf.` });
  const { deck } = getDeck(req.token);
  const { buffer, warnings } = await timed(m.exportDuration, { format }, () => exportDeck(deck, format));
  if (warnings?.length) res.set('X-Export-Warnings', encodeURIComponent(warnings.join(' | ')).slice(0, 2000));
  res.set('Cache-Control', 'no-store');
  res.attachment(exportFileName(deck, format));
  res.type(FORMATS[format].mime).send(buffer);
});

// ---- public single-file HTML ---------------------------------------------------------------------
// Small cache: rebuilding means reading every media file, and many viewers may click at once.
const cache = new Map(); // token -> { version, html, warnings }

router.get('/api/decks/:token/public/html', deckParam, async (req, res) => {
  const { deck, version } = getDeck(req.token);
  if (deck.settings?.publicDownload === false) return res.status(403).json({ error: 'Downloading this presentation is turned off.' });
  let hit = cache.get(req.token);
  if (!hit || hit.version !== version) {
    const built = await timed(m.exportDuration, { format: 'public-html' }, () => buildPublicHtml(deck));
    hit = { version, ...built };
    cache.delete(req.token);
    cache.set(req.token, hit);
    while (cache.size > 20) cache.delete(cache.keys().next().value);
  }
  if (hit.warnings.length) res.set('X-Export-Warnings', encodeURIComponent(hit.warnings.join(' | ')).slice(0, 2000));
  res.set('Cache-Control', 'no-store');
  res.attachment(`${slugify(deck.title)}.html`);
  res.type('text/html').send(hit.html);
});
