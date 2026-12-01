// Presenter controls: screen toggles for the presenter (blackout / freeze / hold only), the shared
// countdown target in state.timer, presenter → crew messages (state.crewMessage, never public), and
// the public single-file HTML download.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-pres-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { default: request } = await import('supertest');
const { io: ioc } = await import('socket.io-client');
const { LiveRoom } = await import('../functions/liveState.js');
const { publicState } = await import('../functions/roomHub.js');
const { newDeck, newSlide } = await import('../functions/deckModel.js');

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

async function makeDeck(settings = {}) {
  const d = (await request(base).post('/api/decks').send({ title: 'Presenter controls' })).body;
  const deck = (await request(base).get(`/api/decks/${d.token}`).set('x-edit-key', d.editKey)).body.deck;
  deck.settings = { ...deck.settings, ...settings };
  deck.slides = [
    { id: 's1', title: 'One', notes: 'SECRET-NOTE-ONE', elements: [] },
    { id: 's2', title: 'HIDDEN-TITLE-TWO', hidden: true, notes: 'SECRET-NOTE-TWO', elements: [] },
    { id: 's3', title: 'Three', elements: [] },
  ];
  deck.tempSlides = [{ id: 'tmp1', title: 'TEMP-TITLE-BREAK', notes: 'SECRET-TEMP-NOTE', elements: [] }];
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

// ---- unit: live engine ---------------------------------------------------------------------------
test('timer target: set, clamp, clear; old saved timers get target null', () => {
  const deck = newDeck({ title: 'T', slides: [newSlide({ id: 'a' })] });
  const r = new LiveRoom(deck, { timer: { running: false, startedAt: null, elapsed: 1000 } });
  assert.equal(r.state.timer.target, null);
  assert.equal(r.state.timer.elapsed, 1000);
  r.timer('target', null, { target: 15 * 60000 });
  assert.equal(r.snapshot().timer.target, 900000);
  r.timer('start'); r.timer('reset');
  assert.equal(r.state.timer.target, 900000, 'reset keeps the target');
  r.timer('target', null, { target: 1e12 });
  assert.equal(r.state.timer.target, 24 * 3600e3, 'clamped to 24 h');
  r.timer('target', null, { target: 0 });
  assert.equal(r.state.timer.target, null);
  r.timer('target', null, { target: 'abc' });
  assert.equal(r.state.timer.target, null);
});

test('crewMessage is set/cleared and stripped for public, like message', () => {
  const r = new LiveRoom(newDeck({ title: 'T', slides: [newSlide({ id: 'a' })] }));
  r.sendMessage('to presenter');
  const s = r.sendCrewMessage('Mic issue', { id: 'x', role: 'presenter', name: 'Presenter' });
  assert.equal(s.crewMessage.text, 'Mic issue');
  assert.equal(s.crewMessage.by.role, 'presenter');
  const pub = publicState(s);
  assert.equal('crewMessage' in pub, false);
  assert.equal('message' in pub, false);
  assert.equal(r.sendCrewMessage('').crewMessage, null);
});

// ---- sockets: permissions ------------------------------------------------------------------------
test('presenter may set blackout / freeze / hold but not followMode / holdEdits / onAir', async () => {
  const d = await makeDeck();
  const { c: pres, ack } = await join(d.token, { role: 'presenter', pin: d.pin });
  assert.equal(ack.access, 'presenter');
  for (const key of ['blackout', 'freeze', 'hold']) {
    const r = await emit(pres, 'studio:set', { key, value: true });
    assert.equal(r.ok, true, key);
  }
  const st = (await request(base).get(`/api/decks/${d.token}/state`).set('x-edit-key', d.editKey)).body;
  const state = st.state || st;
  assert.equal(state.blackout, true);
  assert.equal(state.freeze, true);
  assert.equal(state.hold, true);
  for (const key of ['followMode', 'holdEdits', 'onAir']) {
    const r = await emit(pres, 'studio:set', { key, value: true });
    assert.deepEqual([r.ok, r.error], [false, 'not allowed'], key);
  }
  const { c: pub } = await join(d.token, { role: 'live' });
  const r = await emit(pub, 'studio:set', { key: 'blackout', value: false });
  assert.deepEqual([r.ok, r.error], [false, 'not allowed']);
  const { c: crew } = await join(d.token, { role: 'editor', key: d.editKey });
  assert.equal((await emit(crew, 'studio:set', { key: 'followMode', value: true })).ok, true);
});

test('message:crew reaches crew, is hidden from public; timer target is shared', async () => {
  const d = await makeDeck();
  const { c: crew } = await join(d.token, { role: 'editor', key: d.editKey });
  const { c: pres } = await join(d.token, { role: 'presenter', pin: d.pin });
  const { c: pub } = await join(d.token, { role: 'live' });
  const crewGot = once(crew, 'state', (s) => s.crewMessage?.text === 'Need water');
  const pubGot = once(pub, 'state', (s) => s.lastChange?.kind === 'crew-message');
  assert.equal((await emit(pres, 'message:crew', { text: 'Need water' })).ok, true);
  const cs = await crewGot;
  assert.equal(cs.crewMessage.by.role, 'presenter');
  const ps = await pubGot;
  assert.equal('crewMessage' in ps, false);

  const { ack: lateJoin } = await join(d.token, { role: 'live' });
  assert.equal('crewMessage' in lateJoin.state, false, 'join ack is stripped too');

  assert.deepEqual([(await emit(pub, 'message:crew', { text: 'x' })).ok], [false]);

  const tGot = once(crew, 'state', (s) => s.timer?.target === 600000);
  assert.equal((await emit(pres, 'timer', { action: 'target', target: 600000 })).ok, true);
  await tGot;
  assert.equal((await emit(pub, 'timer', { action: 'target', target: 1 })).ok, false);
});

// ---- REST: public single-file HTML -----------------------------------------------------------------
test('public HTML download strips notes, hidden and temp slides; respects settings.publicDownload', async () => {
  const d = await makeDeck();
  const res = await request(base).get(`/api/decks/${d.token}/public/html`).expect(200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.headers['content-disposition'], /attachment; filename="?[\w.-]+\.html/);
  const html = res.text;
  assert.match(html, /StageSync offline player/);
  assert.doesNotMatch(html, /SECRET-NOTE/);
  assert.doesNotMatch(html, /SECRET-TEMP-NOTE/);
  assert.doesNotMatch(html, /HIDDEN-TITLE-TWO/);
  assert.doesNotMatch(html, /TEMP-TITLE-BREAK/);
  assert.match(html, /"Three"/);

  const off = await makeDeck({ publicDownload: false });
  await request(base).get(`/api/decks/${off.token}/public/html`).expect(403);
  await request(base).get('/api/decks/zzzzzzzzzzzz/public/html').expect(404);
});
