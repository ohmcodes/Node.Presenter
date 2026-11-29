// OpenDocument export: build the .pptx, then let LibreOffice convert it (415 when soffice is missing).
import { exportPptx } from './pptx.js';
import { convert } from '../importers/soffice.js';

export async function exportOdp(deck) {
  const { buffer, warnings } = await exportPptx(deck);
  return { buffer: await convert(buffer, 'pptx', 'odp'), warnings: [...warnings, 'Converted from PowerPoint with LibreOffice.'] };
}
