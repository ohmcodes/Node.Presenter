// Server-side PDF fallback: one text slide per page from the extracted text (no rendering —
// Node has no canvas). The editor/landing UI renders pages to PNG in the browser instead and
// uploads them via /import-images, which keeps full visual fidelity.
import { newSlide, newElement } from '../deckModel.js';
import { ImportError, LIMITS, escapeHtml } from './util.js';

let pdfjsP;
async function pdfjs() {
  pdfjsP ||= import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsP;
}

export async function importPdfText(buffer, { name = 'document.pdf' } = {}) {
  const lib = await pdfjs();
  let doc;
  let task;
  try {
    task = lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
    doc = await task.promise;
  } catch (e) {
    throw new ImportError(`Could not read the PDF: ${e.message}`);
  }
  try {
    if (doc.numPages > LIMITS.maxSlides) throw new ImportError(`Too many pages (max ${LIMITS.maxSlides}).`);
    const meta = await doc.getMetadata().catch(() => null);
    const slides = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      // Group text items into lines by their baseline (transform[5]).
      const lines = [];
      let cur = null; let lastY = null;
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const y = Math.round(it.transform[5]);
        if (lastY === null || Math.abs(y - lastY) > 2) { cur = []; lines.push(cur); lastY = y; }
        cur.push(it.str);
        if (it.hasEOL) { lastY = null; }
      }
      const text = lines.map((l) => l.join('').trim()).filter(Boolean);
      const title = text[0] || `Page ${i}`;
      const body = text.slice(1, 40);
      const elements = [newElement('text', { x: 120, y: 70, w: 1680, h: 150, z: 1, content: escapeHtml(title), style: { fontFamily: 'var(--deck-font-heading)', fontSize: 64, fontWeight: 700, valign: 'middle', color: 'var(--deck-text)' } })];
      if (body.length) elements.push(newElement('text', { x: 120, y: 250, w: 1680, h: 760, z: 2, content: body.map((l) => `<p>${escapeHtml(l)}</p>`).join(''), style: { fontFamily: 'var(--deck-font-body)', fontSize: body.length > 14 ? 26 : 36, color: 'var(--deck-text)', lineHeight: 1.3 } }));
      slides.push(newSlide({ title: title.slice(0, 200), notes: text.join('\n').slice(0, 20000), elements }));
      page.cleanup();
    }
    if (!slides.length) throw new ImportError('The PDF has no pages.');
    return {
      title: (meta?.info?.Title || '').trim() || String(name).replace(/\.[^.]+$/, ''),
      slides,
      media: [],
      warnings: ['PDF imported as text only on the server. Use the Import dialog in the editor for page images.'],
    };
  } finally {
    await task.destroy().catch(() => {});
  }
}
