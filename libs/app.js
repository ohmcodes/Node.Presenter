// Express + Socket.IO assembly. Routes live in /routes, logic in /functions.
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { config, ROOT } from './config.js';
import { openDb } from './db.js';
import { m } from './metrics.js';
import { logger } from './logger.js';
import { attachSockets } from './socket.js';
import { startDeckCleanup } from '../functions/cleanup.js';
import { router as health } from '../routes/health.js';
import { router as decks } from '../routes/decks.js';
import { router as media } from '../routes/media.js';
import { router as templates } from '../routes/templates.js';
import { router as share } from '../routes/share.js';
import { router as importer } from '../routes/import.js';
import { router as exporter } from '../routes/export.js';
import { router as pages } from '../routes/pages.js';
import { router as admin } from '../routes/admin.js';

export async function createServer({ dbFile } = {}) {
  openDb(dbFile);
  const app = express();
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: false,          // slides embed user iframes/media from anywhere
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '25mb' }));

  if (config.corsOrigins.length) {
    app.use((req, res, next) => {
      const o = req.get('origin');
      if (o && config.corsOrigins.includes(o)) {
        res.set({ 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'content-type,x-edit-key,x-pin', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
        if (req.method === 'OPTIONS') return res.sendStatus(204);
      }
      next();
    });
  }

  app.use((req, res, next) => { res.on('finish', () => m.httpRequests.inc({ method: req.method, status: res.statusCode })); next(); });

  // Static: client app, assets (templates/fonts), media uploads, vendor libs from node_modules.
  app.use('/public', express.static(path.join(ROOT, 'public'), { maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
  app.use('/assets', express.static(path.join(ROOT, 'assets'), { maxAge: '7d' }));
  // Uploaded media is user content: sandbox it so an uploaded SVG/HTML can't run script on our origin.
  app.use('/media', express.static(path.join(config.dataDir, 'media'), {
    maxAge: '7d',
    fallthrough: false,
    setHeaders: (res) => { res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'; sandbox"); res.set('X-Content-Type-Options', 'nosniff'); },
  }));
  app.use('/vendor/pdfjs', express.static(path.join(ROOT, 'node_modules', 'pdfjs-dist', 'build'), { maxAge: '7d' }));
  app.get('/manifest.webmanifest', (req, res) => res.sendFile(path.join(ROOT, 'public', 'manifest.webmanifest')));
  app.get('/sw.js', (req, res) => { res.set('Service-Worker-Allowed', '/'); res.sendFile(path.join(ROOT, 'public', 'sw.js')); });
  app.get('/api/config', (req, res) => res.json({ publicUrl: config.publicUrl, version: process.env.npm_package_version || '0.1.0' }));

  app.use(health);
  app.use(admin);
  app.use(templates);
  app.use((await import('../routes/bible.js')).router); // scripture lookup (public, read-only)
  app.use(share);
  app.use(decks);
  app.use(media);
  app.use(importer);
  app.use(exporter);
  app.use(pages);

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    if (status >= 500) logger.error(err);
    res.status(status).json({ error: err.message || 'Server error' });
  });

  const httpServer = http.createServer(app);
  const io = attachSockets(httpServer, { app });
  const cleanup = startDeckCleanup();
  httpServer.on('close', () => clearInterval(cleanup));
  return { app, httpServer, io };
}
