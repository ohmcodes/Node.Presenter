// Native PowerPoint (.pptx/.ppsx/.potx/.pptm) importer: jszip + fast-xml-parser, no LibreOffice.
// Maps OOXML (EMU coordinates, theme colours, placeholders) onto the StageSync deck schema
// (1920×1080 px stage). Everything is best effort: unknown parts are skipped, never fatal.
import path from 'node:path';
import { newSlide, newElement } from '../deckModel.js';
import {
  ImportError, MediaBag, LIMITS, loadZip, readZipXml, resolvePart, kids, kid, q, attr, textOf, findAll, findFirst,
  escapeHtml, hexToRgb, rgbToHex, rgbToHsl, hslToRgb, mimeOf, extOf,
} from './util.js';

const STAGE_W = 1920; const STAGE_H = 1080;
const EMU_PER_PT = 12700;
const BROWSER_IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);

const REL = {
  slide: '/slide', layout: '/slideLayout', master: '/slideMaster', theme: '/theme', notes: '/notesSlide',
  image: '/image', video: '/video', audio: '/audio', media: '/media', officeDoc: '/officeDocument',
};
const relIs = (r, kind) => r?.type?.endsWith(kind);

async function readRels(zip, part) {
  const relsPath = path.posix.join(path.posix.dirname(part), '_rels', `${path.posix.basename(part)}.rels`);
  const x = await readZipXml(zip, relsPath);
  const map = new Map();
  for (const r of kids(kid(x, 'Relationships'), 'Relationship')) {
    const external = attr(r, 'TargetMode') === 'External';
    map.set(attr(r, 'Id'), { type: attr(r, 'Type', ''), external, target: external ? attr(r, 'Target') : resolvePart(part, attr(r, 'Target')) });
  }
  return map;
}
const relOfType = (rels, kind) => [...rels.values()].find((r) => relIs(r, kind));

// ---------------------------------------------------------------------------
export async function importPptx(buffer, { name = 'presentation.pptx' } = {}) {
  const zip = await loadZip(buffer);
  const rootRels = await readRels(zip, '');
  const presPath = relOfType(rootRels, REL.officeDoc)?.target || 'ppt/presentation.xml';
  const presDoc = await readZipXml(zip, presPath);
  const pres = kid(presDoc, 'p:presentation');
  if (!pres) throw new ImportError('Not a PowerPoint presentation (ppt/presentation.xml missing).', 415);

  const sz = kid(pres, 'p:sldSz');
  const cx = Number(attr(sz, 'cx', 12192000)) || 12192000;
  const cy = Number(attr(sz, 'cy', 6858000)) || 6858000;
  // Uniform scale keeps aspect ratio; 4:3 decks are pillarboxed on the 16:9 stage.
  const scale = Math.min(STAGE_W / cx, STAGE_H / cy);
  const geo = { scale, offX: (STAGE_W - cx * scale) / 2, offY: (STAGE_H - cy * scale) / 2 };

  const presRels = await readRels(zip, presPath);
  const slideRids = kids(q(pres, 'p:sldIdLst'), 'p:sldId').map((n) => attr(n, 'r:id'));
  if (slideRids.length > LIMITS.maxSlides) throw new ImportError(`Too many slides (max ${LIMITS.maxSlides}).`);

  const media = new MediaBag();
  const warnings = new Set();
  const parts = new Map(); // cache of parsed layouts/masters/themes
  const env = { zip, geo, media, warnings, parts };

  const slides = [];
  for (const rid of slideRids) {
    const rel = presRels.get(rid);
    if (!rel?.target) continue;
    try {
      const s = await parseSlide(env, rel.target);
      if (s) slides.push(s);
    } catch (e) {
      warnings.add(`Slide ${slides.length + 1} skipped: ${e.message}`);
    }
  }
  if (!slides.length) throw new ImportError('No slides found in the presentation.');

  const core = await readZipXml(zip, 'docProps/core.xml');
  const title = textOf(findFirst(core, 'dc:title')).trim() || path.basename(name).replace(/\.[^.]+$/, '');
  return {
    title,
    slides,
    media: media.items,
    // Imported decks carry their own backgrounds; PowerPoint's default transition is a cut.
    settings: { background: { type: 'color', value: '#ffffff' }, transition: { type: 'cut', duration: 0 }, fontHeading: env.fontHeading || 'Inter', fontBody: env.fontBody || 'Inter' },
    warnings: [...warnings],
  };
}

// ---- Parts: layout → master → theme --------------------------------------
async function loadPart(env, partPath) {
  if (env.parts.has(partPath)) return env.parts.get(partPath);
  const xml = await readZipXml(env.zip, partPath);
  const rels = await readRels(env.zip, partPath);
  const root = (xml?.children || []).find((c) => c.name && !c.name.startsWith('?') && c.name !== '#text');
  const part = { path: partPath, xml, root, rels };
  env.parts.set(partPath, part);
  return part;
}

async function masterChain(env, slidePart) {
  const layoutRel = relOfType(slidePart.rels, REL.layout);
  const layout = layoutRel?.target ? await loadPart(env, layoutRel.target) : null;
  const masterRel = layout && relOfType(layout.rels, REL.master);
  const master = masterRel?.target ? await loadPart(env, masterRel.target) : null;
  if (master && !master.theme) {
    const themeRel = relOfType(master.rels, REL.theme);
    master.theme = parseTheme(themeRel?.target ? await readZipXml(env.zip, themeRel.target) : null);
    master.clrMap = kid(master.root, 'p:clrMap')?.attrs || {};
    if (!env.fontHeading) { env.fontHeading = master.theme.major; env.fontBody = master.theme.minor; }
  }
  return { layout, master };
}

function parseTheme(xml) {
  const els = findFirst(xml, 'a:themeElements');
  const colors = {};
  for (const c of kids(kid(els, 'a:clrScheme'))) {
    if (!c.name?.startsWith('a:')) continue;
    const v = kid(c, 'a:srgbClr') ? attr(kid(c, 'a:srgbClr'), 'val') : attr(kid(c, 'a:sysClr'), 'lastClr');
    if (v) colors[c.name.slice(2)] = `#${v}`;
  }
  const fs = kid(els, 'a:fontScheme');
  return {
    colors: { dk1: '#000000', lt1: '#ffffff', dk2: '#1f497d', lt2: '#eeece1', accent1: '#4f81bd', accent2: '#c0504d', accent3: '#9bbb59', accent4: '#8064a2', accent5: '#4bacc6', accent6: '#f79646', hlink: '#0000ff', folHlink: '#800080', ...colors },
    major: attr(q(fs, 'a:majorFont', 'a:latin'), 'typeface') || 'Calibri Light',
    minor: attr(q(fs, 'a:minorFont', 'a:latin'), 'typeface') || 'Calibri',
  };
}

// ---- Colours & fills -------------------------------------------------------
const COLOR_TAGS = ['a:srgbClr', 'a:schemeClr', 'a:sysClr', 'a:prstClr', 'a:scrgbClr', 'a:hslClr'];
const PRESET = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080' };

function colorFrom(container, ctx) {
  const n = (container?.children || []).find((c) => COLOR_TAGS.includes(c.name));
  if (!n) return null;
  let hex = '#000000';
  if (n.name === 'a:srgbClr') hex = `#${attr(n, 'val', '000000')}`;
  else if (n.name === 'a:sysClr') hex = `#${attr(n, 'lastClr', '000000')}`;
  else if (n.name === 'a:prstClr') hex = PRESET[attr(n, 'val')] || '#000000';
  else if (n.name === 'a:scrgbClr') hex = rgbToHex(...['r', 'g', 'b'].map((k) => (Number(attr(n, k, 0)) / 100000) * 255));
  else if (n.name === 'a:schemeClr') {
    let key = attr(n, 'val');
    if (key === 'phClr') return ctx.phClr || null;
    const map = ctx.master?.clrMap || {};
    key = map[key] || { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }[key] || key;
    hex = ctx.master?.theme?.colors?.[key] || '#000000';
  }
  let [r, g, b] = hexToRgb(hex);
  let alpha = 1;
  for (const m of n.children) {
    const v = Number(attr(m, 'val', 0)) / 100000;
    if (m.name === 'a:alpha') alpha = v;
    else if (m.name === 'a:lumMod' || m.name === 'a:lumOff') {
      const [h, s, l] = rgbToHsl(r, g, b);
      [r, g, b] = hslToRgb(h, s, Math.min(1, Math.max(0, m.name === 'a:lumMod' ? l * v : l + v)));
    } else if (m.name === 'a:tint') { r += (255 - r) * (1 - v); g += (255 - g) * (1 - v); b += (255 - b) * (1 - v); } else if (m.name === 'a:shade') { r *= v; g *= v; b *= v; }
  }
  const out = rgbToHex(r, g, b);
  return alpha < 1 ? `rgba(${hexToRgb(out).join(',')},${+alpha.toFixed(3)})` : out;
}

// Returns { kind: 'none'|'color'|'gradient'|'image', value } or null when no fill is specified.
function fillFrom(spPr, ctx, partRels) {
  if (!spPr) return null;
  if (kid(spPr, 'a:noFill')) return { kind: 'none' };
  const solid = kid(spPr, 'a:solidFill');
  if (solid) return { kind: 'color', value: colorFrom(solid, ctx) };
  const grad = kid(spPr, 'a:gradFill');
  if (grad) {
    const stops = kids(kid(grad, 'a:gsLst'), 'a:gs').map((gs) => `${colorFrom(gs, ctx)} ${Math.round(Number(attr(gs, 'pos', 0)) / 1000)}%`);
    const ang = Number(attr(kid(grad, 'a:lin'), 'ang', 0)) / 60000;
    if (stops.length) return { kind: 'gradient', value: kid(grad, 'a:path') ? `radial-gradient(circle, ${stops.join(', ')})` : `linear-gradient(${Math.round(ang + 90)}deg, ${stops.join(', ')})` };
  }
  const blip = kid(kid(spPr, 'a:blipFill') || {}, 'a:blip');
  if (blip) {
    const ref = mediaFromRel(ctx.env, partRels, attr(blip, 'r:embed'));
    if (ref) return { kind: 'image', value: ref };
  }
  return null;
}

// Store a related media part (image/video/audio) once and return its ssref placeholder.
async function readMedia(env, target) {
  const f = target && env.zip.file(target);
  if (!f) return null;
  const ext = extOf(target);
  if (!BROWSER_IMAGES.has(ext) && mimeOf(target).startsWith('image/')) { env.warnings.add(`Skipped ${ext.toUpperCase()} image (not supported by browsers).`); return null; }
  const buf = await f.async('nodebuffer');
  return env.media.add(buf, path.posix.basename(target), mimeOf(target), target);
}
// Synchronous wrapper: media is collected in a pre-pass (see collectMedia) so lookups here are sync.
function mediaFromRel(env, rels, rid) {
  const r = rid && rels?.get(rid);
  if (!r || r.external || !r.target) return null;
  return env.mediaRefs?.get(r.target) || null;
}
async function collectMedia(env, part) {
  env.mediaRefs ||= new Map();
  for (const r of part.rels.values()) {
    if (r.external || !r.target || env.mediaRefs.has(r.target)) continue;
    if (relIs(r, REL.image) || relIs(r, REL.video) || relIs(r, REL.audio) || relIs(r, REL.media)) {
      env.mediaRefs.set(r.target, await readMedia(env, r.target));
    }
  }
}

// ---- Background ------------------------------------------------------------
function backgroundOf(part, ctx) {
  const bg = q(part?.root, 'p:cSld', 'p:bg');
  if (!bg) return null;
  const bgPr = kid(bg, 'p:bgPr');
  if (bgPr) {
    const f = fillFrom(bgPr, ctx, part.rels);
    if (f?.kind === 'color') return { type: 'color', value: f.value };
    if (f?.kind === 'gradient') return { type: 'gradient', value: f.value };
    if (f?.kind === 'image') return { type: 'image', value: f.value, fit: 'cover', dim: 0 };
  }
  const ref = kid(bg, 'p:bgRef');
  if (ref) { const c = colorFrom(ref, ctx); if (c) return { type: 'color', value: c }; }
  return null;
}

// ---- Placeholders & text style inheritance ---------------------------------
const phKind = (type) => (type === 'title' || type === 'ctrTitle' ? 'title' : ['dt', 'ftr', 'sldNum', 'hdr'].includes(type) ? 'other' : 'body');
const phOf = (sp) => {
  const ph = findFirst(kid(sp, 'p:nvSpPr') || kid(sp, 'p:nvPicPr') || kid(sp, 'p:nvGraphicFramePr'), 'p:ph');
  return ph ? { type: attr(ph, 'type', 'body'), idx: attr(ph, 'idx'), explicitType: !!attr(ph, 'type') } : null;
};

function findPlaceholder(part, ph) {
  if (!part?.root || !ph) return null;
  const shapes = findAll(q(part.root, 'p:cSld', 'p:spTree'), 'p:sp');
  const norm = (t) => ({ ctrTitle: 'title', subTitle: 'body', obj: 'body' }[t] || t);
  let hit = ph.idx != null ? shapes.find((s) => phOf(s)?.idx === ph.idx) : null;
  if (!hit) hit = shapes.find((s) => { const p = phOf(s); return p && p.type === ph.type; });
  if (!hit) hit = shapes.find((s) => { const p = phOf(s); return p && norm(p.type) === norm(ph.type); });
  return hit || null;
}

const lvlNode = (lst, lvl) => kid(lst, `a:lvl${lvl}pPr`);
// Merge paragraph-level defaults: first defined value wins along the chain.
function levelDefaults(chain, lvl, ctx) {
  const out = {};
  for (const lst of chain) {
    const p = lvlNode(lst, lvl);
    if (!p) continue;
    const d = kid(p, 'a:defRPr');
    if (out.algn == null && attr(p, 'algn')) out.algn = attr(p, 'algn');
    if (out.bullet == null) { if (kid(p, 'a:buNone')) out.bullet = false; else if (kid(p, 'a:buChar') || kid(p, 'a:buAutoNum')) out.bullet = kid(p, 'a:buAutoNum') ? 'ol' : 'ul'; }
    if (d) {
      if (out.sz == null && attr(d, 'sz')) out.sz = Number(attr(d, 'sz'));
      if (out.b == null && attr(d, 'b') != null) out.b = attr(d, 'b') === '1';
      if (out.i == null && attr(d, 'i') != null) out.i = attr(d, 'i') === '1';
      if (out.color == null && kid(d, 'a:solidFill')) out.color = colorFrom(kid(d, 'a:solidFill'), ctx);
      if (out.font == null && kid(d, 'a:latin')) out.font = attr(kid(d, 'a:latin'), 'typeface');
    }
  }
  return out;
}

function resolveFont(face, ctx) {
  if (!face) return null;
  if (face.startsWith('+mj')) return ctx.master?.theme?.major || null;
  if (face.startsWith('+mn')) return ctx.master?.theme?.minor || null;
  return face;
}

// ---- Text ------------------------------------------------------------------
const ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' };
const VALIGN = { t: 'top', ctr: 'middle', b: 'bottom' };

function parseText(txBody, ctx, info) {
  if (!txBody) return null;
  const paras = kids(txBody, 'a:p');
  if (!paras.some((p) => textOf(p).trim())) return null;
  const bodyPr = kid(txBody, 'a:bodyPr');
  const fontScale = Number(attr(kid(bodyPr, 'a:normAutofit'), 'fontScale', 100000)) / 100000;
  const pxPerPt = EMU_PER_PT * ctx.env.geo.scale;
  // Chain for lstStyle inheritance: shape → layout placeholder → master placeholder → master txStyles.
  const chain = [kid(txBody, 'a:lstStyle'), kid(info.layoutPh && kid(info.layoutPh, 'p:txBody'), 'a:lstStyle'), kid(info.masterPh && kid(info.masterPh, 'p:txBody'), 'a:lstStyle')];
  const tx = q(ctx.master?.root, 'p:txStyles');
  const kind = info.ph ? phKind(info.ph.type) : 'other';
  chain.push(kid(tx, kind === 'title' ? 'p:titleStyle' : kind === 'body' ? 'p:bodyStyle' : 'p:otherStyle'));
  const tx1 = colorFrom({ children: [{ name: 'a:schemeClr', attrs: { val: 'tx1' }, children: [] }] }, ctx) || '#000000';

  const runsOut = [];
  const parasOut = [];
  for (const p of paras) {
    const pPr = kid(p, 'a:pPr');
    const lvl = Math.min(9, Number(attr(pPr, 'lvl', 0)) + 1);
    const def = levelDefaults(chain, lvl, ctx);
    let bullet = def.bullet ?? false;
    if (kind !== 'body' && def.bullet == null) bullet = false;
    if (pPr && kid(pPr, 'a:buNone')) bullet = false;
    else if (pPr && kid(pPr, 'a:buAutoNum')) bullet = 'ol';
    else if (pPr && kid(pPr, 'a:buChar')) bullet = 'ul';
    const align = ALIGN[attr(pPr, 'algn') || def.algn] || 'left';
    const runs = [];
    for (const r of p.children) {
      if (r.name === 'a:br') { runs.push({ br: true }); continue; }
      if (r.name !== 'a:r' && r.name !== 'a:fld') continue;
      const rPr = kid(r, 'a:rPr');
      const sz = Number(attr(rPr, 'sz')) || def.sz || (kind === 'title' ? 4400 : kind === 'body' ? 2800 : 1800);
      const run = {
        text: textOf(kid(r, 'a:t')),
        size: Math.round((sz / 100) * pxPerPt * fontScale),
        bold: attr(rPr, 'b') != null ? attr(rPr, 'b') === '1' : !!def.b,
        italic: attr(rPr, 'i') != null ? attr(rPr, 'i') === '1' : !!def.i,
        underline: !!attr(rPr, 'u') && attr(rPr, 'u') !== 'none',
        strike: !!attr(rPr, 'strike') && attr(rPr, 'strike') !== 'noStrike',
        color: (kid(rPr, 'a:solidFill') && colorFrom(kid(rPr, 'a:solidFill'), ctx)) || def.color || tx1,
        font: resolveFont(attr(kid(rPr, 'a:latin'), 'typeface') || def.font || (kind === 'title' ? '+mj-lt' : '+mn-lt'), ctx),
      };
      runs.push(run); runsOut.push(run);
    }
    parasOut.push({ align, bullet, runs, lvl });
  }
  if (!runsOut.length) return null;

  // Element style = first run; runs only carry inline styles where they differ.
  const base = runsOut[0];
  const firstAlign = parasOut[0].align;
  const runHtml = (r) => {
    if (r.br) return '<br>';
    let h = escapeHtml(r.text);
    const css = [];
    if (r.size !== base.size) css.push(`font-size:${r.size}px`);
    if (r.color !== base.color) css.push(`color:${r.color}`);
    if (r.font !== base.font && r.font) css.push(`font-family:'${r.font.replace(/'/g, '')}'`);
    if (r.bold !== base.bold) css.push(`font-weight:${r.bold ? 700 : 400}`);
    if (r.italic !== base.italic) css.push(`font-style:${r.italic ? 'italic' : 'normal'}`);
    if (css.length) h = `<span style="${css.join(';')}">${h}</span>`;
    if (r.underline && !base.underline) h = `<u>${h}</u>`;
    if (r.strike) h = `<s>${h}</s>`;
    return h;
  };
  let html = '';
  let list = null;
  for (const p of parasOut) {
    const inner = p.runs.map(runHtml).join('') || '<br>';
    const st = p.align !== firstAlign ? ` style="text-align:${p.align}"` : '';
    if (p.bullet) {
      if (list !== p.bullet) { if (list) html += `</${list}>`; html += `<${p.bullet}>`; list = p.bullet; }
      html += `<li${st}${p.lvl > 1 ? ` data-level="${p.lvl - 1}"` : ''}>${inner}</li>`;
    } else {
      if (list) { html += `</${list}>`; list = null; }
      html += `<p${st}>${inner}</p>`;
    }
  }
  if (list) html += `</${list}>`;

  const ins = (k, d) => Number(attr(bodyPr, k, d)) * ctx.env.geo.scale;
  return {
    html,
    plain: parasOut.map((p) => p.runs.map((r) => (r.br ? '\n' : r.text)).join('')).join('\n'),
    style: {
      fontFamily: base.font || undefined, fontSize: base.size, fontWeight: base.bold ? 700 : 400, italic: base.italic, underline: base.underline,
      color: base.color, align: firstAlign, valign: VALIGN[attr(bodyPr, 'anchor')] || (kind === 'title' ? 'middle' : 'top'), lineHeight: 1.15,
      padding: Math.round((ins('lIns', 91440) + ins('tIns', 45720)) / 2),
    },
  };
}

// ---- Geometry ----------------------------------------------------------------
const topTransform = (geo) => (x, y, w, h) => ({ x: geo.offX + x * geo.scale, y: geo.offY + y * geo.scale, w: w * geo.scale, h: h * geo.scale });

function xfrmOf(node) {
  const x = kid(node, 'a:xfrm') || kid(node, 'p:xfrm');
  if (!x || !kid(x, 'a:off')) return null;
  const off = kid(x, 'a:off'); const ext = kid(x, 'a:ext');
  return { x: Number(attr(off, 'x', 0)), y: Number(attr(off, 'y', 0)), w: Number(attr(ext, 'cx', 0)), h: Number(attr(ext, 'cy', 0)), rot: Number(attr(x, 'rot', 0)) / 60000, chOff: kid(x, 'a:chOff'), chExt: kid(x, 'a:chExt') };
}

// Group shapes: map child coordinates into the parent's space, then apply the parent transform.
function groupTransform(parentTf, grpSpPr) {
  const g = xfrmOf(grpSpPr);
  if (!g) return parentTf;
  const chX = Number(attr(g.chOff, 'x', g.x)); const chY = Number(attr(g.chOff, 'y', g.y));
  const sx = g.w / (Number(attr(g.chExt, 'cx', g.w)) || g.w || 1); const sy = g.h / (Number(attr(g.chExt, 'cy', g.h)) || g.h || 1);
  return (x, y, w, h) => parentTf(g.x + (x - chX) * sx, g.y + (y - chY) * sy, w * sx, h * sy);
}

const r2 = (n) => Math.round(n * 100) / 100;
function frame(tf, xf) {
  const f = tf(xf.x, xf.y, xf.w, xf.h);
  return { x: r2(f.x), y: r2(f.y), w: r2(Math.max(1, f.w)), h: r2(Math.max(1, f.h)), rotate: r2(xf.rot || 0) };
}

const SHAPES = {
  rect: 'rect', roundRect: 'rect', snipRoundRect: 'rect', round2SameRect: 'rect', snip1Rect: 'rect', flowChartProcess: 'rect', flowChartAlternateProcess: 'rect',
  ellipse: 'ellipse', flowChartConnector: 'ellipse', donut: 'ellipse', pie: 'ellipse', chord: 'ellipse',
  triangle: 'triangle', rtTriangle: 'triangle', flowChartExtract: 'triangle',
  line: 'line', straightConnector1: 'line', bentConnector2: 'line', bentConnector3: 'line', curvedConnector3: 'line',
  rightArrow: 'arrow', leftArrow: 'arrow', upArrow: 'arrow', downArrow: 'arrow', leftRightArrow: 'arrow', notchedRightArrow: 'arrow', chevron: 'arrow', homePlate: 'arrow',
  star5: 'star', star4: 'star', star6: 'star', star7: 'star', star8: 'star', star10: 'star', star12: 'star', star16: 'star', star24: 'star', star32: 'star',
  hexagon: 'hexagon', octagon: 'polygon', pentagon: 'polygon', decagon: 'polygon', dodecagon: 'polygon', heptagon: 'polygon', diamond: 'polygon', parallelogram: 'polygon', trapezoid: 'polygon', flowChartDecision: 'polygon',
  wedgeRectCallout: 'callout', wedgeRoundRectCallout: 'callout', wedgeEllipseCallout: 'callout', cloudCallout: 'callout', borderCallout1: 'callout',
};
const ARROW_ROT = { leftArrow: 180, upArrow: 270, downArrow: 90 };
const POLY_SIDES = { octagon: 8, pentagon: 5, decagon: 10, dodecagon: 12, heptagon: 7, diamond: 4 };

function lineOf(spPr, style, ctx) {
  const ln = kid(spPr, 'a:ln');
  const w = ln && attr(ln, 'w') ? Number(attr(ln, 'w')) * ctx.env.geo.scale : null;
  if (ln && kid(ln, 'a:noFill')) return null;
  const c = ln && kid(ln, 'a:solidFill') ? colorFrom(kid(ln, 'a:solidFill'), ctx) : null;
  if (c) return { color: c, width: w ?? Math.max(1, 9525 * ctx.env.geo.scale) };
  const ref = kid(style, 'a:lnRef');
  if (ref && Number(attr(ref, 'idx', 0)) > 0) { const rc = colorFrom(ref, ctx); if (rc) return { color: rc, width: w ?? Math.max(1, 12700 * ctx.env.geo.scale) }; }
  return null;
}

// ---- Shape tree ------------------------------------------------------------
// Walks p:spTree in document order (= z-order) and returns StageSync elements.
// spIds maps OOXML shape ids (cNvPr@id) → element ids, used to bind animations.
function walkTree(tree, ctx, tf, out, { skipPlaceholders = false } = {}) {
  for (const n of tree?.children || []) {
    try {
      if (n.name === 'p:sp') shapeEl(n, ctx, tf, out, skipPlaceholders);
      else if (n.name === 'p:cxnSp') connectorEl(n, ctx, tf, out);
      else if (n.name === 'p:pic') picEl(n, ctx, tf, out, skipPlaceholders);
      else if (n.name === 'p:grpSp') walkTree(n, ctx, groupTransform(tf, kid(n, 'p:grpSpPr')), out, { skipPlaceholders });
      else if (n.name === 'p:graphicFrame') frameEl(n, ctx, tf, out);
      else if (n.name === 'mc:AlternateContent') {
        const alt = kid(n, 'mc:Fallback') || kid(n, 'mc:Choice');
        if (alt) walkTree(alt, ctx, tf, out, { skipPlaceholders });
      }
    } catch (e) { ctx.env.warnings.add(`Skipped a shape: ${e.message}`); }
  }
  return out;
}

const cNvPrOf = (n) => findFirst(kid(n, 'p:nvSpPr') || kid(n, 'p:nvPicPr') || kid(n, 'p:nvCxnSpPr') || kid(n, 'p:nvGraphicFramePr'), 'p:cNvPr');
function bind(ctx, n, el) {
  const id = attr(cNvPrOf(n), 'id');
  if (id == null) return;
  if (!ctx.spIds.has(id)) ctx.spIds.set(id, []);
  ctx.spIds.get(id).push(el);
}

function shapeEl(sp, ctx, tf, out, skipPlaceholders) {
  const ph = phOf(sp);
  if (ph && skipPlaceholders) return; // layout/master placeholders are prompts, not content
  const spPr = kid(sp, 'p:spPr');
  let xf = xfrmOf(spPr);
  const layoutPh = ph ? findPlaceholder(ctx.layout, ph) : null;
  const masterPh = ph ? findPlaceholder(ctx.master, layoutPh ? phOf(layoutPh) || ph : ph) : null;
  // Placeholder inheritance: slide shape without xfrm takes its frame from layout, then master.
  if (!xf && layoutPh) xf = xfrmOf(kid(layoutPh, 'p:spPr'));
  if (!xf && masterPh) xf = xfrmOf(kid(masterPh, 'p:spPr'));
  if (!xf) return;
  const box = frame(tf, xf);
  const style = kid(sp, 'p:style');
  const sctx = { ...ctx, phClr: colorFrom(kid(style, 'a:fillRef'), ctx) };
  let fill = fillFrom(spPr, sctx, ctx.rels);
  if (!fill && style && Number(attr(kid(style, 'a:fillRef'), 'idx', 0)) > 0) fill = { kind: 'color', value: sctx.phClr };
  if (!fill && layoutPh) fill = fillFrom(kid(layoutPh, 'p:spPr'), sctx, ctx.layout.rels);
  const line = lineOf(spPr, style, ctx);
  const prst = attr(kid(spPr, 'a:prstGeom'), 'prst') || (kid(spPr, 'a:custGeom') ? 'rect' : 'rect');
  const isTextBox = attr(findFirst(kid(sp, 'p:nvSpPr'), 'p:cNvSpPr'), 'txBox') === '1';
  const text = parseText(kid(sp, 'p:txBody'), ctx, { ph, layoutPh, masterPh });
  const fid = flipOf(spPr);

  const visibleShape = (fill && fill.kind !== 'none') || line;
  const cust = kid(spPr, 'a:custGeom');
  if (visibleShape && cust && fill?.kind !== 'image') {
    // Freeform geometry → inline SVG element sized to the shape's box.
    const svg = custGeomSvg(cust, box, fill, line);
    if (svg) { const el = newElement('svg', { ...box, z: out.length + 1, content: svg, props: { ...fid } }); out.push(el); bind(ctx, sp, el); }
  } else if (visibleShape && !(isTextBox && !line && fill?.kind === 'none')) {
    if (fill?.kind === 'image') {
      const el = newElement('image', { ...box, z: out.length + 1, props: { src: fill.value, fit: 'cover' }, style: line ? { stroke: line.color, strokeWidth: r2(line.width) } : {} });
      out.push(el); bind(ctx, sp, el);
    } else {
      const shape = SHAPES[prst] || 'rect';
      const st = {
        fill: fill?.kind === 'color' || fill?.kind === 'gradient' ? fill.value : 'transparent',
        stroke: line?.color || 'transparent', strokeWidth: line ? r2(line.width) : 0,
      };
      if (prst.startsWith('round') || prst === 'wedgeRoundRectCallout') st.radius = r2(Math.min(box.w, box.h) * 0.1667);
      const props = { shape };
      if (POLY_SIDES[prst]) props.sides = POLY_SIDES[prst];
      if (prst.startsWith('star')) props.points = Number(prst.slice(4)) || 5;
      const el = newElement('shape', { ...box, rotate: r2((box.rotate + (ARROW_ROT[prst] || 0)) % 360), z: out.length + 1, style: st, props: { ...props, ...fid } });
      out.push(el); bind(ctx, sp, el);
    }
  }
  if (text) {
    const el = newElement('text', { ...box, z: out.length + 1, content: text.html, style: text.style });
    out.push(el); bind(ctx, sp, el);
    if (ph && phKind(ph.type) === 'title' && !ctx.slideTitle) ctx.slideTitle = text.plain.trim().slice(0, 200);
  }
}

// a:custGeom path list → SVG markup in stage px (moveTo/lnTo/cubic/quad/arcTo/close).
function custGeomSvg(cust, box, fill, line) {
  const paths = kids(kid(cust, 'a:pathLst'), 'a:path');
  if (!paths.length) return null;
  const fillCss = fill?.kind === 'color' ? fill.value : fill?.kind === 'gradient' ? (/(#[0-9a-f]{6}|rgba?\([^)]*\))/i.exec(fill.value)?.[1] || 'none') : 'none';
  const esc = (s) => String(s).replace(/"/g, '&quot;');
  const out = [];
  for (const p of paths) {
    const pw = Number(attr(p, 'w', 0)) || 1; const phh = Number(attr(p, 'h', 0)) || 1;
    const sx = box.w / pw; const sy = box.h / phh;
    const pt = (n) => [Number(attr(n, 'x', 0)) * sx, Number(attr(n, 'y', 0)) * sy];
    const f = (v) => Math.round(v * 100) / 100;
    let d = ''; let cur = [0, 0];
    for (const c of p.children) {
      const pts = kids(c, 'a:pt').map(pt);
      if (c.name === 'a:moveTo' && pts[0]) { d += `M${f(pts[0][0])} ${f(pts[0][1])}`; cur = pts[0]; } else if (c.name === 'a:lnTo' && pts[0]) { d += `L${f(pts[0][0])} ${f(pts[0][1])}`; cur = pts[0]; } else if (c.name === 'a:cubicBezTo' && pts.length === 3) { d += `C${pts.map((q2) => `${f(q2[0])} ${f(q2[1])}`).join(' ')}`; cur = pts[2]; } else if (c.name === 'a:quadBezTo' && pts.length === 2) { d += `Q${pts.map((q2) => `${f(q2[0])} ${f(q2[1])}`).join(' ')}`; cur = pts[1]; } else if (c.name === 'a:close') d += 'Z';
      else if (c.name === 'a:arcTo') {
        const wR = Number(attr(c, 'wR', 0)) * sx; const hR = Number(attr(c, 'hR', 0)) * sy;
        const st = (Number(attr(c, 'stAng', 0)) / 60000) * (Math.PI / 180); const sw = (Number(attr(c, 'swAng', 0)) / 60000) * (Math.PI / 180);
        const cx = cur[0] - wR * Math.cos(st); const cy = cur[1] - hR * Math.sin(st);
        const end = [cx + wR * Math.cos(st + sw), cy + hR * Math.sin(st + sw)];
        d += `A${f(wR)} ${f(hR)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${f(end[0])} ${f(end[1])}`;
        cur = end;
      }
    }
    if (!d) continue;
    const noFill = attr(p, 'fill') === 'none'; const noStroke = attr(p, 'stroke') === '0';
    out.push(`<path d="${d}" fill="${esc(noFill ? 'none' : fillCss)}" stroke="${esc(line && !noStroke ? line.color : 'none')}" stroke-width="${line ? f(line.width) : 0}"/>`);
  }
  if (!out.length) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(box.w)} ${r2(box.h)}" width="100%" height="100%" preserveAspectRatio="none" overflow="visible">${out.join('')}</svg>`;
}

const flipOf = (spPr) => {
  const x = kid(spPr, 'a:xfrm');
  const o = {};
  if (attr(x, 'flipH') === '1') o.flipH = true;
  if (attr(x, 'flipV') === '1') o.flipV = true;
  return o;
};

function connectorEl(n, ctx, tf, out) {
  const spPr = kid(n, 'p:spPr');
  const xf = xfrmOf(spPr);
  if (!xf) return;
  const line = lineOf(spPr, kid(n, 'p:style'), ctx) || { color: '#000000', width: 2 };
  const el = newElement('shape', { ...frame(tf, xf), z: out.length + 1, style: { fill: 'transparent', stroke: line.color, strokeWidth: r2(line.width) }, props: { shape: 'line', ...flipOf(spPr) } });
  out.push(el); bind(ctx, n, el);
}

function picEl(pic, ctx, tf, out, skipPlaceholders) {
  const ph = phOf(pic);
  if (ph && skipPlaceholders) return;
  const spPr = kid(pic, 'p:spPr');
  let xf = xfrmOf(spPr);
  if (!xf && ph) { const lp = findPlaceholder(ctx.layout, ph); xf = lp && xfrmOf(kid(lp, 'p:spPr')); }
  if (!xf) return;
  const box = frame(tf, xf);
  const nvPr = q(pic, 'p:nvPicPr', 'p:nvPr');
  const poster = mediaFromRel(ctx.env, ctx.rels, attr(q(pic, 'p:blipFill', 'a:blip'), 'r:embed'));
  // Video/audio: prefer the embedded p14:media part, then a:videoFile/a:audioFile.
  const p14 = findFirst(nvPr, 'p14:media');
  const vf = kid(nvPr, 'a:videoFile'); const af = kid(nvPr, 'a:audioFile');
  if (vf || af || p14) {
    const rid = attr(p14, 'r:embed') || attr(vf || af, 'r:link');
    const rel = ctx.rels.get(rid);
    let src = mediaFromRel(ctx.env, ctx.rels, rid);
    if (!src && rel?.external && /^https?:\/\//i.test(rel.target)) src = rel.target;
    if (src) {
      const isAudio = !!af || (rel?.target && mimeOf(rel.target).startsWith('audio/'));
      const el = newElement(isAudio ? 'audio' : 'video', { ...box, z: out.length + 1, props: { src, fit: 'contain', controls: true, autoplay: false, loop: false, muted: false, ...(poster ? { poster } : {}) } });
      out.push(el); bind(ctx, pic, el);
      return;
    }
  }
  if (!poster) return;
  const el = newElement('image', { ...box, z: out.length + 1, props: { src: poster, fit: 'fill', ...flipOf(spPr) } });
  out.push(el); bind(ctx, pic, el);
}

// Tables become a `table` element (content = JSON rows of cell text); charts/SmartArt are skipped.
function frameEl(n, ctx, tf, out) {
  const xf = xfrmOf(n);
  const tbl = findFirst(n, 'a:tbl');
  if (!xf) return;
  if (!tbl) { ctx.env.warnings.add('Charts, SmartArt and OLE objects are not imported.'); return; }
  const rows = kids(tbl, 'a:tr').map((tr) => kids(tr, 'a:tc').map((tc) => kids(kid(tc, 'a:txBody'), 'a:p').map(textOf).join('\n')));
  const firstRun = findFirst(tbl, 'a:rPr');
  const sz = Number(attr(firstRun, 'sz', 1800));
  const el = newElement('table', { ...frame(tf, xf), z: out.length + 1, content: JSON.stringify(rows), style: { fontSize: Math.round((sz / 100) * EMU_PER_PT * ctx.env.geo.scale), color: '#000000' } });
  out.push(el); bind(ctx, n, el);
}

// ---- Transitions & animations -----------------------------------------------
const TRANSITIONS = {
  fade: 'fade', dissolve: 'fade', cut: 'cut', push: 'slide-left', cover: 'slide-left', pull: 'slide-left', pan: 'slide-left', conveyor: 'slide-left', gallery: 'slide-left',
  wipe: 'wipe', split: 'wipe', strips: 'wipe', randomBar: 'wipe', blinds: 'wipe', checker: 'wipe', wheel: 'wipe', wedge: 'wipe', circle: 'wipe', diamond: 'wipe', plus: 'wipe', comb: 'wipe', reveal: 'wipe', shred: 'wipe',
  zoom: 'zoom', newsflash: 'zoom', warp: 'zoom', flythrough: 'zoom',
  flip: 'flip', cube: 'flip', switch: 'flip', doors: 'flip', window: 'flip', ferris: 'flip', box: 'flip', rotate: 'flip', prism: 'flip',
  morph: 'morph', vortex: 'blur', ripple: 'blur', glitter: 'blur', honeycomb: 'blur', flash: 'fade',
};
const SPEED = { slow: 1000, med: 750, fast: 500 };

function parseTransition(sld) {
  const cands = [];
  for (const c of sld.children) {
    if (c.name === 'p:transition') cands.push(c);
    if (c.name === 'mc:AlternateContent') for (const alt of c.children) { const t = kid(alt, 'p:transition'); if (t) cands.push(t); }
  }
  let best = null;
  for (const t of cands) {
    const fx = (t.children || []).find((x) => x.name && x.name !== '#text' && !x.name.endsWith('sndAc') && !x.name.endsWith('extLst'));
    const key = fx?.name?.split(':')[1];
    const type = key ? TRANSITIONS[key] : null;
    if (!type && best) continue;
    let finalType = type || 'fade';
    if (key === 'push' || key === 'cover' || key === 'pull') finalType = ['u', 'd'].includes(attr(fx, 'dir')) ? 'slide-up' : 'slide-left';
    const dur = Number(attr(t, 'p14:dur') || attr(t, 'dur')) || SPEED[attr(t, 'spd', 'fast')] || 500;
    const adv = attr(t, 'advTm') != null ? Number(attr(t, 'advTm')) : null;
    best = { transition: fx || type ? { type: finalType, duration: finalType === 'cut' ? 0 : dur } : null, advTm: adv };
    if (type) break;
  }
  return best;
}

// presetID → StageSync effect (best effort; unknowns fall back to fade/pulse).
function animEffect(cls, id, sub) {
  if (cls === 'emph') return { 8: 'spin', 32: 'shake', 6: 'pulse', 35: 'pulse', 26: 'bounce' }[id] || 'pulse';
  if (id === 2 || id === 3 || id === 37 || id === 47) {
    // Fly in: subtype is the side it comes from. Effect names describe the motion direction.
    return { 1: 'fly-down', 2: 'fly-left', 4: 'fly-up', 8: 'fly-right' }[sub] || 'fly-up';
  }
  return { 1: 'fade', 10: 'fade', 9: 'fade', 22: 'wipe', 16: 'wipe', 12: 'wipe', 18: 'wipe', 53: 'zoom', 23: 'zoom', 21: 'zoom', 31: 'spin', 26: 'bounce', 55: 'pop', 49: 'spin' }[id] || 'fade';
}

function parseAnimations(sld, ctx) {
  const timing = kid(sld, 'p:timing');
  if (!timing) return;
  const KIND = { entr: 'entrance', exit: 'exit', emph: 'emphasis', path: 'motion' };
  const TRIG = { clickEffect: 'click', withEffect: 'with', afterEffect: 'after' };
  for (const cTn of findAll(timing, 'p:cTn')) {
    const cls = attr(cTn, 'presetClass');
    if (!cls || !KIND[cls] || cls === 'path') continue;
    const spid = attr(findFirst(cTn, 'p:spTgt'), 'spid');
    const els = spid && ctx.spIds.get(spid);
    if (!els?.length) continue;
    const delay = Number(attr(findFirst(kid(cTn, 'p:stCondLst'), 'p:cond'), 'delay', 0)) || 0;
    const inner = findAll(cTn, 'p:cTn').map((c) => Number(attr(c, 'dur'))).find((d) => d > 0);
    const base = {
      kind: KIND[cls], effect: animEffect(cls, Number(attr(cTn, 'presetID', 10)), Number(attr(cTn, 'presetSubtype', 0))),
      trigger: TRIG[attr(cTn, 'nodeType')] || 'click', delay, duration: inner || 500, path: null,
    };
    els.forEach((el, i) => el.animations.push({ id: `${el.id}-a${el.animations.length}`, ...base, trigger: i === 0 ? base.trigger : 'with', delay: i === 0 ? base.delay : 0 }));
  }
}

// ---- Slide ---------------------------------------------------------------------
async function parseSlide(env, slidePath) {
  const part = await loadPart(env, slidePath);
  const sld = part.root;
  if (!sld || sld.name !== 'p:sld') return null;
  const { layout, master } = await masterChain(env, part);
  for (const p of [part, layout, master]) if (p) await collectMedia(env, p);

  const ctx = { env, rels: part.rels, layout, master, spIds: new Map(), slideTitle: '' };
  const tf = topTransform(env.geo);
  const elements = [];
  // Master and layout decorations (logos, bars) appear behind slide content unless hidden.
  const showMaster = attr(sld, 'showMasterSp') !== '0' && attr(layout?.root, 'showMasterSp') !== '0';
  if (master && showMaster) walkTree(q(master.root, 'p:cSld', 'p:spTree'), { ...ctx, rels: master.rels, spIds: new Map() }, tf, elements, { skipPlaceholders: true });
  if (layout && attr(sld, 'showMasterSp') !== '0') walkTree(q(layout.root, 'p:cSld', 'p:spTree'), { ...ctx, rels: layout.rels, spIds: new Map() }, tf, elements, { skipPlaceholders: true });
  walkTree(q(sld, 'p:cSld', 'p:spTree'), ctx, tf, elements);
  elements.forEach((e, i) => { e.z = i + 1; e.locked = false; });

  parseAnimations(sld, ctx);

  const background = backgroundOf(part, ctx) || backgroundOf(layout, { ...ctx, rels: layout?.rels }) || backgroundOf(master, { ...ctx, rels: master?.rels }) || { type: 'color', value: '#ffffff' };
  // Letterboxed (non-16:9) decks: keep the slide area visible against a neutral frame.
  const tr = parseTransition(sld);

  // Speaker notes: body placeholder of the notesSlide part.
  let notes = '';
  const notesRel = relOfType(part.rels, REL.notes);
  if (notesRel?.target) {
    const nx = await readZipXml(env.zip, notesRel.target);
    for (const sp of findAll(nx, 'p:sp')) {
      if (phOf(sp)?.type === 'body') notes += kids(kid(sp, 'p:txBody'), 'a:p').map(textOf).join('\n');
    }
  }
  return newSlide({
    title: ctx.slideTitle || '',
    hidden: attr(sld, 'show') === '0',
    notes: notes.trim(),
    layout: 'blank',
    background: { fit: 'cover', dim: 0, ...background },
    transition: tr?.transition || { type: 'cut', duration: 0 },
    duration: tr?.advTm != null && tr.advTm >= 0 ? tr.advTm : null,
    elements,
  });
}
