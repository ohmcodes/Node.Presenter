// PowerPoint export via pptxgenjs (16:9, 10in × 5.625in). The stage is 1920 px wide, so
// 1 inch = 192 px and 1 pt = 1920/720 px. Effects without a PowerPoint equivalent degrade to
// plain styling; transitions and hidden slides are patched into the XML afterwards because
// pptxgenjs has no API for them.
import fs from 'node:fs';
import path from 'node:path';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { htmlToText } from '../importers/util.js';
import { resolveAsset, themeVars, cssColor, cssFont, templateBackground } from './common.js';

const PX_PER_IN = 192;
const PT_PER_PX = 0.375;
const inch = (px) => Math.round((Number(px) / PX_PER_IN) * 1000) / 1000;
const pt = (px) => Math.max(1, Math.round(Number(px) * PT_PER_PX * 10) / 10);

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg' };
const dataUri = (p) => `${MIME[path.extname(p).toLowerCase()] || 'application/octet-stream'};base64,${fs.readFileSync(p).toString('base64')}`;

// Image pixel size from the file header (png/jpeg/gif/webp); null when unknown.
export function imageSize(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf.slice(0, 3).toString('latin1') === 'GIF') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    if (buf.slice(8, 12).toString('latin1') === 'WEBP') {
      const fmt = buf.slice(12, 16).toString('latin1');
      if (fmt === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (fmt === 'VP8L') { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
      if (fmt === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let o = 2;
      while (o < buf.length) {
        if (buf[o] !== 0xff) return null;
        const marker = buf[o + 1]; const len = buf.readUInt16BE(o + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: buf.readUInt16BE(o + 7), h: buf.readUInt16BE(o + 5) };
        o += 2 + len;
      }
    }
  } catch { /* unknown */ }
  return null;
}

// Fit an image of (iw, ih) into a box with `contain` semantics.
function containBox(box, size) {
  if (!size?.w || !size?.h) return box;
  const s = Math.min(box.w / size.w, box.h / size.h);
  const w = size.w * s; const h = size.h * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

// Sanitised slide HTML → pptxgenjs text runs (bold/italic/underline/colour/size, paragraphs, bullets).
export function htmlToRuns(html, vars) {
  const runs = [];
  const stack = [{}];
  const lists = [];
  let para = {};
  const breakPara = () => { const last = runs[runs.length - 1]; if (last && !last.options.breakLine) last.options.breakLine = true; };
  const styleOf = (attrs) => {
    const o = {};
    const st = /style\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || '';
    for (const decl of st.split(';')) {
      const [k, ...rest] = decl.split(':'); const v = rest.join(':').trim(); const key = k?.trim().toLowerCase();
      if (key === 'color') { const c = cssColor(v, vars); if (c) o.color = c.hex; } else if (key === 'font-size' && /px$/.test(v)) o.fontSize = pt(parseFloat(v));
      else if (key === 'font-weight') o.bold = v === 'bold' || Number(v) >= 600;
      else if (key === 'font-style') o.italic = v === 'italic';
      else if (key === 'font-family') { const f = cssFont(v, vars); if (f) o.fontFace = f; } else if (key === 'text-decoration' || key === 'text-decoration-line') { if (/underline/.test(v)) o.underline = { style: 'sng' }; if (/line-through/.test(v)) o.strike = 'sngStrike'; } else if (key === 'text-align') o.align = v;
    }
    const color = /color\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    if (color && !o.color) { const c = cssColor(color, vars); if (c) o.color = c.hex; }
    return o;
  };
  for (const tok of String(html || '').split(/(<[^>]+>)/)) {
    if (!tok) continue;
    const tag = /^<\s*(\/)?\s*([a-z0-9]+)([^>]*)>$/i.exec(tok);
    if (!tag) {
      const text = decode(tok.replace(/\s*\n\s*/g, ' '));
      if (!text) continue;
      const top = stack[stack.length - 1];
      runs.push({ text, options: { ...top, ...para } });
      para = { ...para, _used: true };
      continue;
    }
    const [, closing, nameRaw, attrs] = tag;
    const name = nameRaw.toLowerCase();
    if (name === 'br') { if (runs.length) runs[runs.length - 1].options.breakLine = true; else runs.push({ text: '', options: { breakLine: true } }); continue; }
    if (['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(name)) {
      breakPara();
      if (closing) {
        para = {};
        if (/^h\d$/.test(name)) for (let i = stack.length - 1; i > 0; i--) if (stack[i]._tag === name) { stack.splice(i); break; }
        continue;
      }
      const s = styleOf(attrs);
      para = {};
      if (s.align) para.align = s.align;
      if (name === 'li') {
        const kind = lists[lists.length - 1] || 'ul';
        para.bullet = kind === 'ol' ? { type: 'number' } : true;
        if (lists.length > 1) para.indentLevel = lists.length - 1;
      }
      if (/^h\d$/.test(name)) stack.push({ ...stack[stack.length - 1], bold: true, _tag: name }); // keep headings bold
      continue;
    }
    if (name === 'ul' || name === 'ol') { if (closing) lists.pop(); else lists.push(name); breakPara(); continue; }
    const INLINE = { b: { bold: true }, strong: { bold: true }, i: { italic: true }, em: { italic: true }, u: { underline: { style: 'sng' } }, s: { strike: 'sngStrike' }, strike: { strike: 'sngStrike' }, del: { strike: 'sngStrike' }, sup: { superscript: true }, sub: { subscript: true }, code: { fontFace: 'Consolas' } };
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i]._tag === name) { stack.splice(i); break; }
      continue;
    }
    if (INLINE[name] || name === 'span' || name === 'font' || name === 'a' || name === 'mark') {
      const extra = { ...(INLINE[name] || {}), ...styleOf(attrs) };
      delete extra.align;
      if (name === 'a') { const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]; if (/^https?:/i.test(href || '')) extra.hyperlink = { url: href }; }
      stack.push({ ...stack[stack.length - 1], ...extra, _tag: name });
    }
  }
  for (const r of runs) { delete r.options._tag; delete r.options._used; }
  // Trailing break would add an empty paragraph.
  if (runs.length) delete runs[runs.length - 1].options.breakLine;
  return runs;
}

const SHAPE = { rect: 'rect', ellipse: 'ellipse', triangle: 'triangle', line: 'line', arrow: 'rightArrow', star: 'star5', hexagon: 'hexagon', callout: 'wedgeRectCallout', polygon: 'octagon' };

function addElement(pptx, slide, el, ctx) {
  const box = { x: Number(el.x) || 0, y: Number(el.y) || 0, w: Math.max(1, Number(el.w) || 1), h: Math.max(1, Number(el.h) || 1) };
  const base = { x: inch(box.x), y: inch(box.y), w: inch(box.w), h: inch(box.h) };
  if (el.rotate) base.rotate = Number(el.rotate) % 360;
  const st = el.style || {};
  const opacity = el.opacity == null ? 1 : Number(el.opacity);
  const fillOf = (v) => {
    const c = cssColor(v, ctx.vars);
    if (!c) return null;
    const a = c.alpha * opacity;
    return a < 1 ? { color: c.hex, transparency: Math.round((1 - a) * 100) } : { color: c.hex };
  };

  if (el.type === 'text' || el.type === 'code') {
    const runs = el.type === 'code' ? [{ text: String(el.content || ''), options: { fontFace: 'Consolas' } }] : htmlToRuns(el.content, ctx.vars);
    if (!runs.length) return;
    const color = cssColor(st.color || 'var(--deck-text)', ctx.vars);
    const fill = st.fill ? fillOf(st.fill) : null;
    slide.addText(runs, {
      ...base,
      fontFace: cssFont(st.fontFamily || 'var(--deck-font-body)', ctx.vars) || 'Arial',
      fontSize: pt(st.fontSize || 40),
      color: color?.hex || 'FFFFFF',
      bold: st.fontWeight ? Number(st.fontWeight) >= 600 || st.fontWeight === 'bold' : false,
      italic: !!st.italic, underline: st.underline ? { style: 'sng' } : undefined,
      align: ['left', 'center', 'right', 'justify'].includes(st.align) ? st.align : 'left',
      valign: { top: 'top', middle: 'middle', bottom: 'bottom' }[st.valign] || 'top',
      margin: st.padding != null ? pt(st.padding) : 0,
      lineSpacingMultiple: st.lineHeight && Number(st.lineHeight) < 5 ? Number(st.lineHeight) : undefined,
      fit: 'none', wrap: true,
      ...(fill ? { fill } : {}),
      ...(color && color.alpha * opacity < 1 ? { transparency: Math.round((1 - color.alpha * opacity) * 100) } : {}),
    });
    return;
  }
  if (el.type === 'shape') {
    const kind = el.props?.shape || 'rect';
    const fill = fillOf(st.fill ?? 'var(--deck-accent)');
    const stroke = cssColor(st.stroke, ctx.vars);
    const opts = { ...base, fill: fill || { type: 'none' } };
    if (stroke && Number(st.strokeWidth) > 0) opts.line = { color: stroke.hex, width: pt(st.strokeWidth) };
    if (kind === 'line') { opts.line = { color: (stroke || fill || { hex: 'FFFFFF' }).hex || stroke?.hex, width: pt(st.strokeWidth || 4) }; delete opts.fill; opts.h = 0; opts.y = inch(box.y + box.h / 2); }
    let type = SHAPE[kind] || 'rect';
    if (type === 'rect' && Number(st.radius) > 0) { type = 'roundRect'; opts.rectRadius = Math.min(0.5, Number(st.radius) / Math.min(box.w, box.h)); }
    if (el.props?.flipH) opts.flipH = true;
    if (el.props?.flipV) opts.flipV = true;
    slide.addShape(type, opts);
    if (el.content && String(el.content).replace(/<[^>]+>/g, '').trim()) addElement(pptx, slide, { ...el, type: 'text', style: { ...st, fill: null, align: st.align || 'center', valign: st.valign || 'middle' } }, ctx);
    return;
  }
  if (el.type === 'svg' && /^\s*<svg[\s>]/i.test(el.content || '')) {
    // Inline SVG (e.g. imported freeform shapes) → embedded SVG picture.
    const svg = el.content.includes('xmlns=') ? el.content : el.content.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    slide.addImage({ ...base, data: `image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` });
    return;
  }
  if (el.type === 'image' || el.type === 'svg' || el.type === 'icon') {
    const file = resolveAsset(el.props?.src);
    if (!file) { if (el.props?.src) ctx.warnings.add('Remote images are not embedded.'); return; }
    const size = imageSize(fs.readFileSync(file));
    const fit = el.props?.fit || 'contain';
    const b = fit === 'fill' || fit === 'cover' || !size ? box : containBox(box, size);
    const opts = { x: inch(b.x), y: inch(b.y), w: inch(b.w), h: inch(b.h), data: dataUri(file) };
    if (fit === 'cover' && size) opts.sizing = { type: 'cover', w: inch(box.w), h: inch(box.h) };
    if (el.rotate) opts.rotate = Number(el.rotate) % 360;
    if (opacity < 1) opts.transparency = Math.round((1 - opacity) * 100);
    slide.addImage(opts);
    return;
  }
  if (el.type === 'video' || el.type === 'audio') {
    const file = resolveAsset(el.props?.src);
    const poster = resolveAsset(el.props?.poster);
    if (file) {
      const opts = { ...base, type: el.type, data: dataUri(file), extn: path.extname(file).slice(1).toLowerCase() };
      if (poster) opts.cover = dataUri(poster);
      slide.addMedia(opts);
    } else if (/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(el.props?.src || '')) {
      slide.addMedia({ ...base, type: 'online', link: el.props.src });
    } else ctx.warnings.add('Some media could not be embedded.');
    return;
  }
  if (el.type === 'table') {
    let rows = [];
    try { rows = JSON.parse(el.content || '[]'); } catch { /* ignore */ }
    if (!Array.isArray(rows) || !rows.length) return;
    const data = rows.map((r) => (Array.isArray(r) ? r : r?.cells || []).map((c) => ({ text: htmlToText(typeof c === 'object' ? c?.text ?? '' : String(c ?? '')) })));
    const color = cssColor(st.color || 'var(--deck-text)', ctx.vars);
    slide.addTable(data, { ...base, fontSize: pt(st.fontSize || 28), color: color?.hex || 'FFFFFF', border: { type: 'solid', pt: 1, color: '888888' }, fontFace: cssFont(st.fontFamily || 'var(--deck-font-body)', ctx.vars) || 'Arial' });
    return;
  }
  if (el.type === 'chart' && Array.isArray(el.props?.data) && el.props.data.length) {
    const kind = { bar: pptx.ChartType.bar, line: pptx.ChartType.line, pie: pptx.ChartType.pie }[el.props.kind] || pptx.ChartType.bar;
    slide.addChart(kind, [{ name: 'Series 1', labels: el.props.data.map((d) => String(d[0])), values: el.props.data.map((d) => Number(d[1]) || 0) }], { ...base });
    return;
  }
  if (el.type === 'embed') {
    slide.addText([{ text: String(el.props?.src || 'Embedded content'), options: { hyperlink: /^https?:/i.test(el.props?.src || '') ? { url: el.props.src } : undefined } }], { ...base, fontSize: 14, color: '888888', align: 'center', valign: 'middle', fill: { color: '222222' } });
  }
}

function applyBackground(slide, bg, ctx) {
  if (!bg) return;
  const fromUrl = (url) => { const f = resolveAsset(url); if (f && !f.endsWith('.svg')) { slide.background = { data: dataUri(f) }; return true; } return false; };
  if (bg.type === 'color' || bg.type === 'gradient') { const c = cssColor(bg.value, ctx.vars); if (c) slide.background = { color: c.hex }; return; }
  if (bg.type === 'image' && fromUrl(bg.value)) return;
  if (bg.type === 'template') {
    const t = templateBackground(bg.value);
    if (t?.src && fromUrl(t.src)) return;
    const c = cssColor(t?.css || ctx.vars['--deck-bg'], ctx.vars);
    if (c) slide.background = { color: c.hex };
    return;
  }
  const c = cssColor(ctx.vars['--deck-bg'], ctx.vars);
  if (c) slide.background = { color: c.hex };
}

const TRANSITION_XML = {
  fade: '<p:fade/>', blur: '<p:fade/>', morph: '<p:fade/>', cut: '<p:cut/>', zoom: '<p:zoom/>', wipe: '<p:wipe dir="r"/>',
  'slide-left': '<p:push dir="l"/>', 'slide-up': '<p:push dir="u"/>', flip: '<p:split orient="vert" dir="out"/>',
};

// Insert <p:transition> and show="0" into the generated slide XML parts.
async function patchXml(buf, meta) {
  const zip = await JSZip.loadAsync(buf);
  for (let i = 0; i < meta.length; i++) {
    const p = `ppt/slides/slide${i + 1}.xml`;
    const f = zip.file(p);
    if (!f) continue;
    let xml = await f.async('string');
    const { transition, hidden, advance } = meta[i];
    if (hidden) xml = xml.replace(/<p:sld\b/, '<p:sld show="0"');
    const fx = transition && TRANSITION_XML[transition.type];
    if (fx || advance) {
      const dur = Math.max(0, Math.round(Number(transition?.duration) || 0));
      const spd = dur >= 900 ? 'slow' : dur >= 600 ? 'med' : 'fast';
      const adv = advance ? ` advTm="${Math.round(advance)}"` : '';
      const tx = `<p:transition spd="${spd}"${adv}>${fx || ''}</p:transition>`;
      xml = xml.includes('</p:clrMapOvr>') ? xml.replace('</p:clrMapOvr>', `</p:clrMapOvr>${tx}`) : xml.replace(/(<p:timing|<p:extLst|<\/p:sld>)/, `${tx}$1`);
    }
    zip.file(p, xml);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function exportPptx(deck) {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = deck.title;
  pptx.author = 'StageSync';
  const ctx = { vars: themeVars(deck), warnings: new Set() };
  const meta = [];
  for (const s of deck.slides) {
    const slide = pptx.addSlide();
    applyBackground(slide, s.background || deck.settings?.background, ctx);
    const els = [...(s.elements || [])].sort((a, b) => (a.z || 0) - (b.z || 0));
    for (const el of els) {
      try { addElement(pptx, slide, el, ctx); } catch (e) { ctx.warnings.add(`Skipped a ${el.type} element: ${e.message}`); }
    }
    const notes = htmlToText(s.notes);
    if (notes) slide.addNotes(notes);
    meta.push({ transition: s.transition || deck.settings?.transition, hidden: !!s.hidden, advance: s.duration || null });
  }
  const raw = await pptx.write({ outputType: 'nodebuffer' });
  return { buffer: await patchXml(raw, meta), warnings: [...ctx.warnings] };
}
