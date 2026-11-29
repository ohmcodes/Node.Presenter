// Minimal leveled logger (no dependency). Swap for pino if you need JSON logs.
import { config } from './config.js';
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const min = LEVELS[config.logLevel] ?? 20;
const out = (lvl, args) => { if (LEVELS[lvl] >= min && process.env.NODE_ENV !== 'test') console[lvl === 'debug' ? 'log' : lvl](`[${new Date().toISOString()}] ${lvl.toUpperCase()}`, ...args); };
export const logger = { debug: (...a) => out('debug', a), info: (...a) => out('info', a), warn: (...a) => out('warn', a), error: (...a) => out('error', a) };
