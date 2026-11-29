// Media library: upload/list/delete files for a deck. Files are served from /media/:token/:file.
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../libs/config.js';
import { deckParam, requireAccess } from '../libs/auth.js';
import { mediaDir, updateDeck, getDeck } from '../functions/deckStore.js';
import { notifyDeckChanged } from '../functions/roomHub.js';
import { newId } from '../functions/tokens.js';

export const router = Router();

const ALLOWED = /^(image|video|audio)\/|^application\/pdf$|^font\//;

export function safeName(name) {
  const ext = path.extname(name || '').toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
  return `${newId()}${ext}`;
}

// Store a buffer in the deck's media folder and register it. Used by uploads and importers.
export function addMediaFile(token, { buffer, originalName, mime }) {
  const dir = mediaDir(token);
  fs.mkdirSync(dir, { recursive: true });
  const file = safeName(originalName);
  fs.writeFileSync(path.join(dir, file), buffer);
  const item = { id: file.split('.')[0], name: String(originalName || file).slice(0, 120), type: mime || 'application/octet-stream', url: `/media/${token}/${file}`, size: buffer.length };
  return item;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadMb * 1024 * 1024 } });

router.post('/api/decks/:token/media', deckParam, requireAccess('crew'), upload.array('files', 50), (req, res) => {
  const files = req.files || [];
  const bad = files.find((f) => !ALLOWED.test(f.mimetype));
  if (bad) return res.status(415).json({ error: `Unsupported file type: ${bad.mimetype}` });
  const items = files.map((f) => addMediaFile(req.token, { buffer: f.buffer, originalName: f.originalname, mime: f.mimetype }));
  const { deck, version } = updateDeck(req.token, (d) => { d.media.push(...items); });
  notifyDeckChanged(req.token, deck, version, { slideId: '__media__' });
  res.status(201).json({ items, version });
});

router.get('/api/decks/:token/media', deckParam, requireAccess('crew'), (req, res) => {
  res.json(getDeck(req.token).deck.media);
});

router.delete('/api/decks/:token/media/:id', deckParam, requireAccess('crew'), (req, res) => {
  const id = String(req.params.id).replace(/[^a-z0-9]/gi, '');
  let removed = null;
  const { deck, version } = updateDeck(req.token, (d) => {
    const i = d.media.findIndex((x) => x.id === id);
    if (i >= 0) removed = d.media.splice(i, 1)[0];
  });
  if (removed) fs.rmSync(path.join(mediaDir(req.token), path.basename(removed.url)), { force: true });
  notifyDeckChanged(req.token, deck, version, { slideId: '__media__' });
  res.json({ ok: !!removed });
});
