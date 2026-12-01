// Scripture bank: verses the crew typed or pasted (any version, e.g. the licensed NIV).
//
//   parseScripture(text, { version?, ref? }) → { version, reference, parsed, verses: [{ chapter, verse, text }] }
//   addToBank({ version, verses, bookId })   → { added, updated }
//   bankVerses(version, parsedRef)           → [{ book, chapter, verse, text }]   (verses in the requested range)
//   bankVersions()                           → [{ id, count }]
//
// Why a bank: copyrighted translations (NIV, ESV, NLT …) cannot be bundled or downloaded, but a church
// that holds a licence can type or paste the verses it uses. They are stored once on the server in
// <DATA_DIR>/bible/bank.json and then behave like any other version in the scripture picker
// (functions/bible.js merges them in). Format: { "version": 1, "verses": { "niv": { "JHN": { "3": { "16": "text" } } } } }
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../libs/config.js';
import { BOOKS, findBook, parseReference, formatReference, bookById } from './bible.js';

export const MAX_VERSE_CHARS = 1500;
export const MAX_BANK_VERSES = 60000;
const MAX_PASTE_CHARS = 6000;

// Version tags we recognise in pasted text (case-insensitive), plus a generic 2-6 letter tag in brackets.
const KNOWN_TAGS = ['NIV', 'ESV', 'NLT', 'NKJV', 'KJV', 'NASB', 'CSB', 'NRSV', 'AMP', 'MSG', 'WEB', 'ASV', 'BSB', 'BBE', 'YLT', 'DARBY', 'TLB', 'GNT', 'CEV', 'NET', 'HCSB', 'RSV', 'ICB', 'NCV', 'TPT'];

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

const bankFile = () => path.join(config.dataDir, 'bible', 'bank.json');
let cache = null; // { mtimeMs, data }

function load() {
  let st;
  try { st = fs.statSync(bankFile()); } catch { cache = null; return { version: 1, verses: {} }; }
  if (cache && cache.mtimeMs === st.mtimeMs) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(bankFile(), 'utf8'));
    if (!data || typeof data.verses !== 'object') throw new Error('bad');
    cache = { mtimeMs: st.mtimeMs, data };
    return data;
  } catch { return { version: 1, verses: {} }; }
}

function save(data) {
  fs.mkdirSync(path.dirname(bankFile()), { recursive: true });
  const tmp = `${bankFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, bankFile());
  cache = null;
  rev++;
}

let rev = 0;
export const bankRev = () => rev;
export const _resetBank = () => { cache = null; rev++; };

// Version ids are short lower-case slugs: "niv", "esv", "my-church".
export function cleanVersionId(v) {
  const id = String(v || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 16);
  if (!id) throw badRequest('Choose a Bible version (for example NIV)');
  return id;
}

const cleanVerse = (t) => String(t ?? '')
  .replace(/<[^>]*>/g, '')
  .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

// Pull a trailing / leading version tag and the reference out of a pasted block.
const REF_RE = /((?:[1-3]|i{1,3})?\s?[A-Za-z][A-Za-z .]{1,24}?)\s*(\d{1,3})\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(?:(\d{1,3})\s*[:.]\s*)?(\d{1,3}))?/;

function findVersionTag(text) {
  const bracket = text.match(/[([]\s*([A-Za-z]{2,6})\s*[)\]]/);
  if (bracket && (KNOWN_TAGS.includes(bracket[1].toUpperCase()))) return { tag: bracket[1].toLowerCase(), cut: bracket[0] };
  const re = new RegExp(`(?:^|[\\s,;\\-–—])(${KNOWN_TAGS.join('|')})(?=$|[\\s,;.)\\]\\-–—])`, 'i');
  const m = text.match(re);
  if (m) return { tag: m[1].toLowerCase(), cut: m[1] };
  return null;
}

// Split "16 For God so loved… 17 For God did not send…" into numbered verses.
function splitNumbered(body, first, last) {
  const out = [];
  let rest = ` ${body}`;
  const marks = [];
  for (let n = first; n <= last; n++) {
    const m = rest.match(new RegExp(`(?:^|\\s)(?:\\[|\\()?${n}(?:\\]|\\))?\\s+(?=\\S)`, 'g'));
    if (!m) return null;
  }
  // Walk forward finding each number in order.
  let pos = 0;
  for (let n = first; n <= last; n++) {
    const re = new RegExp(`(?:^|\\s)(?:\\[|\\()?${n}(?:\\]|\\))?\\s+(?=\\S)`, 'g');
    re.lastIndex = pos;
    const m = re.exec(rest);
    if (!m) return null;
    marks.push({ n, start: m.index, end: m.index + m[0].length });
    pos = m.index + m[0].length;
  }
  marks.forEach((m, i) => out.push({ verse: m.n, text: cleanVerse(rest.slice(m.end, i + 1 < marks.length ? marks[i + 1].start : undefined)) }));
  return out;
}

// Understand a pasted scripture. `ref` and `version` override what is found in the text.
// Throws 400 with a helpful message when the text can't be understood.
export function parseScripture(text, { version, ref } = {}) {
  let raw = String(text ?? '').replace(/\r/g, '').trim();
  if (!raw) throw badRequest('Paste or type the verse text');
  if (raw.length > MAX_PASTE_CHARS) throw badRequest('That is too long; add a chapter at a time');

  let ver = version ? cleanVersionId(version) : null;
  let refStr = ref ? String(ref).trim() : '';
  let body = raw;

  // A reference inside the pasted text (first line or last line, or inline).
  if (!refStr) {
    const m = body.match(REF_RE);
    if (m && findBook(m[1])) {
      refStr = m[0];
      body = (body.slice(0, m.index) + ' ' + body.slice(m.index + m[0].length));
    }
  } else {
    body = body.replace(refStr, ' ');
  }
  const tag = findVersionTag(body);
  if (tag) { if (!ver) ver = cleanVersionId(tag.tag); body = body.replace(tag.cut, ' '); }
  else if (refStr) { const t2 = findVersionTag(refStr); if (t2 && !ver) ver = cleanVersionId(t2.tag); }

  if (!refStr) throw badRequest('No reference found. Add one like John 3:16');
  const refOnly = refStr.replace(new RegExp(`\\b(${KNOWN_TAGS.join('|')})\\b`, 'i'), '').replace(/[()[\]]/g, '').trim();
  const p = parseReference(refOnly); // throws 400 on a bad reference
  if (p.startVerse == null) throw badRequest('Give the verse too, for example John 3:16');
  if (p.startChapter !== p.endChapter) throw badRequest('Add one chapter at a time');

  // Strip quotes, dashes and stray separators around the message.
  body = body.replace(/^[\s"'“”‘’\-–—,;:|~·•]+|[\s"'“”‘’\-–—,;:|~·•]+$/g, '').trim();
  body = cleanVerse(body);
  if (!body) throw badRequest('Paste or type the verse text');

  const first = p.startVerse; const last = p.endVerse ?? p.startVerse;
  let verses;
  if (first === last) {
    // A leading verse number ("16 For God …") is not part of the text.
    verses = [{ chapter: p.startChapter, verse: first, text: cleanVerse(body.replace(new RegExp(`^(?:\\[|\\()?${first}(?:\\]|\\))?\\s+`), '')) }];
  } else {
    const parts = splitNumbered(body, first, last);
    if (!parts) throw badRequest(`${formatReference(p)} has ${last - first + 1} verses. Number each one (16 text… 17 text…) or add them one at a time`);
    verses = parts.map((x) => ({ chapter: p.startChapter, ...x }));
  }
  for (const v of verses) {
    if (!v.text) throw badRequest(`Verse ${v.verse} is empty`);
    if (v.text.length > MAX_VERSE_CHARS) throw badRequest(`Verse ${v.verse} is too long`);
  }
  return { version: ver, reference: formatReference(p), parsed: p, verses };
}

export function addToBank({ version, bookId, verses }) {
  const id = cleanVersionId(version);
  const book = bookById(bookId);
  if (!book) throw badRequest('Unknown book');
  const data = load();
  const total = Object.values(data.verses).reduce((n, b) => n + Object.values(b).reduce((m, c) => m + Object.values(c).reduce((k, v) => k + Object.keys(v).length, 0), 0), 0);
  if (total + verses.length > MAX_BANK_VERSES) throw badRequest('The scripture bank is full');
  const vb = ((data.verses[id] ??= {})[book.id] ??= {});
  let added = 0; let updated = 0;
  for (const v of verses) {
    const c = String(Number(v.chapter));
    const n = String(Number(v.verse));
    if (!(Number(c) >= 1 && Number(c) <= book.chapters && Number(n) >= 1 && Number(n) <= 200)) throw badRequest('Chapter or verse out of range');
    const t = cleanVerse(v.text);
    if (!t || t.length > MAX_VERSE_CHARS) throw badRequest('Verse text is empty or too long');
    const ch = (vb[c] ??= {});
    if (ch[n] == null) added++; else if (ch[n] !== t) updated++;
    ch[n] = t;
  }
  save(data);
  return { added, updated };
}

export function bankVerses(version, p) {
  const b = load().verses[String(version || '').toLowerCase()]?.[p.book.id];
  if (!b) return [];
  const out = [];
  for (let c = p.startChapter; c <= p.endChapter; c++) {
    const ch = b[String(c)];
    if (!ch) continue;
    const nums = Object.keys(ch).map(Number).sort((a, z) => a - z);
    const from = c === p.startChapter && p.startVerse != null ? p.startVerse : 1;
    const to = c === p.endChapter && p.endVerse != null ? p.endVerse : Infinity;
    for (const n of nums) if (n >= from && n <= to) out.push({ book: p.book.name, chapter: c, verse: n, text: ch[String(n)] });
  }
  return out;
}

export function bankVersions() {
  const d = load().verses;
  return Object.keys(d).map((id) => ({ id, count: Object.values(d[id]).reduce((m, c) => m + Object.values(c).reduce((k, v) => k + Object.keys(v).length, 0), 0) }));
}

// Every bank verse of a version in canonical order, for keyword search.
export function bankAll(version) {
  const d = load().verses[String(version || '').toLowerCase()];
  if (!d) return [];
  const out = [];
  for (const book of BOOKS) {
    const b = d[book.id];
    if (!b) continue;
    for (const c of Object.keys(b).map(Number).sort((a, z) => a - z)) {
      for (const n of Object.keys(b[c]).map(Number).sort((a, z) => a - z)) out.push({ book: book.name, chapter: c, verse: n, text: b[c][n] });
    }
  }
  return out;
}
