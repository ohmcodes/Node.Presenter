// Import dispatcher: picks an importer by file extension (with magic-byte sanity checks) and
// returns { title, slides, media:[{buffer,name,mime,ref}], settings?, tempSlides?, warnings }.
// Element src / background values reference media as `ssref://<id>` until routes/import.js stores them.
import { ImportError, extOf } from './util.js';
import { importPptx } from './pptx.js';
import { importOdp } from './odp.js';
import { importMarkdown } from './markdown.js';
import { importImages, isImageName } from './images.js';
import { importStagesync, importJson } from './stagesync.js';
import { importPdfText } from './pdf.js';
import { convert, findSoffice } from './soffice.js';

export { ImportError, findSoffice };
export { remapRefs } from './util.js';
export { importImages, sniffImage } from './images.js';

const OOXML = ['pptx', 'ppsx', 'potx', 'pptm', 'ppsm', 'potm'];
const SOFFICE_ONLY = ['ppt', 'pps', 'pot', 'key', 'odg', 'otp', 'sxi', 'fodp'];
export const SUPPORTED = [...OOXML, 'odp', ...SOFFICE_ONLY, 'pdf', 'md', 'markdown', 'txt', 'stagesync', 'json', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'];

const isZip = (b) => b?.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
const isPdf = (b) => b?.length > 4 && b.slice(0, 5).toString('latin1') === '%PDF-';

// Convert through LibreOffice to pptx, then parse natively.
async function viaSoffice(buffer, ext, name) {
  const pptx = await convert(buffer, ext, 'pptx');
  const res = await importPptx(pptx, { name });
  res.warnings = [...(res.warnings || []), `Converted from .${ext} with LibreOffice.`];
  return res;
}

export async function importFile({ buffer, name = 'file' }) {
  if (!buffer?.length) throw new ImportError('The uploaded file is empty.');
  const ext = extOf(name);
  const format = ext === 'markdown' || ext === 'txt' ? 'md' : ext;

  if (OOXML.includes(ext)) {
    if (!isZip(buffer)) throw new ImportError(`This .${ext} file is not a valid Office document.`, 415);
    try { return { format, ...(await importPptx(buffer, { name })) }; } catch (e) {
      // Native parse failed (e.g. exotic content): try LibreOffice before giving up.
      if (!findSoffice() || e.status === 413) throw e;
      return { format, ...(await viaSoffice(buffer, ext, name)) };
    }
  }
  if (ext === 'odp') {
    if (!isZip(buffer)) throw new ImportError('This .odp file is not a valid OpenDocument file.', 415);
    try { return { format, ...(await importOdp(buffer, { name })) }; } catch (e) {
      if (!findSoffice() || e.status === 413) throw e;
      return { format, ...(await viaSoffice(buffer, ext, name)) };
    }
  }
  if (SOFFICE_ONLY.includes(ext)) return { format, ...(await viaSoffice(buffer, ext, name)) };
  if (ext === 'pdf') {
    if (!isPdf(buffer)) throw new ImportError('This file is not a valid PDF.', 415);
    return { format, ...(await importPdfText(buffer, { name })) };
  }
  if (format === 'md') return { format, ...importMarkdown(buffer.toString('utf8'), { name }) };
  if (ext === 'stagesync' || (ext === 'zip' && isZip(buffer))) return { format: 'stagesync', ...(await importStagesync(buffer)) };
  if (ext === 'json') return { format, ...importJson(buffer) };
  if (isImageName(name)) return { format: 'image', ...importImages([{ buffer, name }], { title: name.replace(/\.[^.]+$/, '') }) };
  throw new ImportError(`Unsupported file type ".${ext || '?'}". Supported: ${SUPPORTED.join(', ')}.`, 415);
}
