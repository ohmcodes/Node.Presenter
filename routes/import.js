// Import routes (see functions/importers/):
//   POST /api/import                          public: file → new deck (same response as POST /api/decks)
//   POST /api/decks/:token/import             crew: file → append to / replace the deck's slides
//   POST /api/decks/:token/import-images      crew: images (e.g. PDF pages rendered in the browser) → one slide each
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../libs/config.js';
import { deckParam, requireAccess, keyCookie } from '../libs/auth.js';
import { limitCreate } from '../libs/ratelimit.js';
import { m, timed } from '../libs/metrics.js';
import { createDeck, updateDeck, deleteDeck, mediaDir } from '../functions/deckStore.js';
import { notifyDeckChanged } from '../functions/roomHub.js';
import { newId } from '../functions/tokens.js';
import { importFile, importImages, remapRefs, ImportError, SUPPORTED } from '../functions/importers/index.js';
import { addMediaFile } from './media.js';
import { shareLinks } from './decks.js';

export const router = Router();

const maxBytes = config.maxUploadMb * 1024 * 1024;
const single = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 10 } });
// The public endpoint (no key) gets a smaller cap: MAX_PUBLIC_IMPORT_MB.
const publicSingle = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxPublicImportMb * 1024 * 1024, files: 1, fields: 10 } });
const many = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1000, fields: 20, fieldSize: 2 * 1024 * 1024 } });
const cookieOpts = { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 90, secure: config.publicUrl.startsWith('https') };

// ---- Global import concurrency --------------------------------------------------
// Imports are CPU and memory heavy (unzip, XML, LibreOffice). At most IMPORT_SLOTS run at once,
// across all import endpoints; up to IMPORT_MAX_WAITING more wait their turn, the rest get 503.
// The slot is taken before the upload is buffered, so waiting requests don't hold file data.
export const IMPORT_SLOTS = 2;
const IMPORT_MAX_WAITING = 20;
let running = 0;
const waiting = [];
function acquire() {
  if (running < IMPORT_SLOTS) { running++; return Promise.resolve(); }
  if (waiting.length >= IMPORT_MAX_WAITING) return null;
  return new Promise((resolve) => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else running--;
}
export async function importSlot(req, res, next) {
  const got = acquire();
  if (!got) { res.set('Retry-After', '30'); return res.status(503).json({ error: 'The server is busy importing other files. Try again in a minute.' }); }
  await got;
  if (res.closed || req.socket?.destroyed) { release(); return undefined; } // client gave up while waiting
  let freed = false;
  const free = () => { if (!freed) { freed = true; release(); } };
  res.on('finish', free);
  res.on('close', free);
  next();
}
export const importLoad = () => ({ running, waiting: waiting.length });

// Bounded metric label (never a raw user-supplied extension).
const formatLabel = (name) => { const e = path.extname(String(name || '')).slice(1).toLowerCase(); return SUPPORTED.includes(e) ? e : 'other'; };

// Busboy hands us latin1-decoded names; recover UTF-8 when that round-trips cleanly.
function fileName(f) {
  const n = String(f?.originalname || 'file');
  const u = Buffer.from(n, 'latin1').toString('utf8');
  return (u.includes('�') ? n : u).slice(0, 200);
}

// Fresh ids so appended slides never collide with existing ones.
function reId(slide) {
  const s = { ...slide, id: newId() };
  s.elements = (s.elements || []).map((e) => ({ ...e, id: newId(), animations: (e.animations || []).map((a) => ({ ...a, id: newId() })) }));
  return s;
}

// Store referenced media for `token` and swap ssref:// placeholders for /media urls.
function materialize(token, result) {
  const used = JSON.stringify([result.slides, result.tempSlides || [], result.settings || {}]);
  const refMap = new Map();
  const items = [];
  try {
    for (const md of result.media || []) {
      if (!used.includes(md.ref)) continue; // e.g. unused layout pictures
      const it = addMediaFile(token, { buffer: md.buffer, originalName: md.name, mime: md.mime });
      refMap.set(md.ref, it.url);
      items.push(it);
    }
  } catch (e) { dropFiles(token, items); throw e; }
  return {
    slides: remapRefs(result.slides, refMap).map(reId),
    tempSlides: remapRefs(result.tempSlides || [], refMap).map(reId),
    settings: result.settings ? remapRefs(result.settings, refMap) : null,
    items,
  };
}
function dropFiles(token, items) {
  for (const it of items) fs.rmSync(path.join(mediaDir(token), path.basename(it.url)), { force: true });
}

function requireFile(req) {
  if (!req.file?.buffer?.length) throw new ImportError('Attach a file in the "file" field.');
  return { buffer: req.file.buffer, name: fileName(req.file) };
}

// ---- New deck from a file ---------------------------------------------------
router.post('/api/import', limitCreate, importSlot, publicSingle.single('file'), async (req, res) => {
  const file = requireFile(req);
  const result = await timed(m.importDuration, { format: formatLabel(file.name) }, () => importFile(file));
  const title = String(req.body?.title || result.title || 'Imported presentation').trim().slice(0, 200);
  const { token, editKey, pin } = createDeck({ title });
  let mat;
  try {
    mat = materialize(token, result);
    updateDeck(token, (d) => {
      d.title = title;
      d.slides = mat.slides;
      d.tempSlides = mat.tempSlides;
      d.media = mat.items;
      if (mat.settings) d.settings = { ...d.settings, ...mat.settings };
    });
  } catch (e) {
    deleteDeck(token); // also removes the media folder
    throw e;
  }
  res.cookie(keyCookie(token), editKey, cookieOpts);
  res.status(201).json({ token, editKey, pin, urls: shareLinks(token, { editKey, pin }), slides: mat.slides.length, format: result.format, warnings: result.warnings || [] });
});

// Apply imported slides to an existing deck and broadcast the change.
function applyToDeck(token, mat, mode) {
  try {
    const { deck, version } = updateDeck(token, (d) => {
      if (mode === 'replace') {
        d.slides = mat.slides;
        if (mat.tempSlides.length) d.tempSlides = mat.tempSlides;
      } else {
        d.slides.push(...mat.slides);
      }
      d.media.push(...mat.items);
    });
    notifyDeckChanged(token, deck, version);
    return version;
  } catch (e) { dropFiles(token, mat.items); throw e; }
}

// ---- Import into an existing deck ----------------------------------------------
router.post('/api/decks/:token/import', deckParam, requireAccess('crew'), importSlot, single.single('file'), async (req, res) => {
  const file = requireFile(req);
  const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
  const result = await timed(m.importDuration, { format: formatLabel(file.name) }, () => importFile(file));
  const mat = materialize(req.token, result);
  const version = applyToDeck(req.token, mat, mode);
  res.json({ ok: true, mode, added: mat.slides.length, firstSlideId: mat.slides[0]?.id || null, version, format: result.format, warnings: result.warnings || [] });
});

// ---- Images → slides (PDF pages rendered client-side, or plain images) -----------
// Multipart: files / files[] (+ optional `notes` JSON array, `mode`).
// JSON: { images: [{ name, dataUrl, notes? }], mode }.
router.post('/api/decks/:token/import-images', deckParam, requireAccess('crew'), importSlot, many.any(), async (req, res) => {
  const mode = req.body?.mode === 'replace' ? 'replace' : 'append';
  let notes = req.body?.notes;
  if (typeof notes === 'string') { try { notes = JSON.parse(notes); } catch { notes = null; } }
  let files = (req.files || []).filter((f) => ['files', 'files[]', 'file'].includes(f.fieldname)).map((f) => ({ buffer: f.buffer, name: fileName(f) }));
  if (!files.length && Array.isArray(req.body?.images)) {
    files = req.body.images.slice(0, 1000).map((im, i) => {
      const mm = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(String(im?.dataUrl || ''));
      if (!mm) throw new ImportError(`images[${i}].dataUrl must be a base64 image data URL.`);
      return { buffer: Buffer.from(mm[1], 'base64'), name: String(im.name || `image-${i + 1}.png`).slice(0, 200), notes: im.notes };
    });
  }
  if (!files.length) throw new ImportError('Attach images in the "files" field.');
  if (Array.isArray(notes)) files.forEach((f, i) => { if (notes[i] != null && f.notes == null) f.notes = String(notes[i]); });
  const result = await timed(m.importDuration, { format: 'images' }, () => importImages(files, { background: /^#[0-9a-f]{3,8}$/i.test(req.body?.background || '') ? req.body.background : '#000000' }));
  const mat = materialize(req.token, result);
  const version = applyToDeck(req.token, mat, mode);
  res.json({ ok: true, mode, added: mat.slides.length, firstSlideId: mat.slides[0]?.id || null, version });
});
