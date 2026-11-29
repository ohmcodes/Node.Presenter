// Health check + Prometheus metrics.
import { Router } from 'express';
import { config } from '../libs/config.js';
import { registry, m } from '../libs/metrics.js';
import { countDecks } from '../functions/deckStore.js';
import { activeRoomCount } from '../functions/roomHub.js';

export const router = Router();
const started = Date.now();

router.get('/healthz', (req, res) => res.json({ ok: true, uptime: Math.round((Date.now() - started) / 1000), version: process.env.npm_package_version || '0.1.0' }));

router.get('/metrics', async (req, res) => {
  if (config.metricsToken) {
    const auth = req.get('authorization') || '';
    if (auth !== `Bearer ${config.metricsToken}` && req.query.token !== config.metricsToken) return res.status(401).send('unauthorized');
  }
  m.decksTotal.set(countDecks());
  m.activeRooms.set(activeRoomCount());
  res.type(registry.contentType).send(await registry.metrics());
});
