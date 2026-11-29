// Integration tests for the security / robustness fixes: PIN lockout, stale deck:replace, unknown
// slide ids, deck:slide patches, public deck filtering, deleted decks, room lifecycle, CSP.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-hard-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { default: request } = await import('supertest');
const { io: ioc } = await import('socket.io-client');
const { default: JSZip } = await import('jszip');
const hub = await import('../functions/roomHub.js');
const store = await import('../functions/deckStore.js');
const { WindowLimiter, authFailed, authLocked, AUTH_MAX_FAILS, AUTH_LOCK_MS } = await import('../libs/ratelimit.js');
const { loadZip, LIMITS } = await import('../functions/importers/util.js');

let server; let base;
const clients = [];

before(async () => {
  const s = await createServer({ dbFile: ':memory:' });
  server = s.httpServer;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  clients.forEach((c) => c.close());
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A fresh deck with slides s1..s3, s2 hidden, and a temp slide.
async function makeDeck() {
  const d = (await request(base).post('/api/decks').send({ title: 'Hardening' })).body;
  const deck = (await request(base).get(`/api/decks/${d.token}`).set('x-edit-key', d.editKey)).body.deck;
  deck.slides = [
    { id: 's1', title: 'One', notes: 'n1', elements: [] },
    { id: 's2', title: 'Two (hidden)', hidden: true, notes: 'n2', elements: [] },
    { id: 's3', title: 'Three', notes: 'n3', elements: [] },
  ];
  deck.tempSlides = [{ id: 'tmp1', title: 'Break', notes: 'tn', elements: [] }];
  await request(base).put(`/api/decks/${d.token}`).set('x-edit-key', d.editKey).send({ deck }).expect(200);
  return d;
}

function connectRaw() {
  const c = ioc(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(c);
  return new Promise((resolve, reject) => { c.on('connect_error', reject); c.on('connect', () => resolve(c)); });
}
const emit = (c, ev, p = {}) => new Promise((r) => c.emit(ev, p, r));
async function join(token, p) { const c = await connectRaw(); const ack = await emit(c, 'join', { token, ...p }); return { c, ack }; }
const once = (c, ev, pred = () => true, ms = 3000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { c.off(ev, h); reject(new Error(`timeout waiting for ${ev}`)); }, ms);
  const h = (x) => { if (pred(x)) { clearTimeout(t); c.off(ev, h); resolve(x); } };
  c.on(ev, h);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- #3 rate limiting --------------------------------------------------------------------------
test('ratelimit: window limiter and auth lockout units', () => {
  const l = new WindowLimiter({ max: 2, windowMs: 1000 });
  assert.equal(l.hit('a', 0).ok, true);
  assert.equal(l.hit('a', 10).ok, true);
  assert.equal(l.hit('a', 20).ok, false);
  assert.equal(l.hit('b', 20).ok, true, 'per key');
  assert.equal(l.hit('a', 1001).ok, true, 'new window');

  for (let i = 0; i < AUTH_MAX_FAILS - 1; i++) assert.equal(authFailed('unit', '1.2.3.4', 1000).locked, false);
  assert.equal(authFailed('unit', '1.2.3.4', 1000).locked, true);
  assert.ok(authLocked('unit', '1.2.3.4', 2000) > 0);
  assert.equal(authLocked('unit', '5.6.7.8', 2000), 0, 'other IPs are not locked');
  assert.equal(authLocked('unit', '1.2.3.4', 1000 + AUTH_LOCK_MS + 1), 0, 'lock expires');
});

test('PIN brute force: 10 wrong PINs lock (token, ip) with 429, even for the right PIN', async () => {
  const d = await makeDeck();
  for (let i = 0; i < AUTH_MAX_FAILS; i++) {
    const r = await request(base).post(`/api/decks/${d.token}/pin`).send({ pin: '000000' === d.pin ? '111111' : '000000' });
    assert.equal(r.status, 403, `attempt ${i + 1}`);
  }
  const locked = await request(base).post(`/api/decks/${d.token}/pin`).send({ pin: d.pin });
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers['retry-after']) > 0);
  // the page route ?pin= is locked too, and the socket join
  assert.equal((await request(base).get(`/${d.token}/presenter?pin=${d.pin}`)).status, 429);
  const { ack } = await join(d.token, { role: 'presenter', pin: d.pin });
  assert.equal(ack.ok, false);
  assert.equal(ack.locked, true);
  // a public screen without credentials still works
  assert.equal((await join(d.token, { role: 'live' })).ack.ok, true);
  // other decks are unaffected
  const other = await makeDeck();
  assert.equal((await request(base).post(`/api/decks/${other.token}/pin`).send({ pin: other.pin })).status, 200);
});

test('socket join: 5 wrong keys on one socket disconnect it', async () => {
  const d = await makeDeck();
  const c = await connectRaw();
  const gone = once(c, 'disconnect');
  for (let i = 0; i < 5; i++) {
    const ack = await Promise.race([emit(c, 'join', { token: d.token, role: 'editor', key: `wrong-${i}` }), sleep(500).then(() => null)]);
    if (i < 4) { assert.equal(ack.ok, false); assert.equal(ack.needKey, true); }
  }
  assert.equal(await gone, 'io server disconnect');
});

test('REST ignores ?k= (header/cookie only); pages still move ?k= into the cookie', async () => {
  const d = await makeDeck();
  const r = await request(base).get(`/api/decks/${d.token}?k=${d.editKey}`);
  assert.equal(r.body.access, 'public');
  const page = await request(base).get(`/${d.token}/editor?k=${d.editKey}`);
  assert.equal(page.status, 302);
});

// ---- #1 CSP ------------------------------------------------------------------------------------
test('HTML pages carry a strict script CSP and no inline scripts', async () => {
  const d = await makeDeck();
  for (const p of ['/', `/${d.token}/editor`, `/${d.token}/live`, `/${d.token}/presenter`, `/${d.token}/view`, '/zzzzzzzzzz/live']) {
    const r = await request(base).get(p);
    const csp = r.headers['content-security-policy'] || '';
    assert.match(csp, /script-src 'self'(;|$)/, p);
    assert.match(csp, /frame-src \*/, p);
    assert.match(csp, /worker-src 'self' blob:/, p);
    assert.doesNotMatch(r.text, /<script(?![^>]*\bsrc=)[^>]*>/i, `${p} has an inline <script>`);
    assert.doesNotMatch(r.text, /\son[a-z]+\s*=\s*["']/i, `${p} has an inline event handler`);
  }
});

// ---- #6 deck:replace -----------------------------------------------------------------------------
test('deck:replace: stale baseVersion is refused, media is server-managed, slides validated', async () => {
  const d = await makeDeck();
  store.updateDeck(d.token, (x) => { x.media = [{ id: 'm1', name: 'a.png', type: 'image/png', url: `/media/${d.token}/m1.png`, size: 1 }]; });
  const { c: ed, ack } = await join(d.token, { role: 'editor', key: d.editKey });
  const v = ack.deckVersion;
  const bad = await emit(ed, 'deck:replace', { deck: { title: 'x' } });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /slides/);

  const stale = await emit(ed, 'deck:replace', { deck: { ...ack.deck, slides: [] }, baseVersion: v - 1 });
  assert.deepEqual([stale.ok, stale.error, stale.version], [false, 'stale', v]);

  const ok = await emit(ed, 'deck:replace', { deck: { ...ack.deck, title: 'Replaced', media: [] }, baseVersion: v });
  assert.equal(ok.ok, true);
  assert.equal(ok.version, v + 1);
  const saved = store.getDeck(d.token).deck;
  assert.equal(saved.title, 'Replaced');
  assert.equal(saved.media.length, 1, 'client cannot drop server-managed media');
});

// ---- #8 unknown slide ids ------------------------------------------------------------------------
test('unknown slide ids: goto / preview / temp ack ok:false', async () => {
  const d = await makeDeck();
  const { c: ed } = await join(d.token, { role: 'editor', key: d.editKey });
  for (const [ev, p] of [['nav:goto', { slideId: 'nope' }], ['studio:preview', { slideId: 'nope' }], ['studio:temp', { slideId: 'nope' }], ['nav:goto', { slideId: 's1', temp: true }]]) {
    const r = await emit(ed, ev, p);
    assert.equal(r.ok, false, ev);
    assert.equal(r.error, 'slide not found', ev);
  }
});

// ---- #12 + #13 patches and public deck -----------------------------------------------------------
test('deck:slide sends a patch (not the whole deck); public gets it without notes, never for hidden slides', async () => {
  const d = await makeDeck();
  const { c: live, ack: liveAck } = await join(d.token, { role: 'live' });
  assert.deepEqual(liveAck.deck.slides.map((s) => s.id), ['s1', 's3'], 'public deck has no hidden slides');
  assert.equal(liveAck.deck.tempSlides.length, 1, 'public deck keeps temp slides');
  const { c: pres } = await join(d.token, { role: 'presenter', pin: d.pin });
  const { c: ed, ack } = await join(d.token, { role: 'editor', key: d.editKey });
  assert.equal(ack.deck.slides.length, 3);

  let fullDecks = 0;
  live.on('deck', () => { fullDecks++; });
  const livePatch = once(live, 'deck:slide');
  const presPatch = once(pres, 'deck:slide');
  const s3 = ack.deck.slides.find((s) => s.id === 's3');
  const r = await emit(ed, 'deck:slide', { slide: { ...s3, title: 'Three edited' } });
  assert.equal(r.ok, true);
  const p = await livePatch;
  assert.deepEqual([p.slideId, p.temp, p.slide.title, p.version], ['s3', false, 'Three edited', r.version]);
  assert.equal(p.slide.notes, undefined, 'public patch has no notes');
  assert.equal(p.by.role, 'editor');
  assert.equal((await presPatch).slide.notes, 'n3', 'presenter patch keeps notes');

  // hidden slide: crew/presenter get the patch, public does not
  let leaked = false;
  live.on('deck:slide', (x) => { if (x.slideId === 's2') leaked = true; });
  const presHidden = once(pres, 'deck:slide', (x) => x.slideId === 's2');
  const s2 = ack.deck.slides.find((s) => s.id === 's2');
  await emit(ed, 'deck:slide', { slide: { ...s2, title: 'Hidden edit' } });
  await presHidden;
  await sleep(100);
  assert.equal(leaked, false);
  assert.equal(fullDecks, 0, 'no full deck broadcast for slide edits');

  // REST read for the public is filtered too
  const pub = await request(base).get(`/api/decks/${d.token}`);
  assert.deepEqual(pub.body.deck.slides.map((s) => s.id), ['s1', 's3']);
});

// ---- #15 deleted decks ---------------------------------------------------------------------------
test('deleted deck: guard answers "Deck deleted"; DELETE disconnects every screen', async () => {
  const d = await makeDeck();
  const { c: ed } = await join(d.token, { role: 'editor', key: d.editKey });
  // Delete behind the socket's back (as a second server process / TTL cleanup would).
  hub.dropRoom(d.token);
  store.deleteDeck(d.token);
  const r = await emit(ed, 'nav:next');
  assert.deepEqual([r.ok, r.error], [false, 'Deck deleted']);

  const d2 = await makeDeck();
  const { c: live } = await join(d2.token, { role: 'live' });
  const gone = once(live, 'disconnect');
  await request(base).delete(`/api/decks/${d2.token}`).set('x-edit-key', d2.editKey).expect(200);
  assert.equal(await gone, 'io server disconnect');
  assert.equal((await join(d2.token, { role: 'live' })).ack.error, 'Deck not found');
});

// ---- #17 room lifecycle --------------------------------------------------------------------------
test('rooms: REST /state never loads a room; the last socket leaving evicts it (state persisted)', async () => {
  const d = await makeDeck();
  assert.equal(hub.peekRoom(d.token), null);
  const st = await request(base).get(`/api/decks/${d.token}/state`);
  assert.equal(st.status, 200);
  assert.equal(st.body.program.slideId, 's1');
  assert.equal(hub.peekRoom(d.token), null, '/state did not create a room');

  const { c: ed } = await join(d.token, { role: 'editor', key: d.editKey });
  assert.ok(hub.peekRoom(d.token));
  await emit(ed, 'nav:next');
  const gone = once(ed, 'disconnect');
  ed.close();
  await gone.catch(() => {});
  for (let i = 0; i < 20 && hub.peekRoom(d.token); i++) await sleep(25);
  assert.equal(hub.peekRoom(d.token), null, 'room evicted');
  const after = await request(base).get(`/api/decks/${d.token}/state`);
  assert.equal(after.body.program.slideId, 's3', 'live state was flushed before eviction');
});

// ---- #4 zip bomb ---------------------------------------------------------------------------------
test('loadZip enforces the uncompressed limit while inflating', async () => {
  const zip = new JSZip();
  zip.file('a.txt', 'x'.repeat(200000));
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const z = await loadZip(buf);
  assert.equal((await z.file('a.txt').async('string')).length, 200000);
  const z2 = await loadZip(buf);
  const keep = LIMITS.maxUnzippedBytes;
  LIMITS.maxUnzippedBytes = 50000; // as if the headers had lied about the size
  try {
    await assert.rejects(z2.file('a.txt').async('nodebuffer'), (e) => e.status === 413);
  } finally { LIMITS.maxUnzippedBytes = keep; }
});

// ---- #9 flush on shutdown ------------------------------------------------------------------------
test('flushAll writes pending live state immediately', async () => {
  const { getDb } = await import('../libs/db.js');
  const d = await makeDeck();
  const { c: ed } = await join(d.token, { role: 'editor', key: d.editKey });
  await emit(ed, 'nav:next');                 // persistSoon: saved ~500 ms later
  hub.flushAll();
  const row = getDb().prepare('SELECT data FROM live_state WHERE token = ?').get(d.token);
  assert.equal(JSON.parse(row.data).program.slideId, 's3');
});
