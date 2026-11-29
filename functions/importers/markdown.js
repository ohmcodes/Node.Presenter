// Markdown importer: `---` separates slides, `#` heading → title, bullets/paragraphs → body,
// `Note:`/`Notes:` starts speaker notes (rest of the slide), `![alt](url)` → image element.
import { newSlide, newElement } from '../deckModel.js';
import { escapeHtml, LIMITS, ImportError } from './util.js';

// Inline markdown → safe HTML (escape first, then re-add a tiny allowlist of tags).
function inline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<b>${a || b}</b>`)
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    // Only http(s) links survive; everything else becomes plain text.
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

const safeUrl = (u) => (/^https?:\/\//i.test(u) || /^\/(media|assets)\//.test(u) ? u : null);

export function importMarkdown(text, { name = 'slides.md' } = {}) {
  const src = String(text || '').replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  // Optional front matter "title: X" in a leading --- block is not supported; first # is the deck title.
  const chunks = src.split(/^\s*---+\s*$/m).map((c) => c.trim()).filter(Boolean);
  if (!chunks.length) throw new ImportError('The Markdown file is empty.');
  if (chunks.length > LIMITS.maxSlides) throw new ImportError(`Too many slides (max ${LIMITS.maxSlides}).`);

  let deckTitle = '';
  const slides = chunks.map((chunk, idx) => {
    let title = '';
    const body = [];
    const notes = [];
    const images = [];
    let inNotes = false;
    let list = null; // 'ul' | 'ol'
    const closeList = () => { if (list) { body.push(`</${list}>`); list = null; } };
    for (const raw of chunk.split('\n')) {
      const line = raw.trimEnd();
      if (inNotes) { notes.push(line); continue; }
      const nm = /^\s*notes?:\s*(.*)$/i.exec(line);
      if (nm) { inNotes = true; if (nm[1]) notes.push(nm[1]); continue; }
      const h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) {
        closeList();
        if (!title) title = h[2].trim();
        else body.push(`<p><b>${inline(h[2].trim())}</b></p>`);
        continue;
      }
      const img = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/.exec(line);
      if (img) { const u = safeUrl(img[2]); if (u) images.push({ alt: img[1], src: u }); continue; }
      const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (ul || ol) {
        const kind = ul ? 'ul' : 'ol';
        if (list !== kind) { closeList(); body.push(`<${kind}>`); list = kind; }
        body.push(`<li>${inline((ul || ol)[1])}</li>`);
        continue;
      }
      closeList();
      if (line.trim()) body.push(`<p>${inline(line.trim())}</p>`);
    }
    closeList();
    if (!deckTitle && title) deckTitle = title;

    const elements = [];
    const hasBody = body.length > 0;
    const onlyTitle = title && !hasBody && !images.length;
    if (title) {
      elements.push(newElement('text', onlyTitle
        ? { x: 160, y: 380, w: 1600, h: 240, content: inline(title), style: { fontFamily: 'var(--deck-font-heading)', fontSize: idx === 0 ? 104 : 88, fontWeight: 700, align: 'center', valign: 'middle', color: 'var(--deck-text)' } }
        : { x: 120, y: 70, w: 1680, h: 160, content: inline(title), style: { fontFamily: 'var(--deck-font-heading)', fontSize: 72, fontWeight: 700, align: 'left', valign: 'middle', color: 'var(--deck-text)' } }));
    }
    const top = title ? 260 : 100;
    const bodyW = images.length ? 900 : 1680;
    if (hasBody) {
      elements.push(newElement('text', { x: 120, y: top, w: bodyW, h: 1080 - top - 80, content: body.join(''), style: { fontFamily: 'var(--deck-font-body)', fontSize: 44, align: 'left', valign: 'top', color: 'var(--deck-text)', lineHeight: 1.35 } }));
    }
    images.forEach((im, i) => {
      const area = hasBody ? { x: 1080, w: 720 } : { x: 120, w: 1680 };
      const hEach = (1080 - top - 80) / images.length;
      elements.push(newElement('image', { x: area.x, y: Math.round(top + i * hEach), w: area.w, h: Math.round(hEach - 20), props: { src: im.src, fit: 'contain', alt: im.alt } }));
    });
    elements.forEach((e, i) => { e.z = i + 1; });
    return newSlide({ title: title.slice(0, 200), notes: notes.join('\n').trim(), elements, layout: onlyTitle ? 'title' : 'blank' });
  });

  return { title: deckTitle || String(name).replace(/\.[^.]+$/, ''), slides, media: [], warnings: [] };
}
