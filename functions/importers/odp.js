// Native OpenDocument Presentation (.odp) importer: content.xml → slides.
// Covers pages, text frames (paragraphs/lists/spans), images, basic shapes, backgrounds and notes.
// Anything more exotic falls back to LibreOffice → pptx (see importers/index.js).
import path from 'node:path';
import { newSlide, newElement } from '../deckModel.js';
import { ImportError, MediaBag, LIMITS, loadZip, readZipXml, safeZipPath, kids, kid, attr, textOf, findAll, findFirst, escapeHtml, lengthToPx, mimeOf, extOf } from './util.js';

const STAGE_W = 1920; const STAGE_H = 1080;
const BROWSER_IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);

// Collect style:style definitions from a parsed styles container into name → node.
function styleMap(...docs) {
  const map = new Map();
  for (const d of docs) for (const s of findAll(d, 'style:style')) map.set(attr(s, 'style:name'), s);
  return map;
}

// Resolve a property through the style's parent chain.
function styleProp(styles, name, group, prop, depth = 0) {
  const s = name && styles.get(name);
  if (!s || depth > 10) return undefined;
  const v = attr(kid(s, group), prop);
  return v !== undefined ? v : styleProp(styles, attr(s, 'style:parent-style-name'), group, prop, depth + 1);
}

export async function importOdp(buffer, { name = 'presentation.odp' } = {}) {
  const zip = await loadZip(buffer);
  const content = await readZipXml(zip, 'content.xml');
  if (!content) throw new ImportError('Not an OpenDocument presentation (content.xml missing).', 415);
  const stylesDoc = await readZipXml(zip, 'styles.xml');
  const styles = styleMap(stylesDoc, content);

  // Page size comes from the page layout the (first) master page uses — styles.xml also holds
  // notes/handout layouts, which are usually portrait A4.
  const firstMaster = findFirst(findFirst(stylesDoc, 'office:master-styles'), 'style:master-page');
  const layoutName = attr(firstMaster, 'style:page-layout-name');
  const layoutNode = findAll(stylesDoc, 'style:page-layout').find((l) => attr(l, 'style:name') === layoutName);
  const pl = kid(layoutNode, 'style:page-layout-properties') || findFirst(stylesDoc, 'style:page-layout-properties');
  const pw = lengthToPx(attr(pl, 'fo:page-width', '28cm')) || lengthToPx('28cm');
  const ph = lengthToPx(attr(pl, 'fo:page-height', '15.75cm')) || lengthToPx('15.75cm');
  const scale = Math.min(STAGE_W / pw, STAGE_H / ph);
  const geo = { scale, offX: (STAGE_W - pw * scale) / 2, offY: (STAGE_H - ph * scale) / 2 };
  const ptPx = (96 / 72) * scale; // 1pt in stage px

  const media = new MediaBag();
  const imageRef = async (href) => {
    const p = safeZipPath(href);
    const f = p && zip.file(p);
    if (!f || !BROWSER_IMAGES.has(extOf(p))) return null;
    return media.add(await f.async('nodebuffer'), path.posix.basename(p), mimeOf(p), p);
  };

  const masters = new Map(findAll(stylesDoc, 'style:master-page').map((mp) => [attr(mp, 'style:name'), mp]));
  const pages = findAll(findFirst(content, 'office:presentation'), 'draw:page');
  if (!pages.length) throw new ImportError('No slides found in the presentation.');
  if (pages.length > LIMITS.maxSlides) throw new ImportError(`Too many slides (max ${LIMITS.maxSlides}).`);

  const box = (n) => ({
    x: Math.round(geo.offX + lengthToPx(attr(n, 'svg:x', 0)) * scale), y: Math.round(geo.offY + lengthToPx(attr(n, 'svg:y', 0)) * scale),
    w: Math.max(1, Math.round(lengthToPx(attr(n, 'svg:width', 0)) * scale)), h: Math.max(1, Math.round(lengthToPx(attr(n, 'svg:height', 0)) * scale)),
  });

  // text:p / text:h / text:list → HTML + base style from the first span.
  const textHtml = (container, cls) => {
    let base = null;
    const spanStyle = (sn, pn) => {
      const get = (prop) => styleProp(styles, sn, 'style:text-properties', prop) ?? styleProp(styles, pn, 'style:text-properties', prop);
      const sz = get('fo:font-size');
      return {
        size: sz && sz.endsWith('pt') ? Math.round(parseFloat(sz) * ptPx) : (cls === 'title' ? Math.round(44 * ptPx) : Math.round(18 * ptPx)),
        bold: get('fo:font-weight') === 'bold' || Number(get('fo:font-weight')) >= 600,
        italic: get('fo:font-style') === 'italic',
        underline: !!get('style:text-underline-style') && get('style:text-underline-style') !== 'none',
        color: get('fo:color') || '#000000',
        font: (get('style:font-name') || get('fo:font-family') || '').replace(/['"]/g, '') || null,
      };
    };
    const inline = (node, pn) => {
      let h = '';
      for (const c of node.children) {
        if (c.name === '#text') h += escapeHtml(c.text);
        else if (c.name === 'text:line-break') h += '<br>';
        else if (c.name === 'text:s') h += '&nbsp;'.repeat(Math.min(50, Number(attr(c, 'text:c', 1))));
        else if (c.name === 'text:tab') h += '&emsp;';
        else if (c.name === 'text:span' || c.name === 'text:a') {
          const st = spanStyle(attr(c, 'text:style-name'), pn);
          if (!base) base = st;
          const css = [];
          if (st.size !== base.size) css.push(`font-size:${st.size}px`);
          if (st.color !== base.color) css.push(`color:${st.color}`);
          if (st.bold !== base.bold) css.push(`font-weight:${st.bold ? 700 : 400}`);
          if (st.italic !== base.italic) css.push(`font-style:${st.italic ? 'italic' : 'normal'}`);
          const inner = inline(c, pn);
          h += css.length ? `<span style="${css.join(';')}">${inner}</span>` : inner;
        }
      }
      return h;
    };
    let align = null;
    const para = (p) => {
      const pn = attr(p, 'text:style-name');
      const a = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' }[styleProp(styles, pn, 'style:paragraph-properties', 'fo:text-align')] || 'left';
      if (!align) align = a;
      if (!base) base = spanStyle(null, pn);
      const inner = inline(p, pn) || '<br>';
      return { html: inner, align: a };
    };
    let html = '';
    const walk = (n) => {
      for (const c of n.children) {
        if (c.name === 'text:p' || c.name === 'text:h') { const r = para(c); html += `<p${r.align !== align ? ` style="text-align:${r.align}"` : ''}>${r.html}</p>`; } else if (c.name === 'text:list') {
          html += '<ul>';
          for (const li of kids(c, 'text:list-item')) {
            for (const lc of li.children) {
              if (lc.name === 'text:p' || lc.name === 'text:h') html += `<li>${para(lc).html}</li>`;
              else if (lc.name === 'text:list') walk({ children: [lc] });
            }
          }
          html += '</ul>';
        }
      }
    };
    walk(container);
    if (!textOf(container).trim() || !base) return null;
    return { html, style: { fontFamily: base.font || undefined, fontSize: base.size, fontWeight: base.bold ? 700 : 400, italic: base.italic, underline: base.underline, color: base.color, align: align || 'left', valign: cls === 'title' ? 'middle' : 'top', lineHeight: 1.15 } };
  };

  const SHAPE = { rectangle: 'rect', 'round-rectangle': 'rect', ellipse: 'ellipse', circle: 'ellipse', 'isosceles-triangle': 'triangle', 'right-triangle': 'triangle', 'right-arrow': 'arrow', 'left-arrow': 'arrow', star5: 'star', hexagon: 'hexagon', octagon: 'polygon', diamond: 'polygon', pentagon: 'polygon' };

  const slides = [];
  for (const page of pages) {
    const elements = [];
    let title = '';
    const pageStyle = attr(page, 'draw:style-name');
    const walk = async (node, master = false) => {
      for (const n of node.children) {
        const cls = attr(n, 'presentation:class');
        // Master pages: keep decorations, skip placeholder prompts (title/outline/page number …).
        if (master && (cls || n.name === 'presentation:notes')) continue;
        if (n.name === 'draw:g') { await walk(n, master); continue; }
        if (n.name === 'draw:frame') {
          const b = box(n);
          const img = kid(n, 'draw:image');
          const tb = kid(n, 'draw:text-box');
          if (img && !tb) {
            const ref = await imageRef(attr(img, 'xlink:href'));
            if (ref) elements.push(newElement('image', { ...b, z: elements.length + 1, props: { src: ref, fit: 'contain' } }));
          } else if (tb) {
            const t = textHtml(tb, cls);
            if (t) { elements.push(newElement('text', { ...b, z: elements.length + 1, content: t.html, style: t.style })); if (cls === 'title' && !title) title = textOf(tb).trim(); }
          }
        } else if (['draw:custom-shape', 'draw:rect', 'draw:ellipse', 'draw:circle'].includes(n.name)) {
          const b = box(n);
          const sn = attr(n, 'draw:style-name');
          const gp = (p) => styleProp(styles, sn, 'style:graphic-properties', p);
          const geomType = attr(kid(n, 'draw:enhanced-geometry'), 'draw:type');
          const shape = n.name === 'draw:ellipse' || n.name === 'draw:circle' ? 'ellipse' : SHAPE[geomType] || 'rect';
          const fill = gp('draw:fill') === 'none' ? 'transparent' : gp('draw:fill-color') || '#729fcf';
          const stroke = gp('draw:stroke') === 'none' ? 'transparent' : gp('svg:stroke-color') || '#3465a4';
          elements.push(newElement('shape', { ...b, z: elements.length + 1, style: { fill, stroke, strokeWidth: Math.max(1, Math.round(lengthToPx(gp('svg:stroke-width') || '0.03cm') * scale)) }, props: { shape } }));
          const t = textHtml(n, cls);
          if (t) elements.push(newElement('text', { ...b, z: elements.length + 1, content: t.html, style: { ...t.style, align: t.style.align || 'center', valign: 'middle' } }));
        } else if (n.name === 'draw:line') {
          const x1 = lengthToPx(attr(n, 'svg:x1')) * scale + geo.offX; const y1 = lengthToPx(attr(n, 'svg:y1')) * scale + geo.offY;
          const x2 = lengthToPx(attr(n, 'svg:x2')) * scale + geo.offX; const y2 = lengthToPx(attr(n, 'svg:y2')) * scale + geo.offY;
          const len = Math.hypot(x2 - x1, y2 - y1);
          elements.push(newElement('shape', { x: Math.round((x1 + x2) / 2 - len / 2), y: Math.round((y1 + y2) / 2 - 2), w: Math.round(len) || 1, h: 4, rotate: Math.round((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI), z: elements.length + 1, style: { fill: 'transparent', stroke: '#000000', strokeWidth: 3 }, props: { shape: 'line' } }));
        }
      }
    };
    const master = masters.get(attr(page, 'draw:master-page-name'));
    if (master) await walk(master, true);
    await walk(page);

    const notesNode = kid(page, 'presentation:notes');
    const notes = notesNode ? findAll(notesNode, 'draw:frame').filter((f) => (attr(f, 'presentation:class') || 'notes') === 'notes').flatMap((f) => findAll(f, 'draw:text-box')).map((tb) => kids(tb).filter((c) => c.name === 'text:p' || c.name === 'text:list').map(textOf).join('\n')).join('\n').trim() : '';

    // Page background: the page's own drawing-page style, else the master page's.
    const dp = (prop) => styleProp(styles, pageStyle, 'style:drawing-page-properties', prop) ?? styleProp(styles, attr(master, 'draw:style-name'), 'style:drawing-page-properties', prop);
    const fillColor = dp('draw:fill-color');
    const fillKind = dp('draw:fill');
    const smil = styleProp(styles, pageStyle, 'style:drawing-page-properties', 'smil:type');
    const transition = smil ? { type: /fade/i.test(smil) ? 'fade' : /wipe|bar|iris|clock/i.test(smil) ? 'wipe' : /push|slide/i.test(smil) ? 'slide-left' : 'fade', duration: 700 } : { type: 'cut', duration: 0 };
    slides.push(newSlide({
      title: title.slice(0, 200) || attr(page, 'draw:name', ''),
      notes,
      background: fillKind === 'solid' && fillColor ? { type: 'color', value: fillColor, fit: 'cover', dim: 0 } : { type: 'color', value: '#ffffff', fit: 'cover', dim: 0 },
      transition,
      hidden: styleProp(styles, pageStyle, 'style:drawing-page-properties', 'presentation:visibility') === 'hidden',
      elements,
    }));
  }

  const meta = await readZipXml(zip, 'meta.xml');
  return {
    title: textOf(findFirst(meta, 'dc:title')).trim() || path.basename(name).replace(/\.[^.]+$/, ''),
    slides,
    media: media.items,
    settings: { background: { type: 'color', value: '#ffffff' }, transition: { type: 'cut', duration: 0 } },
    warnings: [],
  };
}
