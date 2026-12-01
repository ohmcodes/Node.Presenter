// SQLite persistence using Node's built-in node:sqlite (no native compile step on Windows/Docker).
// Decks are stored as one JSON document per row; this keeps the schema stable while the deck
// format evolves (see docs/ARCHITECTURE.md → "Deck schema").
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

let db;

export function openDb(file = path.join(config.dataDir, 'stagesync.sqlite')) {
  if (db) return db;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS decks (
      token TEXT PRIMARY KEY,
      edit_key_hash TEXT NOT NULL,
      pin TEXT NOT NULL,
      title TEXT NOT NULL,
      data TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS slide_views (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL,
      slide_id TEXT NOT NULL,
      temp INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_views_token ON slide_views(token);
    CREATE TABLE IF NOT EXISTS live_state (
      token TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      slides INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      owner_token TEXT NOT NULL,
      delete_key_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_utpl_public ON user_templates(is_public, created_at);
    CREATE INDEX IF NOT EXISTS idx_utpl_owner ON user_templates(owner_token);
  `);
  return db;
}

export function getDb() { return db || openDb(); }
export function closeDb() { if (db) { db.close(); db = undefined; } }
