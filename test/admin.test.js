// Admin API: disabled without ADMIN_KEY, key/cookie auth with lockout, deck list/search/delete,
// community template moderation, plus the owner delete and the deck summary used by the landing page.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-admin-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';
delete process.env.ADMIN_KEY;

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { _resetAuthFailures, AUTH_MAX_FAILS } = await import('../libs/ratelimit.js');
const { normalizeSlide } = await import('../functions/deckModel.js');
const { default: request } = await import('supertest');

let server; let base;
const KEY = 'test-admin-key-123';

before(async () => {
  const s = await createServer({ dbFile: ':memory:' });
  server = s.httpServer;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  delete process.env.ADMIN_KEY;
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => { _resetAuthFailures(); });

test('admin is a 404 when ADMIN_KEY is unset', async () => {
  delete process.env.ADMIN_KEY;
  assert.equal((await request(base).get('/admin')).status, 404);
  assert.equal((await request(base).get('/api/admin/decks')).status, 404);
  assert.equal((await request(base).get('/api/admin/decks').set('x-admin-key', 'anything')).status, 404);
  assert.equal((await request(base).post('/api/admin/login').send({ key: 'anything' })).status, 404);
  assert.equal((await request(base).delete('/api/admin/decks/abcdefgh')).status, 404);
});

test('401 without a key, 403 with a wrong key, 429 after too many wrong keys', async () => {
  process.env.ADMIN_KEY = KEY;
  const page = await request(base).get('/admin');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  assert.equal((await request(base).get('/api/admin/decks')).status, 401);
  assert.equal((await request(base).get('/api/admin/decks').set('x-admin-key', 'nope')).status, 403);
  assert.equal((await request(base).post('/api/admin/login').send({ key: 'nope' })).status, 403);
  assert.equal((await request(base).get('/api/admin/decks').set('cookie', 'ss_admin=forged')).status, 403);
  for (let i = 0; i < AUTH_MAX_FAILS; i++) await request(base).get('/api/admin/decks').set('x-admin-key', `wrong${i}`);
  const locked = await request(base).get('/api/admin/decks').set('x-admin-key', KEY);
  assert.equal(locked.status, 429, 'even the right key is refused while locked out');
  assert.ok(locked.headers['retry-after']);
});

test('login cookie works; list, search and paginate decks', async () => {
  process.env.ADMIN_KEY = KEY;
  const a = (await request(base).post('/api/decks').send({ title: 'Alpha admin deck' })).body;
  await request(base).post('/api/decks').send({ title: 'Beta admin deck' });
  const login = await request(base).post('/api/admin/login').send({ key: KEY });
  assert.equal(login.status, 200);
  const cookie = login.headers['set-cookie'].find((c) => c.startsWith('ss_admin='));
  assert.ok(cookie && /HttpOnly/i.test(cookie));
  assert.ok(!cookie.includes(KEY), 'the cookie never holds the key itself');

  const list = await request(base).get('/api/admin/decks?limit=100').set('cookie', cookie.split(';')[0]);
  assert.equal(list.status, 200);
  assert.ok(list.body.total >= 2);
  const row = list.body.items.find((d) => d.token === a.token);
  assert.equal(row.title, 'Alpha admin deck');
  assert.equal(row.slides, 1);
  assert.ok(row.size > 0 && row.createdAt && row.updatedAt);
  assert.equal(row.viewers, 0);

  const found = await request(base).get('/api/admin/decks?q=alpha').set('x-admin-key', KEY);
  assert.deepEqual(found.body.items.map((d) => d.token), [a.token]);
  const byToken = await request(base).get(`/api/admin/decks?q=${a.token}`).set('x-admin-key', KEY);
  assert.equal(byToken.body.items[0].token, a.token);

  const p1 = await request(base).get('/api/admin/decks?limit=1&page=1').set('x-admin-key', KEY);
  assert.equal(p1.body.items.length, 1);
  assert.equal(p1.body.limit, 1);
  assert.ok(p1.body.pages >= 2);

  const me = await request(base).get('/api/admin/me').set('x-admin-key', KEY);
  assert.ok(me.body.stats.decks >= 2);
});

test('admin deletes a deck; it is gone everywhere', async () => {
  process.env.ADMIN_KEY = KEY;
  const d = (await request(base).post('/api/decks').send({ title: 'Doomed' })).body;
  assert.equal((await request(base).get(`/api/decks/${d.token}/state`)).status, 200); // touches live state
  assert.equal((await request(base).delete(`/api/admin/decks/${d.token}`).set('x-admin-key', 'nope')).status, 403);
  const del = await request(base).delete(`/api/admin/decks/${d.token}`).set('x-admin-key', KEY);
  assert.equal(del.status, 200);
  assert.equal((await request(base).get(`/api/decks/${d.token}`)).status, 404);
  assert.equal((await request(base).get(`/${d.token}/live`)).status, 404);
  assert.equal((await request(base).delete(`/api/admin/decks/${d.token}`).set('x-admin-key', KEY)).status, 404);
});

test('admin lists and deletes user templates (public and private)', async () => {
  process.env.ADMIN_KEY = KEY;
  const d = (await request(base).post('/api/decks').send({ title: 'Template source' })).body;
  const pub = (await request(base).post(`/api/decks/${d.token}/templates`).set('x-edit-key', d.editKey).send({ name: 'Spammy public', public: true })).body;
  const priv = (await request(base).post(`/api/decks/${d.token}/templates`).set('x-edit-key', d.editKey).send({ name: 'Private one' })).body;
  const all = await request(base).get('/api/admin/templates').set('x-admin-key', KEY);
  assert.equal(all.status, 200);
  const ids = all.body.items.map((t) => t.id);
  assert.ok(ids.includes(pub.id) && ids.includes(priv.id));
  assert.equal(all.body.items.find((t) => t.id === pub.id).ownerToken, d.token);
  const onlyPub = await request(base).get('/api/admin/templates?visibility=public').set('x-admin-key', KEY);
  assert.ok(onlyPub.body.items.every((t) => t.isPublic));
  assert.equal((await request(base).get('/api/admin/templates')).status, 401);

  assert.equal((await request(base).delete(`/api/admin/templates/${pub.id}`).set('x-admin-key', KEY)).status, 200);
  assert.equal((await request(base).get(`/api/templates/user/${pub.id}`)).status, 404);
  assert.equal((await request(base).delete(`/api/admin/templates/${pub.id}`).set('x-admin-key', KEY)).status, 404);
});

test('community list accepts limit up to 100', async () => {
  const r = await request(base).get('/api/templates/community?limit=100');
  assert.equal(r.body.limit, 100);
  const big = await request(base).get('/api/templates/community?limit=500');
  assert.equal(big.body.limit, 100);
});

test('owner delete needs the edit key; summary reports access and hides notes', async () => {
  const d = (await request(base).post('/api/decks').send({ title: 'Mine' })).body;
  const deck = (await request(base).get(`/api/decks/${d.token}`).set('x-edit-key', d.editKey)).body.deck;
  deck.slides[0].notes = 'secret notes';
  deck.slides[0].notesMode = 'steps';
  deck.slides[0].stepNotes = ['entry', 'click one'];
  await request(base).put(`/api/decks/${d.token}`).set('x-edit-key', d.editKey).send({ deck });

  const pub = await request(base).get(`/api/decks/${d.token}/summary`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.access, 'public');
  assert.equal(pub.body.title, 'Mine');
  assert.ok(pub.body.preview.slide);
  assert.equal(pub.body.preview.slide.notes, undefined);
  assert.equal(pub.body.preview.slide.stepNotes, undefined);
  const crew = await request(base).get(`/api/decks/${d.token}/summary`).set('x-edit-key', d.editKey);
  assert.equal(crew.body.access, 'crew');

  assert.equal((await request(base).delete(`/api/decks/${d.token}`)).status, 403);
  assert.equal((await request(base).delete(`/api/decks/${d.token}`).set('x-edit-key', d.editKey)).status, 200);
  assert.equal((await request(base).get(`/api/decks/${d.token}/summary`)).status, 404);
});

test('deck model normalizes notesMode, stepNotes, element hidden and name', () => {
  const s = normalizeSlide({ notesMode: 'bogus', stepNotes: 'x', elements: [{ type: 'text', hidden: 1, name: '  Logo\u0001 ' }, { type: 'text', hidden: false, name: '' }] });
  assert.equal(s.notesMode, 'slide');
  assert.equal(s.stepNotes, null);
  assert.equal(s.elements[0].hidden, true);
  assert.equal(s.elements[0].name, 'Logo');
  assert.ok(!('hidden' in s.elements[1]) && !('name' in s.elements[1]));
  const t = normalizeSlide({ notesMode: 'steps', stepNotes: ['a', null, 3] });
  assert.equal(t.notesMode, 'steps');
  assert.deepEqual(t.stepNotes, ['a', '', '3']);
  assert.equal(normalizeSlide({ stepNotes: ['', ' '] }).stepNotes, null);
});
