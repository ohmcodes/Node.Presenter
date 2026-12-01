// Share kit for the editor's Share dialog: public links (live, view, presenter) with QR codes. The editor
// link (edit key) is never included. The presenter link carries the PIN only with ?pin=1.
import { Router } from 'express';
import QRCode from 'qrcode';
import { config } from '../libs/config.js';
import { deckParam, requireAccess } from '../libs/auth.js';
import { getMeta } from '../functions/deckStore.js';

export const router = Router();

// GET /api/decks/:token/share-kit?pin=1 → { token, title, pin, includePin, urls: { live, view, presenter }, qr: { live, view, presenter } }
router.get('/api/decks/:token/share-kit', deckParam, requireAccess('crew'), async (req, res) => {
  const meta = getMeta(req.token);
  const includePin = req.query.pin === '1' || req.query.pin === 'true';
  const base = `${config.publicUrl}/${req.token}`;
  const urls = {
    live: `${base}/live`,
    view: `${base}/view`,
    presenter: includePin ? `${base}/presenter?pin=${meta.pin}` : `${base}/presenter`,
  };
  const qr = {};
  for (const [k, u] of Object.entries(urls)) qr[k] = await QRCode.toDataURL(u, { margin: 1, width: 256 });
  res.set('Cache-Control', 'no-store');
  res.json({ token: req.token, title: meta.title, pin: meta.pin, includePin, urls, qr });
});
