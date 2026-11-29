// Integration tests: REST + Socket.IO against a real server on a random port.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-test-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { default: request } = await import('supertest');
const { io: ioc } = await import('socket.io-client');

let server; let base; let deck;
const clients = [];

before(async () => {
  const s = await createServer({ dbFile: ':memory:' });
  server = s.httpServer;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await request(base).post('/api/decks').send({ title: 'Test deck' });
  deck = res.body;
});

after(async () => {
  clients.forEach((c) => c.close());
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function client(join) {
  return new Promise((resolve, reject) => {
    const c = ioc(base, { transports: ['websocket'], forceNew: true });
    clients.push(c);
    c.on('connect_error', reject);
    c.on('connect', () => c.emit('join', { token: deck.token, ...join }, (ack) => resolve({ c, ack })));
  });
}
const emit = (c, ev, p = {}) => new Promise((r) => c.emit(ev, p, r));
const nextState = (c, pred = () => true) => new Promise((r) => { const h = (s) => { if (pred(s)) { c.off('state', h); r(s); } }; c.on('state', h); });

test('health + create deck', async () => {
  const h = await request(base).get('/healthz');
  assert.equal(h.body.ok, true);
  assert.match(deck.token, /^[a-z0-9]{10}$/);
  assert.match(deck.pin, /^\d{6}$/);
  assert.ok(deck.urls.live.endsWith(`/${deck.token}/live`));
});

test('public read hides notes; crew write requires key', async () => {
  const pub = await request(base).get(`/api/decks/${deck.token}`);
  assert.equal(pub.body.access, 'public');
  const d = pub.body.deck;
  d.slides[0].notes = 'secret';
  d.slides.push({ id: 'second', title: 'Two', elements: [] }, { id: 'third', title: 'Three', elements: [] });
  d.tempSlides = [{ id: 'tmp1', title: 'Break', elements: [] }];
  const denied = await request(base).put(`/api/decks/${deck.token}`).send({ deck: d });
  assert.equal(denied.status, 403);
  const ok = await request(base).put(`/api/decks/${deck.token}`).set('x-edit-key', deck.editKey).send({ deck: d });
  assert.equal(ok.status, 200);
  const pub2 = await request(base).get(`/api/decks/${deck.token}`);
  assert.equal(pub2.body.deck.slides[0].notes, undefined);
  const crew = await request(base).get(`/api/decks/${deck.token}`).set('x-edit-key', deck.editKey);
  assert.equal(crew.body.deck.slides[0].notes, 'secret');
});

test('pages: editor key moves into cookie, unknown deck 404', async () => {
  const r = await request(base).get(`/${deck.token}/editor?k=${deck.editKey}`);
  assert.equal(r.status, 302);
  assert.match(r.headers['set-cookie'].join(';'), new RegExp(`ss_key_${deck.token}`));
  assert.equal((await request(base).get('/zzzzzzzzzz/live')).status, 404);
});

test('sockets: roles, permissions, temp slide flow broadcast to live', async () => {
  const { c: live, ack: liveAck } = await client({ role: 'live' });
  assert.equal(liveAck.ok, true);
  assert.equal(liveAck.access, 'public');

  const { ack: badEditor } = await client({ role: 'editor' });
  assert.equal(badEditor.ok, false);
  assert.equal(badEditor.needKey, true);

  const { c: ed, ack: edAck } = await client({ role: 'editor', key: deck.editKey });
  assert.equal(edAck.access, 'crew');
  const { c: pres, ack: presAck } = await client({ role: 'presenter', pin: deck.pin });
  assert.equal(presAck.access, 'presenter');

  // public cannot navigate
  assert.equal((await emit(live, 'nav:next')).ok, false);
  // presenter cannot use studio
  assert.equal((await emit(pres, 'studio:take')).ok, false);

  const first = edAck.state.program.slideId;
  let s = nextState(live, (st) => st.lastChange?.kind === 'next');
  assert.equal((await emit(pres, 'nav:next')).ok, true);
  const afterNext = await s;
  assert.notEqual(afterNext.program.slideId, first);
  assert.equal(afterNext.message, undefined, 'public state has no crew messages');

  s = nextState(live, (st) => st.lastChange?.kind === 'temp');
  await emit(ed, 'studio:temp', { slideId: 'tmp1' });
  const onTemp = await s;
  assert.equal(onTemp.program.temp, true);
  assert.equal(onTemp.programSlide.title, 'Break');
  assert.equal(onTemp.returnTo, afterNext.program.slideId);

  s = nextState(live, (st) => st.lastChange?.kind === 'next');
  await emit(pres, 'nav:next');
  const back = await s;
  assert.equal(back.program.temp, false);
  assert.equal(back.program.slideId, 'third');
});

test('editing the on-air slide pushes to live', async () => {
  const { c: live } = await client({ role: 'live' });
  const { c: ed, ack } = await client({ role: 'editor', key: deck.editKey });
  const onAir = ack.deck.slides.find((x) => x.id === ack.state.program.slideId);
  const s = nextState(live, (st) => st.programSlide?.title === 'Edited live');
  await emit(ed, 'deck:slide', { slide: { ...onAir, title: 'Edited live' } });
  assert.equal((await s).programSlide.title, 'Edited live');
});

test('metrics endpoint + stats', async () => {
  const mres = await request(base).get('/metrics');
  assert.match(mres.text, /stagesync_socket_connections/);
  const st = await request(base).get(`/api/decks/${deck.token}/stats`).set('x-edit-key', deck.editKey);
  assert.equal(st.status, 200);
  assert.ok(Array.isArray(st.body.slides));
  assert.ok(st.body.slides.length >= 1, 'slide views recorded');
});

test('templates endpoint', async () => {
  const t = await request(base).get('/api/templates');
  assert.equal(t.status, 200);
  assert.ok(Array.isArray(t.body.themes));
});
