// Export route: GET /api/decks/:token/export/:format (crew). Formats: pptx | odp | stagesync | json | html.
// PDF is produced client-side (print view in public/js/io/io.js), so it answers 400 with a hint.
import { Router } from 'express';
import { deckParam, requireAccess } from '../libs/auth.js';
import { m, timed } from '../libs/metrics.js';
import { getDeck } from '../functions/deckStore.js';
import { exportDeck, exportFileName, FORMATS } from '../functions/exporters/index.js';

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
