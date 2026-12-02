// Scripture: reference parser, offline passage lookup (tiny fixture), online fallback (stubbed fetch,
// no network), keyword search, REST routes and the fetch script's converter.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-bible-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';
process.env.YOUVERSION_APP_KEY = ''; // tests must never reach YouVersion (dotenv would load the real key)
fs.mkdirSync(path.join(tmp, 'bible'), { recursive: true });
fs.copyFileSync(path.join(HERE, 'fixtures', 'bible', 'kjv.json'), path.join(tmp, 'bible', 'kjv.json'));

const bible = await import('../functions/bible.js');
const { convert } = await import('../deploy/scripts/fetch-bible.js');
const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { default: request } = await import('supertest');

const { parseReference, formatReference, getPassage, searchBible, listVersions, listBooks, findBook, _setFetch, _clearCache, _cacheSize } = bible;
const fmt = (s) => formatReference(parseReference(s));

let server; let base;
before(async () => {
  const s = await createServer({ dbFile: ':memory:' });
  server = s.httpServer;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  _setFetch(null);
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('book list: 66 books with chapter counts and abbreviations', () => {
  const books = listBooks();
  assert.equal(books.length, 66);
  assert.equal(books.reduce((n, b) => n + b.chapters, 0), 1189);
  assert.equal(findBook('jn').id, 'JHN');
  assert.equal(findBook('1 Cor').id, '1CO');
  assert.equal(findBook('I Corinthians').id, '1CO');
  assert.equal(findBook('Psalm').id, 'PSA');
  assert.equal(findBook('Song of Songs').id, 'SNG');
  assert.equal(findBook('rev').id, 'REV');
  assert.equal(findBook('phil').id, 'PHP');
  assert.equal(findBook('philem').id, 'PHM');
  assert.equal(findBook('j'), null);
});

test('reference parser: common forms', () => {
  assert.deepEqual(
    (({ book, ...r }) => ({ book: book.id, ...r }))(parseReference('John 3:16')),
    { book: 'JHN', startChapter: 3, startVerse: 16, endChapter: 3, endVerse: 16 },
  );
  assert.equal(fmt('jn 3:16-18'), 'John 3:16-18');
  assert.equal(fmt('1 Cor 13:4-7'), '1 Corinthians 13:4-7');
  assert.equal(fmt('1cor13:4–7'), '1 Corinthians 13:4-7');
  assert.equal(fmt('Psalm 23'), 'Psalm 23');
  assert.equal(fmt('ps 23-24'), 'Psalms 23-24');
  assert.equal(fmt('Gen 1:1-2:3'), 'Genesis 1:1-2:3');
  assert.equal(fmt('john 3.16'), 'John 3:16');
  assert.equal(fmt('Jude 3'), 'Jude 3');
  assert.equal(fmt('Jude 1:3-5'), 'Jude 3-5');
  assert.equal(fmt('song of solomon 2:1'), 'Song of Solomon 2:1');
  const r = parseReference('Gen 1:1-2:3');
  assert.deepEqual([r.startChapter, r.startVerse, r.endChapter, r.endVerse], [1, 1, 2, 3]);
});

test('reference parser: clear errors', () => {
  assert.throws(() => parseReference(''), /Type a reference/);
  assert.throws(() => parseReference('Hezekiah 1:1'), /Unknown book/);
  assert.throws(() => parseReference('John 22:1'), /21 chapters/);
  assert.throws(() => parseReference('John 3:18-16'), /end verse/);
  assert.throws(() => parseReference('Genesis 1-20'), /at most/);
  assert.throws(() => parseReference('hello world'), /Could not read/);
  try { parseReference('Hezekiah 1:1'); } catch (e) { assert.equal(e.status, 400); }
});

test('versions: kjv is offline (fixture present), others online, ylt offline-only', () => {
  const v = listVersions();
  assert.equal(v.find((x) => x.id === 'kjv').offline, true);
  assert.equal(v.find((x) => x.id === 'web').offline, false);
  assert.equal(v.find((x) => x.id === 'web').online, true);
  assert.equal(v.find((x) => x.id === 'ylt').online, false);
});

test('offline passage lookup from the fixture', async () => {
  const p = await getPassage({ version: 'kjv', ref: 'jn 3:16-17' });
  assert.equal(p.reference, 'John 3:16-17');
  assert.deepEqual(p.version, { id: 'kjv', name: 'King James Version', offline: true });
  assert.equal(p.verses.length, 2);
  assert.deepEqual(Object.keys(p.verses[0]).sort(), ['book', 'chapter', 'text', 'verse']);
  assert.match(p.verses[0].text, /^For God so loved the world/);
  const cross = await getPassage({ version: 'kjv', ref: 'Gen 1:3-2:2' });
  assert.deepEqual(cross.verses.map((v) => `${v.chapter}:${v.verse}`), ['1:3', '2:1', '2:2']);
  const ps = await getPassage({ version: 'KJV', ref: 'Psalm 23' });
  assert.equal(ps.reference, 'Psalm 23');
  assert.equal(ps.verses.length, 3);
  const jude = await getPassage({ version: 'kjv', ref: 'Jude 2-3' });
  assert.deepEqual(jude.verses.map((v) => v.verse), [2, 3]);
  await assert.rejects(getPassage({ version: 'kjv', ref: 'Romans 8:28' }), (e) => e.status === 404);
  await assert.rejects(getPassage({ version: 'nope', ref: 'John 3:16' }), /Unknown version/);
  await assert.rejects(getPassage({ version: 'ylt', ref: 'John 3:16' }), /offline only/);
});

test('online fallback: bible-api.com shape, cache, timeout and errors (stubbed fetch)', async () => {
  _clearCache();
  const calls = [];
  _setFetch(async (url) => {
    calls.push(url);
    if (url.includes('Romans')) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    return new Response(JSON.stringify({
      reference: 'Psalms 117', translation_id: 'web',
      verses: [{ book_id: 'PSA', book_name: 'Psalms', chapter: 117, verse: 1, text: 'Praise Yahweh, all you nations!\n' }, { book_id: 'PSA', book_name: 'Psalms', chapter: 117, verse: 2, text: 'For his loving kindness\nis great toward us.' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const p = await getPassage({ version: 'web', ref: 'ps 117' });
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^https:\/\/bible-api\.com\/Psalms%20117\?translation=web$/);
  assert.equal(p.reference, 'Psalm 117');
  assert.equal(p.version.offline, false);
  assert.deepEqual(p.verses[1], { book: 'Psalms', chapter: 117, verse: 2, text: 'For his loving kindness is great toward us.' });
  await getPassage({ version: 'web', ref: 'Psalm 117' }); // same canonical reference → cached
  assert.equal(calls.length, 1);
  assert.ok(_cacheSize() >= 1);
  await assert.rejects(getPassage({ version: 'web', ref: 'Romans 8:28' }), (e) => e.status === 404 && /not found/.test(e.message));
  _setFetch(async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); });
  await assert.rejects(getPassage({ version: 'web', ref: 'John 1:1' }), (e) => e.status === 502 && /timed out/.test(e.message));
  _setFetch(async () => new Response('slow down', { status: 429 }));
  await assert.rejects(getPassage({ version: 'web', ref: 'John 1:2' }), (e) => e.status === 503);
  _setFetch(null);
});

test('keyword search: offline only, all words must match', async () => {
  const r = await searchBible({ version: 'kjv', q: 'shepherd want' });
  assert.equal(r.total, 1);
  assert.equal(r.results[0].reference, 'Psalms 23:1');
  assert.equal((await searchBible({ version: 'kjv', q: 'God', limit: 2 })).results.length, 2);
  await assert.rejects(() => searchBible({ version: 'web', q: 'love' }), /offline copy/);
  await assert.rejects(() => searchBible({ version: 'kjv', q: ' ' }), /at least one word/);
});

test('REST: versions, books, passage, search', async () => {
  const v = await request(base).get('/api/bible/versions').expect(200);
  assert.ok(v.body.some((x) => x.id === 'kjv' && x.offline === true));
  const b = await request(base).get('/api/bible/books').expect(200);
  assert.equal(b.body.length, 66);
  assert.deepEqual(Object.keys(b.body[0]).sort(), ['abbr', 'chapters', 'id', 'name']);
  const p = await request(base).get('/api/bible/passage').query({ version: 'kjv', ref: 'John 3:16-18' }).expect(200);
  assert.equal(p.body.reference, 'John 3:16-18');
  assert.equal(p.body.verses.length, 3);
  const bad = await request(base).get('/api/bible/passage').query({ version: 'kjv', ref: 'Nobook 1:1' }).expect(400);
  assert.match(bad.body.error, /Unknown book/);
  const s = await request(base).get('/api/bible/search').query({ version: 'kjv', q: 'light' }).expect(200);
  assert.equal(s.body.results[0].reference, 'Genesis 1:3');
  await request(base).get('/api/bible/search').query({ version: 'web', q: 'light' }).expect(400);
});

test('fetch script converter: getBible v2 shape → our format', () => {
  const src = { translation: 'X', books: [
    { nr: 1, name: 'Genesis', chapters: [{ chapter: 1, verses: [{ chapter: 1, verse: 1, text: ' In the  beginning ' }, { chapter: 1, verse: 2, text: 'And the earth' }] }] },
    { nr: 43, name: 'John', chapters: [{ chapter: 1, verses: [{ verse: 1, text: 'In the beginning was the Word' }] }] },
    { nr: 67, name: 'Tobit', chapters: [{ chapter: 1, verses: [{ verse: 1, text: 'apocrypha' }] }] },
  ] };
  const out = convert(src, { id: 'web', source: 'test' });
  assert.equal(out.id, 'web');
  assert.equal(out.license, 'Public Domain');
  assert.deepEqual(out.books.map((x) => x.id), ['GEN', 'JHN']);
  assert.deepEqual(out.books[0].chapters[0], ['In the beginning', 'And the earth']);
  assert.throws(() => convert({}, { id: 'kjv' }), /no "books"/);
});

test('scripture temp-slide layouts carry reference / verse / version slots', () => {
  const temps = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'assets', 'templates', 'temp-slides.json'), 'utf8'));
  const styles = temps.filter((t) => t.slide.elements.some((e) => e.props?.slot === 'verse'));
  assert.ok(styles.length >= 3);
  for (const s of styles) for (const slot of ['reference', 'verse', 'version']) assert.ok(s.slide.elements.some((e) => e.props?.slot === slot), `${s.id} has ${slot}`);
});

// ---------- scripture bank (NIV and other licensed versions) ----------
const { parseScripture } = await import('../functions/scriptureBank.js');

test('NIV is listed, bank-only, and empty until verses are added', async () => {
  const niv = listVersions().find((v) => v.id === 'niv');
  assert.ok(niv && niv.licensed && !niv.online && !niv.offline);
  await assert.rejects(getPassage({ version: 'niv', ref: 'John 3:16' }), (e) => e.status === 404 && /scripture bank/.test(e.message));
});

test('parseScripture: pasted verse with reference and version tag', () => {
  const r = parseScripture('"For God so loved the world that he gave his one and only Son." — John 3:16 (NIV)');
  assert.equal(r.version, 'niv');
  assert.equal(r.reference, 'John 3:16');
  assert.equal(r.verses.length, 1);
  assert.match(r.verses[0].text, /^For God so loved the world/);
  assert.ok(!/NIV|John/.test(r.verses[0].text));
  const lead = parseScripture('John 3:16 NIV\n16 For God so loved the world');
  assert.equal(lead.verses[0].text, 'For God so loved the world');
  const range = parseScripture('Romans 8:28-29 ESV 28 And we know that all things work together for good. 29 For those whom he foreknew he also predestined.');
  assert.equal(range.version, 'esv');
  assert.deepEqual(range.verses.map((v) => v.verse), [28, 29]);
  assert.throws(() => parseScripture('Romans 8:28-29 some text with no numbers'), /Number each one/);
  assert.throws(() => parseScripture('just words'), /No reference/);
  assert.equal(parseScripture('hello world', { ref: 'Psalm 23:1', version: 'NIV' }).reference, 'Psalm 23:1');
});

test('POST scripture: crew only, saves to the bank and the passage then resolves', async () => {
  const d = (await request(base).post('/api/decks').send({ title: 'Bank deck' })).body;
  const url = `/api/decks/${d.token}/scripture`;
  assert.equal((await request(base).post(url).send({ text: 'x', ref: 'John 3:16', version: 'niv' })).status, 403);
  const r = await request(base).post(url).set('x-edit-key', d.editKey).send({ text: 'For God so loved the world that he gave his one and only Son (NIV) John 3:16' });
  assert.equal(r.status, 201);
  assert.equal(r.body.version, 'niv');
  assert.deepEqual(r.body.saved, { added: 1, updated: 0 });
  const p = await request(base).get('/api/bible/passage?version=niv&ref=John 3:16');
  assert.equal(p.status, 200);
  assert.match(p.body.verses[0].text, /one and only Son/);
  // A second add of the same verse updates it; a range request returns what the bank has.
  await request(base).post(url).set('x-edit-key', d.editKey).send({ text: 'For God so loved the world.', ref: 'John 3:16', version: 'niv' });
  assert.match((await request(base).get('/api/bible/passage?version=niv&ref=John 3:16')).body.verses[0].text, /^For God so loved the world\.$/);
  assert.equal((await request(base).get('/api/bible/search?version=niv&q=loved')).body.total, 1);
  // No version → 400; unknown custom version appears in the list.
  assert.equal((await request(base).post(url).set('x-edit-key', d.editKey).send({ text: 'Be still.', ref: 'Psalm 46:10' })).status, 400);
  await request(base).post(url).set('x-edit-key', d.editKey).send({ text: 'Be still, and know that I am God.', ref: 'Psalm 46:10', version: 'esv' });
  assert.ok((await request(base).get('/api/bible/versions')).body.some((v) => v.id === 'esv' && v.bank === 1));
  assert.equal((await request(base).post(url).set('x-edit-key', d.editKey).send({ text: 'x', ref: 'John 3:16', version: 'niv', save: false })).status, 200);
});
