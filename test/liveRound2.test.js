// Round 2 live features: auto-follow steps, temp previews, staged overlays, messages, kick / block,
// credential rotation and what each kind of socket may see.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-r2-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { default: request } = await import('supertest');
const { io: ioc } = await import('socket.io-client');
const { LiveRoom } = await import('../functions/liveState.js');
const { newDeck, newSlide, newElement } = await import('../functions/deckModel.js');
const hub = await import('../functions/roomHub.js');
const { canSee, makeMessage, MessageLog, MAX_MESSAGES } = await import('../functions/messages.js');
const { cleanImage } = await import('../functions/overlayModel.js');
const { _resetBlocks } = await import('../libs/ratelimit.js');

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

const clicks = (n) => [newElement('text', { animations: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, kind: 'entrance', effect: 'fade', trigger: 'click' })) })];
function makeDeck() {
  const slides = [newSlide({ id: 's1', elements: clicks(2) }), newSlide({ id: 's2' }), newSlide({ id: 's3' })];
  const deck = newDeck({ title: 'R2', slides });
  deck.tempSlides = [newSlide({ id: 't1', title: 'Break' })];
  return deck;
}

// ---- liveState (unit) --------------------------------------------------------------------------
test('auto-follow: preview next/prev step click animations on program too', () => {
  const r = new LiveRoom(makeDeck());
  r.set('followMode', true);
  r.previewNext();
  assert.deepEqual(r.state.program, { slideId: 's1', step: 1, temp: false });
  r.previewNext();
  assert.deepEqual(r.state.program, { slideId: 's1', step: 2, temp: false });
  r.previewNext();
  assert.deepEqual(r.state.program, { slideId: 's2', step: 0, temp: false });
  r.previewPrev();
  assert.deepEqual(r.state.program, { slideId: 's1', step: 2, temp: false });
  assert.equal(r.state.onAir, true);
  // Picking a preview with follow still goes to air, and preview shows what comes next.
  r.setPreview('s3');
  assert.equal(r.state.program.slideId, 's3');
  assert.equal(r.state.previewMode, 'next');
});

test('without auto-follow, preview stepping never touches program', () => {
  const r = new LiveRoom(makeDeck());
  r.previewNext(); r.previewNext();
  assert.deepEqual(r.state.program, { slideId: 's1', step: 0, temp: false });
});

test('temp preview only changes preview (followMode off), and survives a deck save', () => {
  const r = new LiveRoom(makeDeck());
  r.goto('s2');
  r.setPreview('t1', 0, null, { temp: true });
  assert.deepEqual(r.state.program, { slideId: 's2', step: 0, temp: false });
  assert.deepEqual(r.state.preview, { slideId: 't1', step: 0, temp: true });
  assert.equal(r.programSlide.id, 's2');
  r.deckChanged(r.deck, 't1');
  assert.equal(r.state.program.slideId, 's2');
  assert.equal(r.state.preview.temp, true);
  r.take();
  assert.deepEqual(r.state.program, { slideId: 't1', step: 0, temp: true });
  assert.equal(r.state.returnTo, 's2');
});

test('overlays: preview target, take, defaults and cleaning', () => {
  const r = new LiveRoom(makeDeck());
  assert.equal(r.state.overlays.ticker.label, 'LIVE');
  assert.equal(r.state.overlays.lowerThird.position, 'bottom-left');
  r.setOverlay('lowerThird', { visible: true, title: 'Jane', image: 'javascript:alert(1)', position: 'top-right', junk: 1 }, null, 'preview');
  assert.equal(r.state.previewOverlays.lowerThird.title, 'Jane');
  assert.equal(r.state.previewOverlays.lowerThird.image, null);
  assert.equal(r.state.previewOverlays.lowerThird.position, 'top-right');
  assert.equal(r.state.previewOverlays.lowerThird.junk, undefined);
  assert.equal(r.state.overlays.lowerThird.visible, false, 'program untouched');
  r.setOverlay('ticker', { position: 'nowhere', label: 'NEWS', useLogo: true }, null, 'preview');
  assert.equal(r.state.previewOverlays.ticker.position, 'bottom');
  r.takeOverlays('lowerThird');
  assert.equal(r.state.overlays.lowerThird.title, 'Jane');
  assert.equal(r.state.overlays.ticker.label, 'LIVE', 'only the named overlay');
  r.takeOverlays();
  assert.equal(r.state.overlays.ticker.label, 'NEWS');
  assert.equal(cleanImage('/media/abc/x.png'), '/media/abc/x.png');
  assert.equal(cleanImage('https://e.com/a.png'), 'https://e.com/a.png');
  assert.equal(cleanImage('//evil.com/x'), null);
  assert.equal(cleanImage('data:image/png;base64,AAAA'), null);
});

test('saved live state from older versions gets the new overlay fields; messages persist outside state', () => {
  const saved = { overlays: { ticker: { visible: true, text: 'hi' } }, messages: [makeMessage('yo', { id: 'x', role: 'editor', access: 'crew' }, 'all')] };
  const r = new LiveRoom(makeDeck(), saved);
  assert.deepEqual(r.state.overlays.ticker, { visible: true, text: 'hi', label: 'LIVE', showLabel: true, useLogo: false, position: 'bottom' });
  assert.equal(r.state.messages, undefined);
  assert.equal(r.messages.list.length, 1);
  assert.equal(r.persistable().messages.length, 1);
});

test('message routing rules and the 200-message cap', () => {
  const crew = { id: 'c', role: 'editor', access: 'crew' };
  const pres = { id: 'p', role: 'presenter', access: 'presenter' };
  const crewOnPresenter = { id: 'cp', role: 'presenter', access: 'crew' };
  const pub = { id: 'v', role: 'live', access: 'public' };
  const m = (to, from = crew) => makeMessage('x', from, to);
  assert.equal(canSee(m('all'), pub), false);
  assert.equal(canSee(m('presenter'), pres), true);
  assert.equal(canSee(m('presenter'), crewOnPresenter), true);
  assert.equal(canSee(m('presenter'), { id: 'c2', role: 'editor', access: 'crew' }), false);
  assert.equal(canSee(m('presenter'), crew), true, 'sender keeps a copy');
  assert.equal(canSee(m('crew', pres), crew), true);
  assert.equal(canSee(m('crew', pres), pres), true);
  assert.equal(canSee(m('crew', pres), { id: 'p2', role: 'presenter', access: 'presenter' }), false);
  assert.equal(canSee(m('p'), pres), true);
  assert.equal(canSee(m('p'), { id: 'c3', role: 'editor', access: 'crew' }), false);
  const log = new MessageLog();
  for (let i = 0; i < MAX_MESSAGES + 5; i++) log.add(m('all'));
  assert.equal(log.list.length, MAX_MESSAGES);
});

test('stripNotes removes notes and stepNotes; presenter/public state filters', () => {
  const s = { id: 'a', notes: 'n', stepNotes: ['x'], notesMode: 'steps', elements: [] };
  assert.deepEqual(hub.stripNotes(s), { id: 'a', notesMode: 'steps', elements: [] });
  const deck = newDeck({ slides: [{ ...newSlide({ id: 'q' }), notes: 'n', stepNotes: ['a', 'b'] }] });
  deck.tempSlides = [{ ...newSlide({ id: 'tt' }), stepNotes: ['z'] }];
  const pd = hub.publicDeck(deck);
  assert.equal(pd.slides[0].stepNotes, undefined);
  assert.equal(pd.tempSlides[0].stepNotes, undefined);
  const snap = { message: {}, crewMessage: {}, previewOverlays: {}, overlays: {}, programSlide: s };
  assert.equal(hub.publicState(snap).previewOverlays, undefined);
  assert.equal(hub.publicState(snap).programSlide.stepNotes, undefined);
  assert.equal(hub.presenterState(snap).previewOverlays, undefined);
  assert.ok(hub.presenterState(snap).message);
  assert.ok(hub.stateFor('crew', snap).previewOverlays);
});

// ---- sockets (integration) ---------------------------------------------------------------------
async function newDeckToken() {
  const d = (await request(base).post('/api/decks').send({ title: 'R2' })).body;
  const deck = (await request(base).get(`/api/decks/${d.token}`).set('x-edit-key', d.editKey)).body.deck;
  deck.slides = [{ id: 's1', title: 'One', notes: 'n1', stepNotes: ['a'], elements: [] }, { id: 's2', title: 'Two', elements: [] }];
  deck.tempSlides = [{ id: 'tmp1', title: 'Break', elements: [] }];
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
const collect = (c, ev) => { const got = []; c.on(ev, (x) => got.push(x)); return got; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('previewOverlays reach crew only; notes/stepNotes and messages never reach public', async () => {
  const d = await newDeckToken();
  const crew = await join(d.token, { role: 'editor', key: d.editKey, name: 'Dir' });
  const pres = await join(d.token, { role: 'presenter', pin: d.pin, name: 'Pat' });
  const pub = await join(d.token, { role: 'live' });
  assert.ok(crew.ack.state.previewOverlays);
  assert.equal(pres.ack.state.previewOverlays, undefined);
  assert.equal(pub.ack.state.previewOverlays, undefined);
  assert.ok(Array.isArray(crew.ack.messages));
  assert.equal(pub.ack.messages, undefined);
  assert.equal(pub.ack.deck.slides[0].stepNotes, undefined);
  assert.equal(pub.ack.state.programSlide.stepNotes, undefined);
  const states = { crew: collect(crew.c, 'state'), pres: collect(pres.c, 'state'), pub: collect(pub.c, 'state') };
  const msgs = { crew: collect(crew.c, 'msg'), pres: collect(pres.c, 'msg'), pub: collect(pub.c, 'msg') };
  assert.equal((await emit(crew.c, 'overlay:set', { name: 'ticker', data: { visible: true, text: 'staged' }, target: 'preview' })).ok, true);
  assert.equal((await emit(pres.c, 'overlay:set', { name: 'ticker', data: { visible: true } })).ok, false, 'presenter cannot set overlays');
  const sent = await emit(crew.c, 'msg:send', { text: 'Hello all', to: 'all' });
  assert.equal(sent.ok, true);
  assert.equal(sent.message.from.role, 'crew');
  await wait(100);
  assert.equal(states.crew.at(-1).previewOverlays.ticker.text, 'staged');
  assert.ok(states.pres.length && states.pres.every((s) => s.previewOverlays === undefined));
  assert.ok(states.pub.length && states.pub.every((s) => s.previewOverlays === undefined && s.message === undefined));
  assert.equal(states.pres.at(-1).message.text, 'Hello all', 'to all also fills state.message');
  assert.equal(msgs.crew.length, 1);
  assert.equal(msgs.pres.length, 1);
  assert.equal(msgs.pub.length, 0);
  // take overlays to program
  assert.equal((await emit(crew.c, 'overlay:take', { name: 'ticker' })).ok, true);
  await wait(50);
  assert.equal(states.pub.at(-1).overlays.ticker.text, 'staged');
  // msg:history for public is refused
  assert.equal((await emit(pub.c, 'msg:history')).ok, false);
});

test('messages: addressed delivery, presenter → crew banner, history and back-compat logging', async () => {
  const d = await newDeckToken();
  const a = await join(d.token, { role: 'editor', key: d.editKey, name: 'A' });
  const b = await join(d.token, { role: 'editor', key: d.editKey, name: 'B' });
  const p = await join(d.token, { role: 'presenter', pin: d.pin, name: 'Pat' });
  const got = { a: collect(a.c, 'msg'), b: collect(b.c, 'msg'), p: collect(p.c, 'msg') };
  const bState = collect(b.c, 'state');
  // presenter → one crew member
  const dm = await emit(p.c, 'msg:send', { text: 'Just you', to: a.c.id });
  assert.equal(dm.ok, true);
  assert.equal(dm.message.from.role, 'presenter');
  // presenter → crew: also sets state.crewMessage
  assert.equal((await emit(p.c, 'msg:send', { text: 'Mic issue', to: 'crew' })).ok, true);
  // old events still work and are logged
  assert.equal((await emit(a.c, 'message:send', { text: 'Slow down' })).ok, true);
  assert.equal((await emit(p.c, 'message:crew', { text: 'Old style' })).ok, true);
  assert.equal((await emit(a.c, 'msg:send', { text: 'x', to: 'nobody' })).error, 'recipient not found');
  assert.equal((await emit(a.c, 'msg:send', { text: '   ' })).ok, false);
  await wait(100);
  assert.deepEqual(got.a.map((m) => m.text), ['Just you', 'Mic issue', 'Slow down', 'Old style']);
  assert.deepEqual(got.b.map((m) => m.text), ['Mic issue', 'Old style']);
  assert.deepEqual(got.p.map((m) => m.text), ['Just you', 'Mic issue', 'Slow down', 'Old style']);
  assert.equal(bState.find((s) => s.crewMessage?.text === 'Mic issue')?.crewMessage.by.name, 'Pat');
  const hist = await emit(b.c, 'msg:history');
  assert.deepEqual(hist.messages.map((m) => m.text), ['Mic issue', 'Old style']);
  const again = await join(d.token, { role: 'presenter', pin: d.pin });
  // A new presenter socket is not the sender of the earlier presenter → crew messages.
  assert.deepEqual(again.ack.messages.map((m) => m.text), ['Slow down'], 'join ack: presenter-visible history');
});

test('crew:kick, block, blocks list, unblock; presenter cannot kick; nobody kicks themselves', async () => {
  _resetBlocks();
  const d = await newDeckToken();
  const crew = await join(d.token, { role: 'editor', key: d.editKey, name: 'Dir' });
  const alien = await join(d.token, { role: 'presenter', pin: d.pin, name: 'Alien' });
  const viewer = await join(d.token, { role: 'live' });
  assert.equal((await emit(alien.c, 'crew:kick', { id: crew.c.id })).ok, false);
  assert.equal((await emit(crew.c, 'crew:kick', { id: crew.c.id })).ok, false);
  // plain kick
  const kickedV = new Promise((r) => viewer.c.on('kicked', r));
  assert.equal((await emit(crew.c, 'crew:kick', { id: viewer.c.id })).ok, true);
  assert.deepEqual(await kickedV, { blocked: false, minutes: 0, reason: 'kicked' });
  await wait(250);
  assert.equal(viewer.c.connected, false);
  // kick + block
  const kickedA = new Promise((r) => alien.c.on('kicked', r));
  const r = await emit(crew.c, 'crew:kick', { id: alien.c.id, block: true, minutes: 15 });
  assert.equal(r.ok, true);
  assert.equal(r.blocked, true);
  assert.deepEqual(await kickedA, { blocked: true, minutes: 15, reason: 'kicked' });
  const back = await join(d.token, { role: 'presenter', pin: d.pin });
  assert.equal(back.ack.ok, false);
  assert.equal(back.ack.blocked, true);
  assert.equal(back.ack.error, 'Blocked by the crew');
  assert.ok(back.ack.minutes > 0 && back.ack.minutes <= 15);
  assert.ok(back.ack.retryAfter > 0);
  // crew (edit key) is never locked out by a block on the same address
  assert.equal((await join(d.token, { role: 'editor', key: d.editKey })).ack.ok, true);
  const list = await emit(crew.c, 'crew:blocks');
  assert.equal(list.blocks.length, 1);
  assert.equal(list.blocks[0].name, 'Alien');
  assert.ok(!JSON.stringify(list).includes('127.0.0.1'), 'the IP is never exposed');
  assert.equal((await emit(crew.c, 'crew:unblock', { id: list.blocks[0].id })).ok, true);
  assert.equal((await join(d.token, { role: 'presenter', pin: d.pin })).ack.ok, true);
  _resetBlocks();
});

test('deck:rotate pin kicks PIN sockets; editKey rotation keeps the caller and kicks other crew', async () => {
  const d = await newDeckToken();
  const crew = await join(d.token, { role: 'editor', key: d.editKey });
  const crew2 = await join(d.token, { role: 'editor', key: d.editKey });
  const pres = await join(d.token, { role: 'presenter', pin: d.pin });
  assert.equal((await emit(pres.c, 'deck:rotate', { what: 'pin' })).ok, false);
  const kickedP = new Promise((r) => pres.c.on('kicked', r));
  const r = await emit(crew.c, 'deck:rotate', { what: 'pin' });
  assert.equal(r.ok, true);
  assert.match(r.pin, /^\d{6}$/);
  assert.notEqual(r.pin, d.pin);
  assert.equal((await kickedP).reason, 'pin-rotated');
  assert.equal((await join(d.token, { role: 'presenter', pin: d.pin })).ack.ok, false);
  assert.equal((await join(d.token, { role: 'presenter', pin: r.pin })).ack.ok, true);
  const kickedC = new Promise((res) => crew2.c.on('kicked', res));
  const k = await emit(crew.c, 'deck:rotate', { what: 'editKey' });
  assert.equal(k.ok, true);
  assert.equal((await kickedC).reason, 'key-rotated');
  assert.equal((await emit(crew.c, 'studio:previewNext')).ok, true, 'the caller stays connected');
  assert.equal((await join(d.token, { role: 'editor', key: d.editKey })).ack.ok, false);
  assert.equal((await join(d.token, { role: 'editor', key: k.editKey })).ack.ok, true);
  await request(base).get(`/api/decks/${d.token}`).set('x-edit-key', k.editKey).expect(200);
});

test('deleting a deck tells every screen (deck:deleted) before disconnecting it', async () => {
  const d = await newDeckToken();
  const viewer = await join(d.token, { role: 'live' });
  const pres = await join(d.token, { role: 'presenter', pin: d.pin });
  const gotV = new Promise((r) => viewer.c.on('deck:deleted', r));
  const gotP = new Promise((r) => pres.c.on('deck:deleted', r));
  await request(base).delete(`/api/decks/${d.token}`).set('x-edit-key', d.editKey).expect(200);
  assert.deepEqual(await gotV, { token: d.token });
  assert.deepEqual(await gotP, { token: d.token });
  await wait(300);
  assert.equal(viewer.c.connected, false);
  assert.equal(pres.c.connected, false);
});
