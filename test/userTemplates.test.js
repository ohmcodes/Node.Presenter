// User templates, blank template and the share kit (REST).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-utpl-'));
process.env.DATA_DIR = tmp;
process.env.NODE_ENV = 'test';

const { createServer } = await import('../libs/app.js');
const { closeDb } = await import('../libs/db.js');
const { cleanText, cleanCategory } = await import('../functions/userTemplates.js');
const { default: request } = await import('supertest');

let server; let base; let deck; let other;

before(async () => {
  const s = await createServer({ dbFile: ':memory:' });
  server = s.httpServer;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  deck = (await request(base).post('/api/decks').send({ title: 'Source deck' })).body;
  other = (await request(base).post('/api/decks').send({ title: 'Other deck' })).body;
  // Give the source deck notes and a second slide.
  const d = (await request(base).get(`/api/decks/${deck.token}`).set('x-edit-key', deck.editKey)).body.deck;
  d.slides[0].notes = 'keep these notes';
  d.slides.push({ id: 's2', title: 'Two', elements: [{ id: 'img', type: 'image', props: { src: `/media/${deck.token}/a.png` } }] });
  await request(base).put(`/api/decks/${deck.token}`).set('x-edit-key', deck.editKey).send({ deck: d });
});

after(async () => {
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('sanitizers', () => {
  assert.equal(cleanText('  <b>Hi</b>\u0000 there\n\n', 80), 'Hi there');
  assert.equal(cleanText('x'.repeat(200), 80).length, 80);
  assert.equal(cleanCategory('tech'), 'Tech');
  assert.equal(cleanCategory('nope'), 'Other');
});

test('catalogue lists blank + demo categories', async () => {
  const r = await request(base).get('/api/templates');
  assert.equal(r.body.blank.id, 'blank');
  assert.ok(r.body.demos.every((d) => typeof d.category === 'string' && d.category));
});

test('blank template creates one empty slide', async () => {
  const r = await request(base).post('/api/decks').send({ template: 'blank', title: 'Empty' });
  const d = (await request(base).get(`/api/decks/${r.body.token}`).set('x-edit-key', r.body.editKey)).body.deck;
  assert.equal(d.slides.length, 1);
  assert.equal(d.slides[0].elements.length, 0);
  assert.equal(d.tempSlides.length, 0);
  assert.equal(d.title, 'Empty');
});

test('save as template needs crew', async () => {
  const r = await request(base).post(`/api/decks/${deck.token}/templates`).send({ name: 'Nope' });
  assert.equal(r.status, 403);
  const p = await request(base).post(`/api/decks/${deck.token}/templates`).set('x-pin', deck.pin).send({ name: 'Nope' });
  assert.equal(p.status, 403);
  const n = await request(base).post(`/api/decks/${deck.token}/templates`).set('x-edit-key', deck.editKey).send({ name: '  ' });
  assert.equal(n.status, 400);
});

let pub; let priv;
test('save public + private-link templates', async () => {
  const a = await request(base).post(`/api/decks/${deck.token}/templates`).set('x-edit-key', deck.editKey)
    .send({ name: '<script>Quarterly</script> review', category: 'business', description: 'Q review deck', author: 'Ann', public: true });
  assert.equal(a.status, 201);
  assert.equal(a.body.name, 'Quarterly review');
  assert.equal(a.body.category, 'Business');
  assert.equal(a.body.isPublic, true);
  assert.equal(a.body.slides, 2);
  assert.match(a.body.deleteKey, /^[A-Za-z0-9]{24}$/);
  assert.equal(a.body.shareUrl, `/?template=${a.body.id}`);
  pub = a.body;
  const b = await request(base).post(`/api/decks/${deck.token}/templates`).set('x-edit-key', deck.editKey).send({ name: 'Secret one', category: 'Tech' });
  assert.equal(b.status, 201);
  assert.equal(b.body.isPublic, false);
  priv = b.body;
  const mine = await request(base).get(`/api/decks/${deck.token}/templates`).set('x-edit-key', deck.editKey);
  assert.equal(mine.body.items.length, 2);
  assert.ok(!('deleteKey' in mine.body.items[0]));
});

test('community lists public only, with search, category and paging', async () => {
  const all = await request(base).get('/api/templates/community');
  assert.equal(all.body.total, 1);
  assert.equal(all.body.items[0].id, pub.id);
  assert.ok(all.body.items[0].preview.slide);
  assert.ok(!('deck' in all.body.items[0]));
  assert.equal((await request(base).get('/api/templates/community?q=quarterly')).body.total, 1);
  assert.equal((await request(base).get('/api/templates/community?q=zzz')).body.total, 0);
  assert.equal((await request(base).get('/api/templates/community?q=%25')).body.total, 0);
  assert.equal((await request(base).get('/api/templates/community?category=Business')).body.total, 1);
  assert.equal((await request(base).get('/api/templates/community?category=Tech')).body.total, 0);
  const pg = await request(base).get('/api/templates/community?page=2&limit=1');
  assert.equal(pg.body.items.length, 0);
  assert.equal(pg.body.pages, 1);
});

test('share link returns a private template with notes and media urls', async () => {
  const r = await request(base).get(`/api/templates/user/${priv.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.deck.slides[0].notes, 'keep these notes');
  assert.equal(r.body.deck.slides[1].elements[0].props.src, `/media/${deck.token}/a.png`);
  assert.equal((await request(base).get('/api/templates/user/doesnotexist')).status, 404);
  assert.equal((await request(base).get('/api/templates/user/..%2Fx')).status, 404);
});

test('create a deck from user:<id>', async () => {
  const r = await request(base).post('/api/decks').send({ template: `user:${pub.id}`, title: 'From template' });
  assert.equal(r.status, 201);
  const d = (await request(base).get(`/api/decks/${r.body.token}`).set('x-edit-key', r.body.editKey)).body.deck;
  assert.equal(d.title, 'From template');
  assert.equal(d.slides.length, 2);
  assert.notEqual(d.slides[1].id, 's2'); // fresh ids
  assert.equal(d.slides[0].notes, 'keep these notes');
});

test('delete: refused without credentials, allowed with delete key or owner crew', async () => {
  assert.equal((await request(base).delete(`/api/templates/user/${pub.id}`)).status, 403);
  assert.equal((await request(base).delete(`/api/templates/user/${pub.id}`).set('x-delete-key', 'wrong')).status, 403);
  assert.equal((await request(base).delete(`/api/templates/user/${pub.id}`).set('x-edit-key', other.editKey)).status, 403);
  assert.equal((await request(base).delete(`/api/templates/user/${pub.id}`).set('x-delete-key', pub.deleteKey)).status, 200);
  assert.equal((await request(base).get(`/api/templates/user/${pub.id}`)).status, 404);
  assert.equal((await request(base).delete(`/api/templates/user/${priv.id}`).set('x-edit-key', deck.editKey)).status, 200);
  assert.equal((await request(base).delete(`/api/templates/user/${priv.id}`).set('x-edit-key', deck.editKey)).status, 404);
});

test('size cap', async () => {
  const d = (await request(base).get(`/api/decks/${other.token}`).set('x-edit-key', other.editKey)).body.deck;
  d.slides[0].elements.push({ id: 'big', type: 'image', props: { src: `data:image/png;base64,${'A'.repeat(2.2 * 1024 * 1024)}` } });
  await request(base).put(`/api/decks/${other.token}`).set('x-edit-key', other.editKey).send({ deck: d });
  const r = await request(base).post(`/api/decks/${other.token}/templates`).set('x-edit-key', other.editKey).send({ name: 'Huge' });
  assert.equal(r.status, 413);
});

test('share kit: crew only, no edit key, PIN only when asked', async () => {
  assert.equal((await request(base).get(`/api/decks/${deck.token}/share-kit`)).status, 403);
  const a = await request(base).get(`/api/decks/${deck.token}/share-kit`).set('x-edit-key', deck.editKey);
  assert.deepEqual(Object.keys(a.body.urls).sort(), ['live', 'presenter', 'view']);
  assert.ok(!a.body.urls.presenter.includes('pin='));
  assert.ok(!JSON.stringify(a.body.urls).includes(deck.editKey));
  assert.match(a.body.qr.live, /^data:image\/png;base64,/);
  const b = await request(base).get(`/api/decks/${deck.token}/share-kit?pin=1`).set('x-edit-key', deck.editKey);
  assert.ok(b.body.urls.presenter.endsWith(`?pin=${deck.pin}`));
});
