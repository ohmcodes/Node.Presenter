#!/usr/bin/env node
// Downloads public-domain Bible translations for offline scripture lookup and keyword search.
//   npm run bible:fetch -- kjv web        (node deploy/scripts/fetch-bible.js kjv web)
//   npm run bible:fetch -- --list         (show what can be downloaded)
//
// Output: <DATA_DIR>/bible/<id>.json (default stagesync-data/bible/), in StageSync's compact format
// (see functions/bible.js). The server picks the files up without a restart; the version then shows
// as "offline" in the scripture picker and keyword search becomes available.
//
// Sources (the translations themselves are public domain):
//   * getBible API v2 — https://api.getbible.net/v2/<abbr>.json (open source project, https://github.com/getbible)
//     kjv, web, asv, ylt, bbe ("basicenglish")
//   * scrollmapper/bible_databases (MIT) — https://github.com/scrollmapper/bible_databases
//     formats/json/Darby.json for darby
// Each source file is a few MB to ~15 MB. Nothing is downloaded unless you run this script.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../../libs/config.js';
import { BOOKS, VERSIONS, findBook } from '../../functions/bible.js';

export const SOURCES = {
  kjv: { url: 'https://api.getbible.net/v2/kjv.json', source: 'getBible API v2 (api.getbible.net), King James Version (1769)' },
  web: { url: 'https://api.getbible.net/v2/web.json', source: 'getBible API v2 (api.getbible.net), World English Bible' },
  asv: { url: 'https://api.getbible.net/v2/asv.json', source: 'getBible API v2 (api.getbible.net), American Standard Version (1901)' },
  ylt: { url: 'https://api.getbible.net/v2/ylt.json', source: "getBible API v2 (api.getbible.net), Young's Literal Translation" },
  bbe: { url: 'https://api.getbible.net/v2/basicenglish.json', source: 'getBible API v2 (api.getbible.net), Bible in Basic English' },
  darby: { url: 'https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/Darby.json', source: 'scrollmapper/bible_databases (MIT), Darby Bible' },
};

// Convert a getBible v2 or scrollmapper JSON file to our format. Both look like
// { books: [{ nr?, name, chapters: [{ chapter, verses: [{ verse, text }] }] }] }.
// Books are matched by name first, then by canonical position (getBible `nr`, or list index);
// books outside the 66-book canon (apocrypha) are skipped.
export function convert(src, { id, name, source }) {
  if (!Array.isArray(src?.books)) throw new Error('Unexpected source format: no "books" array');
  const out = new Map();
  src.books.forEach((b, i) => {
    const nr = Number(b.nr) || i + 1;
    const book = findBook(b.name) || ((b.nr || src.books.length === 66) && nr >= 1 && nr <= 66 ? BOOKS[nr - 1] : null);
    if (!book || out.has(book.id)) return;
    const chapters = [];
    for (const ch of b.chapters || []) {
      const c = Number(ch.chapter) || chapters.length + 1;
      const verses = [];
      for (const v of ch.verses || []) {
        const n = Number(v.verse);
        if (!(n >= 1)) continue;
        verses[n - 1] = String(v.text ?? '').replace(/\s+/g, ' ').trim();
      }
      chapters[c - 1] = Array.from(verses, (t) => t ?? '');
    }
    out.set(book.id, { id: book.id, name: book.name, chapters: Array.from(chapters, (c) => c ?? []) });
  });
  if (!out.size) throw new Error('No books recognised in the source file');
  const v = VERSIONS.find((x) => x.id === id);
  return {
    id, name: name || v?.name || id, language: v?.language || 'English', license: 'Public Domain', source,
    fetchedAt: new Date().toISOString(),
    books: BOOKS.filter((b) => out.has(b.id)).map((b) => out.get(b.id)),
  };
}

async function fetchOne(id) {
  const s = SOURCES[id];
  if (!s) throw new Error(`No download source for "${id}". Downloadable: ${Object.keys(SOURCES).join(', ')}`);
  process.stdout.write(`↓ ${id}: ${s.url} … `);
  const res = await fetch(s.url, { headers: { 'user-agent': 'StageSync bible fetch' }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = convert(await res.json(), { id, source: s.source });
  const dir = path.join(config.dataDir, 'bible');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.json`);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
  fs.renameSync(`${file}.tmp`, file);
  const verses = data.books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.filter(Boolean).length, 0), 0);
  console.log(`${data.books.length} books, ${verses} verses → ${path.relative(process.cwd(), file)}`);
}

async function main() {
  const args = process.argv.slice(2).map((a) => a.toLowerCase());
  if (!args.length || args.includes('--list') || args.includes('-h') || args.includes('--help')) {
    console.log('Usage: npm run bible:fetch -- <id> [<id> ...]\n\nDownloadable public-domain versions:');
    for (const [id, s] of Object.entries(SOURCES)) console.log(`  ${id.padEnd(6)} ${s.source}`);
    console.log(`\nFiles go to ${path.join(config.dataDir, 'bible')}`);
    return;
  }
  const ids = args.includes('all') ? Object.keys(SOURCES) : args;
  let failed = 0;
  for (const id of ids) {
    try { await fetchOne(id); } catch (e) { failed++; console.log(`failed: ${e.message}`); }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
