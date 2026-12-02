// Bible / scripture lookup for temp slides (docs/ARCHITECTURE.md, contract §7).
//
//   listVersions()                  → [{ id, name, language, offline, online }]
//   listBooks()                     → [{ id, name, chapters, abbr }]
//   parseReference('1 Cor 13:4-7')  → { book, startChapter, startVerse, endChapter, endVerse }
//   getPassage({ version, ref })    → { reference, version, verses: [{ book, chapter, verse, text }] }
//   searchBible({ version, q })     → { version, query, results: [...] }   (offline / bank versions, or YouVersion search)
//
// Public-domain translations are bundled/downloadable. Licensed ones (NIV) are "bank only": the crew types
// or pastes the verses it uses into the scripture bank (functions/scriptureBank.js), then they work like any version.
// Only public-domain translations are listed otherwise. A version is "offline" when
// <DATA_DIR>/bible/<id>.json exists (written by `npm run bible:fetch -- <ids>`); otherwise passages
// come from the public-domain bible-api.com service, cached in memory (LRU) with a timeout.
//
// Offline file format (our own, compact):
//   { "id": "kjv", "name": "...", "language": "English", "license": "Public Domain", "source": "...",
//     "books": [ { "id": "GEN", "name": "Genesis", "chapters": [ ["verse 1 text", "verse 2 text", ...], ... ] }, ... ] }
// chapters[c-1][v-1] is the text of chapter c, verse v. Books may be missing (e.g. NT-only files).
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../libs/config.js';
import { bankVerses, bankVersions, bankAll, bankRev } from './scriptureBank.js';

export const BIBLE_API = 'https://bible-api.com';
export const YOUVERSION_API = 'https://api.youversion.com/v1';
const ONLINE_TIMEOUT_MS = 8000;
const MAX_VERSES = 200;
const MAX_CHAPTER_SPAN = 6;

// Public-domain versions. `online` = bible-api.com translation id (null = offline file only).
// `yv` = YouVersion Platform bible id (used first when YOUVERSION_APP_KEY is set, see onlinePassage).
export const VERSIONS = [
  { id: 'kjv', name: 'King James Version', language: 'English', online: 'kjv' },
  { id: 'web', name: 'World English Bible', language: 'English', online: 'web', yv: 206 },
  { id: 'asv', name: 'American Standard Version (1901)', language: 'English', online: 'asv', yv: 12 },
  { id: 'bbe', name: 'Bible in Basic English', language: 'English', online: 'bbe' },
  { id: 'ylt', name: "Young's Literal Translation", language: 'English', online: null },
  { id: 'darby', name: 'Darby Bible', language: 'English', online: 'darby' },
  { id: 'webbe', name: 'World English Bible, British Edition', language: 'English', online: 'webbe', yv: 1207 },
  { id: 'bsb', name: 'Berean Standard Bible', language: 'English', online: 'bsb', yv: 3034 },
  { id: 'lsv', name: 'Literal Standard Version', language: 'English', online: null, yv: 2660 },
  { id: 'fbv', name: 'Free Bible Version', language: 'English', online: null, yv: 1932 },
  { id: 'cpdv', name: 'Catholic Public Domain Version', language: 'English', online: null, yv: 42 },
  { id: 'gnv', name: 'Geneva Bible (1599)', language: 'English', online: null, yv: 2163 },
  { id: 'wmb', name: 'World Messianic Bible', language: 'English', online: null, yv: 1209 },
  { id: 'tcent', name: 'Text-Critical English New Testament', language: 'English', online: null, yv: 3427 },
  { id: 'niv', name: 'New International Version (NIV)', language: 'English', online: null, licensed: true, yv: 111 },
];

const yvKey = () => String(process.env.YOUVERSION_APP_KEY || '').trim();
const canOnline = (v) => !!(v.online || (v.yv && yvKey()));

// ---------- YouVersion catalog: every Bible the app key is licensed for ----------
// Loaded lazily from GET /v1/bibles (cached 6 h). YOUVERSION_LANGUAGES = comma list of language tags (default "en").
// Entries become versions with id = lower-cased abbreviation (NIV, NASB1995, AMP, ...); the static VERSIONS above
// keep their ids and just gain the catalog's copyright text.
const CATALOG_TTL_MS = 6 * 3600 * 1000;
const catalog = { at: 0, list: [], pending: null, retryAt: 0 };
const yvLanguages = () => String(process.env.YOUVERSION_LANGUAGES || 'en').split(',').map((x) => x.trim()).filter(Boolean);
const languageName = (tag) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) || tag; } catch { return tag; } };

async function loadCatalog() {
  const list = [];
  let token = null;
  const langs = yvLanguages().map((l) => `language_ranges[]=${encodeURIComponent(l)}`).join('&');
  for (let page = 0; page < 40; page++) {
    const url = `${YOUVERSION_API}/bibles?${langs}&page_size=99${token ? `&page_token=${encodeURIComponent(token)}` : ''}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS), headers: { accept: 'application/json', 'X-YVP-App-Key': yvKey() } });
    if (!res.ok) throw new Error(`catalog ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body?.data)) break;
    for (const b of body.data) {
      list.push({
        yv: Number(b.id),
        abbr: String(b.localized_abbreviation || b.abbreviation || b.id),
        name: String(b.localized_title || b.title || b.abbreviation || b.id),
        language: languageName(String(b.language_tag || 'en').split('-')[0]),
        copyright: cleanText(b.copyright || b.promotional_content || ''),
      });
    }
    token = body.next_page_token;
    if (!token) break;
  }
  return list;
}

// Call before using version lists. Never throws: a failing catalog just leaves the static list.
export async function ensureCatalog() {
  if (!yvKey()) return;
  if (catalog.list.length && Date.now() - catalog.at < CATALOG_TTL_MS) return;
  if (Date.now() < catalog.retryAt) return;
  if (!catalog.pending) {
    catalog.pending = loadCatalog()
      .then((list) => { catalog.list = list; catalog.at = Date.now(); })
      .catch(() => { catalog.retryAt = Date.now() + 60 * 1000; })
      .finally(() => { catalog.pending = null; });
  }
  await catalog.pending;
}

// The list endpoint omits copyright text; GET /bibles/{id} has it. Fetched once per version, kept for the process.
const copyrights = new Map();
async function yvCopyright(v) {
  if (!v.yv || !yvKey()) return '';
  if (copyrights.has(v.yv)) return copyrights.get(v.yv);
  let text = v.copyright || '';
  try {
    const res = await fetchImpl(`${YOUVERSION_API}/bibles/${v.yv}`, { signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS), headers: { accept: 'application/json', 'X-YVP-App-Key': yvKey() } });
    if (res.ok) { const b = await res.json(); text = cleanText(b.copyright || b.promotional_content || text); }
  } catch { return text; } // don't remember failures
  copyrights.set(v.yv, text);
  return text;
}

// Static versions + catalog extras, with the catalog's copyright attached.
function allVersions() {
  if (!yvKey()) return VERSIONS;
  const byYv = new Map(catalog.list.map((c) => [c.yv, c]));
  const used = new Set(VERSIONS.map((v) => v.id));
  const staticYv = new Set(VERSIONS.filter((v) => v.yv).map((v) => v.yv));
  const out = VERSIONS.map((v) => (v.yv && byYv.has(v.yv) ? { ...v, copyright: byYv.get(v.yv).copyright } : v));
  for (const c of catalog.list) {
    if (staticYv.has(c.yv)) continue;
    let id = c.abbr.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!id || used.has(id)) id = `${id || 'v'}-${c.yv}`;
    used.add(id);
    out.push({ id, name: c.name, language: c.language, online: null, yv: c.yv, copyright: c.copyright, licensed: true });
  }
  return out;
}

// Protestant canon, 66 books: [USFM id, name, chapters, ...extra abbreviations].
const BOOK_TABLE = [
  ['GEN', 'Genesis', 50, 'gn', 'ge'], ['EXO', 'Exodus', 40, 'ex', 'exod'], ['LEV', 'Leviticus', 27, 'lv', 'le'],
  ['NUM', 'Numbers', 36, 'nm', 'nu'], ['DEU', 'Deuteronomy', 34, 'dt', 'deut'], ['JOS', 'Joshua', 24, 'jsh', 'josh'],
  ['JDG', 'Judges', 21, 'jdg', 'judg', 'jg'], ['RUT', 'Ruth', 4, 'rth', 'ru'], ['1SA', '1 Samuel', 31, '1sam', '1sm', '1s'],
  ['2SA', '2 Samuel', 24, '2sam', '2sm', '2s'], ['1KI', '1 Kings', 22, '1kgs', '1ki', '1k'], ['2KI', '2 Kings', 25, '2kgs', '2ki', '2k'],
  ['1CH', '1 Chronicles', 29, '1chr', '1ch'], ['2CH', '2 Chronicles', 36, '2chr', '2ch'], ['EZR', 'Ezra', 10, 'ezr'],
  ['NEH', 'Nehemiah', 13, 'ne', 'neh'], ['EST', 'Esther', 10, 'est', 'esth'], ['JOB', 'Job', 42, 'jb'],
  ['PSA', 'Psalms', 150, 'ps', 'psa', 'psalm', 'pss', 'psm'], ['PRO', 'Proverbs', 31, 'pr', 'prov', 'prv'],
  ['ECC', 'Ecclesiastes', 12, 'ec', 'eccl', 'eccles', 'qoh'], ['SNG', 'Song of Solomon', 8, 'song', 'sos', 'sng', 'songofsongs', 'canticles', 'ss'],
  ['ISA', 'Isaiah', 66, 'is', 'isa'], ['JER', 'Jeremiah', 52, 'jer', 'je', 'jr'], ['LAM', 'Lamentations', 5, 'la', 'lam'],
  ['EZK', 'Ezekiel', 48, 'eze', 'ezek', 'ezk'], ['DAN', 'Daniel', 12, 'dn', 'da'], ['HOS', 'Hosea', 14, 'ho', 'hos'],
  ['JOL', 'Joel', 3, 'jl', 'joe'], ['AMO', 'Amos', 9, 'am'], ['OBA', 'Obadiah', 1, 'ob', 'obad'], ['JON', 'Jonah', 4, 'jnh', 'jon'],
  ['MIC', 'Micah', 7, 'mi', 'mic'], ['NAM', 'Nahum', 3, 'na', 'nah'], ['HAB', 'Habakkuk', 3, 'hab', 'hb'],
  ['ZEP', 'Zephaniah', 3, 'zep', 'zeph', 'zp'], ['HAG', 'Haggai', 2, 'hg', 'hag'], ['ZEC', 'Zechariah', 14, 'zec', 'zech', 'zc'],
  ['MAL', 'Malachi', 4, 'ml', 'mal'],
  ['MAT', 'Matthew', 28, 'mt', 'matt', 'mat'], ['MRK', 'Mark', 16, 'mk', 'mrk', 'mr'], ['LUK', 'Luke', 24, 'lk', 'luk'],
  ['JHN', 'John', 21, 'jn', 'jhn', 'joh'], ['ACT', 'Acts', 28, 'ac', 'act'], ['ROM', 'Romans', 16, 'ro', 'rom', 'rm'],
  ['1CO', '1 Corinthians', 16, '1cor', '1co'], ['2CO', '2 Corinthians', 13, '2cor', '2co'], ['GAL', 'Galatians', 6, 'ga', 'gal'],
  ['EPH', 'Ephesians', 6, 'eph', 'ephes'], ['PHP', 'Philippians', 4, 'phil', 'php', 'pp'], ['COL', 'Colossians', 4, 'col'],
  ['1TH', '1 Thessalonians', 5, '1thess', '1th', '1thes'], ['2TH', '2 Thessalonians', 3, '2thess', '2th', '2thes'],
  ['1TI', '1 Timothy', 6, '1tim', '1ti', '1tm'], ['2TI', '2 Timothy', 4, '2tim', '2ti', '2tm'], ['TIT', 'Titus', 3, 'ti', 'tit'],
  ['PHM', 'Philemon', 1, 'phm', 'philem', 'phlm'], ['HEB', 'Hebrews', 13, 'heb'], ['JAS', 'James', 5, 'jas', 'jm'],
  ['1PE', '1 Peter', 5, '1pet', '1pe', '1pt'], ['2PE', '2 Peter', 3, '2pet', '2pe', '2pt'], ['1JN', '1 John', 5, '1jn', '1jo', '1jhn'],
  ['2JN', '2 John', 1, '2jn', '2jo', '2jhn'], ['3JN', '3 John', 1, '3jn', '3jo', '3jhn'], ['JUD', 'Jude', 1, 'jud', 'jude'],
  ['REV', 'Revelation', 22, 're', 'rev', 'rv', 'revelations', 'apocalypse'],
];

export const BOOKS = BOOK_TABLE.map(([id, name, chapters, ...abbr], i) => ({ id, name, chapters, abbr, order: i + 1 }));
const BY_ID = new Map(BOOKS.map((b) => [b.id, b]));

// Normalise a book name: lower case, no dots/spaces, roman numerals and "first/second/third" → digits.
function normBook(s) {
  let t = String(s || '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(iii|3rd|third)\s+/, '3 ').replace(/^(ii|2nd|second)\s+/, '2 ').replace(/^(i|1st|first)\s+/, '1 ');
  return t.replace(/\s+/g, '').replace(/^thebookof/, '').replace(/^saint|^st(?=[a-z])/, '');
}
const ALIASES = new Map();
for (const b of BOOKS) {
  ALIASES.set(normBook(b.name), b);
  ALIASES.set(b.id.toLowerCase(), b);
  for (const a of b.abbr) ALIASES.set(a, b);
}

// Find a book by name, id or abbreviation (unique prefixes work too: "gen", "1 cor", "rev").
export function findBook(name) {
  const n = normBook(name);
  if (!n) return null;
  if (ALIASES.has(n)) return ALIASES.get(n);
  const hits = BOOKS.filter((b) => normBook(b.name).startsWith(n));
  if (hits.length === 1 && n.length >= 2) return hits[0];
  return null;
}

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });
const notFound = (msg) => Object.assign(new Error(msg), { status: 404 });

// "John 3:16", "jn 3:16-18", "1 Cor 13:4-7", "Psalm 23", "Gen 1:1-2:3", "Psalm 23-24", "Jude 3".
// Returns { book, startChapter, startVerse, endChapter, endVerse } (verse null = whole chapter edge).
export function parseReference(input) {
  const s = String(input || '').trim().replace(/[–—]/g, '-').replace(/\s*([:.\-,])\s*/g, '$1').replace(/\s+/g, ' ');
  if (!s) throw badRequest('Type a reference, e.g. John 3:16');
  if (s.length > 80) throw badRequest('Reference is too long');
  const m = s.match(/^((?:[1-3]|i{1,3})?\s?[a-z][a-z .]*?)\s?(\d{1,3})(?:[:.](\d{1,3}))?(?:-(\d{1,3})(?:[:.](\d{1,3}))?)?$/i);
  if (!m) throw badRequest(`Could not read "${input}". Try a form like John 3:16-18`);
  const book = findBook(m[1]);
  if (!book) throw badRequest(`Unknown book "${m[1].trim()}"`);
  let [sc, sv, ec, ev] = [m[2], m[3], m[4], m[5]].map((x) => (x == null ? null : Number(x)));
  if (book.chapters === 1 && sv == null) {
    // Single-chapter books: "Jude 3" and "Jude 3-5" are verses.
    if (sc !== 1 || ec != null) { sv = sc; ev = ec ?? sc; sc = 1; ec = 1; }
  }
  if (sv == null) {
    // "Psalm 23", "Psalm 23-24", "Psalm 23-24:2" (chapter ranges)
    if (ec == null) ec = sc;
    else if (ev == null) { /* whole chapters sc..ec */ }
  } else if (ec == null) { ec = sc; ev = sv; } else if (ev == null) { ev = ec; ec = sc; } // "3:16-18"
  if (sc < 1 || sc > book.chapters) throw badRequest(`${book.name} has ${book.chapters} chapter${book.chapters > 1 ? 's' : ''}`);
  if (ec < sc || ec > book.chapters) throw badRequest(`${book.name} has ${book.chapters} chapter${book.chapters > 1 ? 's' : ''}`);
  if (sv != null && sv < 1) throw badRequest('Verse numbers start at 1');
  if (ec === sc && sv != null && ev != null && ev < sv) throw badRequest('The end verse comes before the start verse');
  if (ec - sc + 1 > MAX_CHAPTER_SPAN) throw badRequest(`Pick at most ${MAX_CHAPTER_SPAN} chapters at a time`);
  return { book, startChapter: sc, startVerse: sv, endChapter: ec, endVerse: ev };
}

// Canonical text form of a parsed reference: "John 3:16-18", "Genesis 1:1-2:3", "Psalm 23".
export function formatReference(p) {
  const name = p.book.id === 'PSA' && p.startChapter === p.endChapter ? 'Psalm' : p.book.name;
  const single = p.book.chapters === 1;
  const { startChapter: sc, startVerse: sv, endChapter: ec, endVerse: ev } = p;
  if (sv == null && ev == null) return sc === ec ? `${name} ${sc}` : `${name} ${sc}-${ec}`;
  const start = sv == null ? `${sc}` : single ? `${sv}` : `${sc}:${sv}`;
  if (ec === sc) return ev == null || ev === sv ? `${name} ${start}` : `${name} ${start}-${ev}`;
  return `${name} ${start}-${ev == null ? ec : `${ec}:${ev}`}`;
}

// ---------- offline files ----------
export const bibleDir = () => path.join(config.dataDir, 'bible');
const fileFor = (id) => path.join(bibleDir(), `${id}.json`);
const loaded = new Map(); // id -> { mtimeMs, data, books: Map }

function offlineData(id) {
  const f = fileFor(id);
  let st;
  try { st = fs.statSync(f); } catch { loaded.delete(id); return null; }
  const hit = loaded.get(id);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit;
  try {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    const books = new Map((data.books || []).map((b) => [String(b.id).toUpperCase(), b]));
    const entry = { mtimeMs: st.mtimeMs, data, books };
    loaded.set(id, entry);
    return entry;
  } catch {
    return null; // a corrupt file behaves as "not offline"
  }
}

const versionInfo = (id) => allVersions().find((v) => v.id === String(id || '').toLowerCase());

export function listVersions() {
  const counts = new Map(bankVersions().map((b) => [b.id, b.count]));
  const all = allVersions();
  const list = all.map((v) => ({ id: v.id, name: v.name, language: v.language, offline: !!offlineData(v.id), online: canOnline(v), searchable: !!(v.yv && yvKey()), bank: counts.get(v.id) || 0, licensed: !!v.licensed, copyright: v.copyright || '' }));
  for (const [id, count] of counts) { // versions that only exist in the bank (ESV, NLT, …)
    if (!all.some((v) => v.id === id)) list.push({ id, name: `${id.toUpperCase()} (your scripture bank)`, language: 'English', offline: false, online: false, bank: count, licensed: true });
  }
  return list;
}

export function listBooks() {
  return BOOKS.map(({ id, name, chapters, abbr }) => ({ id, name, chapters, abbr }));
}

function resolveVersion(version) {
  const id = String(version || 'kjv').toLowerCase();
  const v = versionInfo(id) || (bankVersions().some((b) => b.id === id) ? { id, name: `${id.toUpperCase()} (your scripture bank)`, language: 'English', online: null, licensed: true } : null);
  if (!v) throw badRequest(`Unknown version "${version}". Available: ${listVersions().map((x) => x.id).join(', ')}`);
  return v;
}

const cleanText = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

function offlinePassage(entry, p) {
  const b = entry.books.get(p.book.id);
  if (!b) throw notFound(`${p.book.name} is not in this version`);
  const verses = [];
  for (let c = p.startChapter; c <= p.endChapter; c++) {
    const ch = b.chapters?.[c - 1];
    if (!Array.isArray(ch)) throw notFound(`${p.book.name} ${c} is not in this version`);
    const from = c === p.startChapter && p.startVerse != null ? p.startVerse : 1;
    const to = c === p.endChapter && p.endVerse != null ? Math.min(p.endVerse, ch.length) : ch.length;
    for (let v = from; v <= to; v++) {
      const text = cleanText(ch[v - 1]);
      if (text) verses.push({ book: p.book.name, chapter: c, verse: v, text });
    }
  }
  return verses;
}

// ---------- online fallback (bible-api.com) ----------
let fetchImpl = (...a) => globalThis.fetch(...a);
export function _setFetch(fn) { fetchImpl = fn || ((...a) => globalThis.fetch(...a)); }

// Small LRU: Map keeps insertion order; re-insert on hit.
const CACHE_MAX = 300;
const cache = new Map();
function cacheGet(k) { if (!cache.has(k)) return undefined; const v = cache.get(k); cache.delete(k); cache.set(k, v); return v; }
function cacheSet(k, v) { cache.set(k, v); while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); }
export function _clearCache() { cache.clear(); loaded.clear(); catalog.list = []; catalog.at = 0; catalog.retryAt = 0; copyrights.clear(); }
export const _cacheSize = () => cache.size;

// bible-api.com understands "John 3:16-18", "Genesis 1:31-2:2", "Psalms 117" (full book names).
const onlineQuery = (p) => formatReference({ ...p, book: { ...p.book, id: p.book.id === 'PSA' ? 'PSALMS' : p.book.id } });

async function onlinePassage(v, p) {
  const url = `${BIBLE_API}/${encodeURIComponent(onlineQuery(p))}?translation=${encodeURIComponent(v.online)}`;
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS), headers: { accept: 'application/json' } });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw Object.assign(new Error(timeout ? 'The online scripture service timed out. Try again, or download this version for offline use (npm run bible:fetch).' : 'The online scripture service is unreachable. Download a version for offline use (npm run bible:fetch).'), { status: 502 });
  }
  if (res.status === 404) throw notFound(`${formatReference(p)} was not found in ${v.name}`);
  if (res.status === 429) throw Object.assign(new Error('The online scripture service is busy. Wait a few seconds and try again.'), { status: 503 });
  if (!res.ok) throw Object.assign(new Error(`The online scripture service answered ${res.status}`), { status: 502 });
  let body;
  try { body = await res.json(); } catch { throw Object.assign(new Error('The online scripture service sent an unreadable answer'), { status: 502 }); }
  if (!Array.isArray(body?.verses) || !body.verses.length) throw notFound(`${formatReference(p)} was not found in ${v.name}`);
  return body.verses.map((x) => ({ book: p.book.name, chapter: Number(x.chapter), verse: Number(x.verse), text: cleanText(x.text) })).filter((x) => x.text);
}

// ---------- online: YouVersion Platform (https://developers.youversion.com) ----------
const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (t) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return HTML_ENTITIES[e.toLowerCase()] ?? m;
});

// YouVersion passage HTML marks each verse with <span class="yv-v" v="N"></span>. Returns [{ verse, text }].
export function parseYouVersionHtml(html) {
  let h = String(html || '')
    .replace(/<div class="(?:s\d?|ms\d?|mr|r|sr|sp|rem)">[\s\S]*?<\/div>/g, ' ') // section headings
    .replace(/<span class="yv-vlbl">[^<]*<\/span>/g, '')
    .replace(/<span class="yv-n[^"]*">[\s\S]*?<\/span>/g, ''); // footnotes
  const parts = h.split(/<span class="yv-v" v="(\d+)"><\/span>/);
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    const text = cleanText(decode(parts[i + 1].replace(/<\/(?:div|p)>/g, ' ').replace(/<[^>]+>/g, '')));
    const verse = Number(parts[i]);
    const last = out[out.length - 1];
    if (last && last.verse === verse) last.text = cleanText(`${last.text} ${text}`); else out.push({ verse, text });
  }
  return out.filter((x) => x.text);
}

async function yvGet(bibleId, usfm) {
  let res;
  try {
    res = await fetchImpl(`${YOUVERSION_API}/bibles/${bibleId}/passages/${usfm}?format=html`, {
      signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS),
      headers: { accept: 'application/json', 'X-YVP-App-Key': yvKey() },
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw Object.assign(new Error(timeout ? 'YouVersion timed out' : 'YouVersion is unreachable'), { status: 502 });
  }
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('YouVersion refused the app key for this version'), { status: 502 });
  if (res.status === 429) throw Object.assign(new Error('YouVersion is busy. Wait a few seconds and try again.'), { status: 503 });
  if (!res.ok) throw Object.assign(new Error(`YouVersion answered ${res.status}`), { status: 502 });
  try { return (await res.json())?.content ?? null; } catch { throw Object.assign(new Error('YouVersion sent an unreadable answer'), { status: 502 }); }
}

// YouVersion can't span chapters in one request, so fetch chapter by chapter and trim to the asked verses.
async function youversionPassage(v, p) {
  const verses = [];
  for (let c = p.startChapter; c <= p.endChapter; c++) {
    const from = c === p.startChapter && p.startVerse != null ? p.startVerse : 1;
    const to = c === p.endChapter && p.endVerse != null ? p.endVerse : Infinity;
    const ranged = p.startChapter === p.endChapter && p.startVerse != null;
    const usfm = ranged ? `${p.book.id}.${c}.${from}${Number.isFinite(to) && to !== from ? `-${to}` : ''}` : `${p.book.id}.${c}`;
    const html = await yvGet(v.yv, usfm);
    if (html == null) throw notFound(`${formatReference(p)} was not found in ${v.name}`);
    for (const x of parseYouVersionHtml(html)) if (x.verse >= from && x.verse <= to) verses.push({ book: p.book.name, chapter: c, verse: x.verse, text: x.text });
  }
  return verses;
}

// Look up a passage. Offline file first, online fallback second. Results are cached per (version, ref).
export async function getPassage({ version, ref } = {}) {
  await ensureCatalog();
  const v = { ...resolveVersion(version) };
  if (v.yv && !v.copyright) v.copyright = await yvCopyright(v);
  const p = parseReference(ref);
  const reference = formatReference(p);
  const entry = offlineData(v.id);
  const key = `${v.id}|${reference}|${entry ? entry.mtimeMs : 'online'}|b${bankRev()}`;
  const hit = cacheGet(key);
  if (hit) return structuredClone(hit);
  let verses;
  const banked = bankVerses(v.id, p);
  const wanted = p.startVerse != null && p.startChapter === p.endChapter ? (p.endVerse ?? p.startVerse) - p.startVerse + 1 : 0;
  if (banked.length && (wanted ? banked.length === wanted : !entry && !v.online)) verses = banked; // user-supplied text wins when it covers the request
  else if (entry) verses = offlinePassage(entry, p);
  else if (v.yv && yvKey()) {
    try { verses = await youversionPassage(v, p); } catch (e) {
      if (!v.online || e.status === 404) throw e; // fall back to bible-api.com for transient YouVersion trouble
      verses = await onlinePassage(v, p);
    }
  } else if (v.online) verses = await onlinePassage(v, p);
  else if (v.licensed) throw notFound(`${formatReference(p)} is not in your ${v.id.toUpperCase()} scripture bank yet. Add it with “Add verse” (type it or paste it); ${v.name.replace(/ \(NIV\)/, '')} text is licensed so it can't be downloaded.`);
  else throw Object.assign(new Error(`${v.name} is available offline only. Download it with: npm run bible:fetch -- ${v.id}`), { status: 404 });
  if (!verses.length) throw notFound(`${reference} was not found in ${v.name}`);
  if (verses.length > MAX_VERSES) throw badRequest(`That passage has ${verses.length} verses; pick at most ${MAX_VERSES}`);
  const out = { reference, version: { id: v.id, name: v.name, offline: !!entry, ...(v.copyright ? { copyright: v.copyright } : {}) }, verses };
  cacheSet(key, out);
  return structuredClone(out);
}

// Keyword search (all words must appear, case-insensitive). Offline versions only.
export async function searchBible({ version, q, limit = 50 } = {}) {
  await ensureCatalog();
  const v = { ...resolveVersion(version) };
  const entry = offlineData(v.id);
  if (!entry && v.yv && yvKey()) { if (!v.copyright) v.copyright = await yvCopyright(v); return searchYouVersion(v, q, limit); }
  if (!entry && bankVersions().some((b) => b.id === v.id)) return searchBank(v, q, limit);
  if (!entry) throw badRequest(`Search needs an offline copy of ${v.name}. Download it with: npm run bible:fetch -- ${v.id}`);
  const words = String(q || '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}']/gu, '')).filter((w) => w.length >= 2).slice(0, 8);
  if (!words.length) throw badRequest('Type at least one word (two letters or more) to search');
  const max = Math.max(1, Math.min(200, Number(limit) || 50));
  const results = [];
  let total = 0;
  for (const book of BOOKS) {
    const b = entry.books.get(book.id);
    if (!b) continue;
    (b.chapters || []).forEach((ch, ci) => (ch || []).forEach((t, vi) => {
      const text = String(t || '');
      const lower = text.toLowerCase();
      if (!words.every((w) => lower.includes(w))) return;
      total++;
      if (results.length < max) results.push({ reference: `${book.name} ${ci + 1}:${vi + 1}`, book: book.name, chapter: ci + 1, verse: vi + 1, text: cleanText(text) });
    }));
  }
  return { version: { id: v.id, name: v.name }, query: words.join(' '), total, results };
}

// YouVersion search returns references only, so each hit's text is fetched from the passages API (8 at a time).
const YV_SEARCH_MAX = 25;
async function searchYouVersion(v, q, limit) {
  const query = String(q || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (query.length < 2) throw badRequest('Type at least one word (two letters or more) to search');
  const max = Math.max(1, Math.min(YV_SEARCH_MAX, Number(limit) || YV_SEARCH_MAX));
  const key = `search|${v.id}|${query.toLowerCase()}|${max}`;
  const hit = cacheGet(key);
  if (hit) return structuredClone(hit);
  let res;
  try {
    res = await fetchImpl(`${YOUVERSION_API}/search-verses?query=${encodeURIComponent(query)}&bible_id=${v.yv}&page_size=${max}`, {
      signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS), headers: { accept: 'application/json', 'X-YVP-App-Key': yvKey() },
    });
  } catch { throw Object.assign(new Error('YouVersion search is unreachable. Try again in a moment.'), { status: 502 }); }
  if (res.status === 404) throw notFound(`${v.name} is not available to search with your YouVersion key`);
  if (res.status === 429) throw Object.assign(new Error('YouVersion is busy. Wait a few seconds and try again.'), { status: 503 });
  if (!res.ok) throw Object.assign(new Error(`YouVersion search answered ${res.status}`), { status: 502 });
  const body = await res.json().catch(() => ({}));
  const refs = (Array.isArray(body?.verses) ? body.verses : []).map((x) => String(x.reference || '')).filter(Boolean).slice(0, max);
  const results = new Array(refs.length).fill(null);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, refs.length) }, async () => {
    while (next < refs.length) {
      const i = next++;
      const m = refs[i].match(/^([1-3A-Z]{3})\.(\d+)\.(\d+)(?:-(\d+))?$/);
      const book = m && bookById(m[1]);
      if (!book) continue;
      try {
        const html = await yvGet(v.yv, refs[i]);
        const verses = html == null ? [] : parseYouVersionHtml(html);
        if (!verses.length) continue;
        const c = Number(m[2]);
        const from = verses[0].verse;
        const last = verses[verses.length - 1].verse;
        results[i] = { reference: `${book.name} ${c}:${from}${last > from ? `-${last}` : ''}`, book: book.name, chapter: c, verse: from, text: cleanText(verses.map((x) => x.text).join(' ')) };
      } catch { /* a verse that fails to load is simply left out */ }
    }
  }));
  const found = results.filter(Boolean);
  const out = { version: { id: v.id, name: v.name, ...(v.copyright ? { copyright: v.copyright } : {}) }, query, total: found.length, results: found };
  cacheSet(key, out);
  return structuredClone(out);
}

function searchBank(v, q, limit) {
  const words = String(q || '').toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}']/gu, '')).filter((w) => w.length >= 2).slice(0, 8);
  if (!words.length) throw badRequest('Type at least one word (two letters or more) to search');
  const max = Math.max(1, Math.min(200, Number(limit) || 50));
  const hits = bankAll(v.id).filter((x) => words.every((w) => x.text.toLowerCase().includes(w)));
  const results = hits.slice(0, max).map((x) => ({ reference: `${x.book} ${x.chapter}:${x.verse}`, ...x }));
  return { version: { id: v.id, name: v.name }, query: words.join(' '), total: hits.length, results };
}

// Book lookup by USFM id (used by the fetch script and tests).
export const bookById = (id) => BY_ID.get(String(id || '').toUpperCase()) || null;
