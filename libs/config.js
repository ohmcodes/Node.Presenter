// Central configuration. Every env var StageSync reads is listed here (see .env.example).
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const port = Number(process.env.PORT || 3017);

export const config = {
  root: ROOT,
  port,
  host: process.env.HOST || '0.0.0.0',
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  // Project-named data folder (never a generic /data — avoids clashes with other containers).
  dataDir: path.resolve(ROOT, process.env.DATA_DIR || './stagesync-data'),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : false,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  metricsToken: process.env.METRICS_TOKEN || '',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 200),
  sofficePath: process.env.SOFFICE_PATH || '',
  logLevel: process.env.LOG_LEVEL || 'info',
  deckTtlDays: Number(process.env.DECK_TTL_DAYS || 0), // 0 = keep forever
};
