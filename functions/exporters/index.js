// Export dispatcher: format → { buffer, warnings } plus the download metadata used by routes/export.js.
// PDF is rendered in the browser (public/js/io/io.js print view), so the server only explains that.
import { exportPptx } from './pptx.js';
import { exportStagesync, exportJson } from './stagesync.js';
import { exportHtml } from './html.js';
import { exportOdp } from './odp.js';
import { slugify } from './common.js';

export const FORMATS = {
  pptx: { run: exportPptx, ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  odp: { run: exportOdp, ext: 'odp', mime: 'application/vnd.oasis.opendocument.presentation' },
  stagesync: { run: exportStagesync, ext: 'stagesync', mime: 'application/zip' },
  json: { run: exportJson, ext: 'json', mime: 'application/json' },
  html: { run: exportHtml, ext: 'zip', suffix: '-player', mime: 'application/zip' },
};

export function exportFileName(deck, format) {
  const f = FORMATS[format];
  return `${slugify(deck.title)}${f.suffix || ''}.${f.ext}`;
}

export async function exportDeck(deck, format) {
  const f = FORMATS[format];
  if (!f) throw Object.assign(new Error(`Unknown export format "${format}".`), { status: 400 });
  return f.run(deck);
}
