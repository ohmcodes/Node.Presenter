// Import / export integration tests (node:test + supertest).
// DATA_DIR must point at a temp folder before any app module loads (config reads it at import).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-io-test-'));
process.env.DATA_DIR = DATA;
process.env.NODE_ENV = 'test'; // no per-IP create rate limit

const { createServer } = await import('../libs/app.js');
const { default: request } = await import('supertest');
const { default: PptxGenJS } = await import('pptxgenjs');
const { default: JSZip } = await import('jszip');
const { findSoffice, convert } = await import('../functions/importers/soffice.js');

let app; let httpServer; let io;

// Solid-colour PNG built by hand (no image deps).
function makePng(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Minimal one-page PDF with a line of text (valid xref offsets).
function makePdf(lines) {
  const content = `BT /F1 24 Tf 72 720 Td ${lines.map((l, i) => `${i ? '0 -30 Td ' : ''}(${l}) Tj`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

async function buildSamplePptx() {
  const png = makePng(64, 32, [255, 64, 0]);
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_16x9';
  p.title = 'Sample Deck';
  let s = p.addSlide();
  s.background = { color: '102030' };
  s.addText('Hello StageSync', { x: 0.5, y: 1, w: 9, h: 1.2, fontSize: 44, bold: true, color: 'FF0000', align: 'center' });
  s.addText([{ text: 'First point', options: { bullet: true, breakLine: true } }, { text: 'Second point', options: { bullet: true } }], { x: 1, y: 2.6, w: 8, h: 2, fontSize: 24 });
  s = p.addSlide();
  s.addShape('ellipse', { x: 0.5, y: 0.5, w: 3, h: 2, fill: { color: '00AA55' }, line: { color: '000000', width: 2 } });
  s.addImage({ data: `image/png;base64,${png.toString('base64')}`, x: 5, y: 1, w: 4, h: 2 });
  s = p.addSlide();
  s.addText('Notes slide', { x: 1, y: 1, w: 8, h: 1, fontSize: 32 });
  s.addNotes('Remember to smile');
  return p.write({ outputType: 'nodebuffer' });
}

const authed = (req, key) => req.set('x-edit-key', key);
const getDeck = async (token, key) => (await authed(request(app).get(`/api/decks/${token}`), key).expect(200)).body.deck;
const binary = (res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); };
const download = async (token, key, format) => authed(request(app).get(`/api/decks/${token}/export/${format}`), key).buffer(true).parse(binary).expect(200);

let sample; // { token, editKey }

before(async () => {
  ({ app, httpServer, io } = await createServer({ dbFile: ':memory:' }));
  fs.mkdirSync(FIXTURES, { recursive: true });
  // Rebuild the fixture only when missing, so test runs don't dirty the committed file.
  if (!fs.existsSync(path.join(FIXTURES, 'sample.pptx'))) fs.writeFileSync(path.join(FIXTURES, 'sample.pptx'), await buildSamplePptx());
});

after(() => {
  io?.close?.();
  httpServer?.close?.();
  fs.rmSync(DATA, { recursive: true, force: true });
});

test('POST /api/import creates a deck from a pptx', async () => {
  const res = await request(app).post('/api/import').attach('file', path.join(FIXTURES, 'sample.pptx')).expect(201);
  assert.ok(res.body.token && res.body.editKey && res.body.pin && res.body.urls?.editor);
  assert.match(String(res.headers['set-cookie']), /ss_key_/);
  sample = res.body;
  const deck = await getDeck(sample.token, sample.editKey);
  assert.equal(deck.slides.length, 3);

  const s1 = deck.slides[0];
  const title = s1.elements.find((e) => e.type === 'text' && e.content.includes('Hello StageSync'));
  assert.ok(title, 'title text imported');
  assert.equal(title.style.fontWeight, 700);
  assert.equal(title.style.color.toLowerCase(), '#ff0000');
  assert.equal(title.style.align, 'center');
  assert.ok(Math.abs(title.style.fontSize - 44 * (1920 / 720)) < 2, `font size scaled (${title.style.fontSize})`);
  assert.ok(s1.elements.some((e) => /<ul><li>First point<\/li><li>Second point<\/li><\/ul>/.test(e.content)), 'bullets imported');
  assert.equal(s1.background.type, 'color');
  assert.equal(s1.background.value.toLowerCase(), '#102030');

  const s2 = deck.slides[1];
  const shape = s2.elements.find((e) => e.type === 'shape');
  assert.equal(shape.props.shape, 'ellipse');
  assert.equal(shape.style.fill.toLowerCase(), '#00aa55');
  assert.ok(Math.abs(shape.x - 96) < 1 && Math.abs(shape.w - 576) < 1, 'EMU → stage px');
  const img = s2.elements.find((e) => e.type === 'image');
  assert.match(img.props.src, new RegExp(`^/media/${sample.token}/[a-z0-9]+\\.png$`));
  const media = await request(app).get(img.props.src).expect(200);
  assert.equal(media.headers['content-type'], 'image/png');
  assert.equal(deck.media.length, 1);

  assert.equal(deck.slides[2].notes, 'Remember to smile');
});

test('import endpoints guard access and file types', async () => {
  await request(app).post(`/api/decks/${sample.token}/import`).attach('file', Buffer.from('# hi'), 'x.md').expect(403);
  const bad = await request(app).post('/api/import').attach('file', Buffer.from('nope'), 'evil.exe').expect(415);
  assert.match(bad.body.error, /Unsupported/);
  await request(app).post('/api/import').attach('file', Buffer.from('not a zip'), 'fake.pptx').expect(415);
  await request(app).post('/api/import').expect(400);
});

test('export pptx contains slides, notes, media and transitions', async () => {
  const res = await download(sample.token, sample.editKey, 'pptx');
  assert.match(res.headers['content-disposition'], /sample-deck\.pptx/);
  const zip = await JSZip.loadAsync(res.body);
  for (const n of [1, 2, 3]) assert.ok(zip.file(`ppt/slides/slide${n}.xml`), `slide${n}`);
  const s1 = await zip.file('ppt/slides/slide1.xml').async('string');
  assert.match(s1, /Hello StageSync/);
  assert.match(s1, /<p:transition/);
  assert.ok(Object.keys(zip.files).some((f) => /^ppt\/media\/.+\.png$/.test(f)), 'image embedded');
  const notes = Object.keys(zip.files).filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f));
  const texts = await Promise.all(notes.map((f) => zip.file(f).async('string')));
  assert.ok(texts.some((t) => t.includes('Remember to smile')), 'notes exported');
});

test('export json, stagesync and html player', async () => {
  const j = await download(sample.token, sample.editKey, 'json');
  assert.equal(JSON.parse(j.body.toString()).slides.length, 3);

  const ss = await download(sample.token, sample.editKey, 'stagesync');
  assert.match(ss.headers['content-disposition'], /\.stagesync/);
  const z = await JSZip.loadAsync(ss.body);
  const deck = JSON.parse(await z.file('deck.json').async('string'));
  const img = deck.slides[1].elements.find((e) => e.type === 'image');
  assert.match(img.props.src, /^media\/[a-z0-9]+\.png$/);
  assert.ok(z.file(img.props.src), 'media bundled');

  const h = await download(sample.token, sample.editKey, 'html');
  assert.match(h.headers['content-disposition'], /-player\.zip/);
  const hz = await JSZip.loadAsync(h.body);
  const html = await hz.file('index.html').async('string');
  assert.match(html, /id="ss-deck"/);
  assert.match(html, /Hello StageSync/);
  assert.ok(hz.file(img.props.src), 'player media bundled');
  assert.ok(Object.keys(hz.files).some((f) => f.startsWith('js/render/')), 'renderer copied');
  assert.ok(!/<\/script>\s*<\/script>/.test(html));

  await authed(request(app).get(`/api/decks/${sample.token}/export/pdf`), sample.editKey).expect(400);
  await request(app).get(`/api/decks/${sample.token}/export/pptx`).expect(403);
});

test('stagesync round-trip keeps slides and remaps media', async () => {
  const ss = await download(sample.token, sample.editKey, 'stagesync');
  const res = await request(app).post('/api/import').attach('file', ss.body, 'copy.stagesync').expect(201);
  const deck = await getDeck(res.body.token, res.body.editKey);
  const orig = await getDeck(sample.token, sample.editKey);
  assert.equal(deck.slides.length, orig.slides.length);
  assert.equal(deck.slides[2].notes, 'Remember to smile');
  const img = deck.slides[1].elements.find((e) => e.type === 'image');
  assert.match(img.props.src, new RegExp(`^/media/${res.body.token}/`));
  await request(app).get(img.props.src).expect(200);
  assert.equal(deck.media.length, 1);

  // Raw JSON import too.
  const j = await download(sample.token, sample.editKey, 'json');
  const r2 = await request(app).post('/api/import').attach('file', j.body, 'deck.json').expect(201);
  assert.equal((await getDeck(r2.body.token, r2.body.editKey)).slides.length, 3);
});

test('markdown import appends / replaces slides', async () => {
  const md = '# Deck Title\n\nIntro paragraph with **bold**\n\n---\n\n## Agenda\n- One\n- Two\n![logo](https://example.com/logo.png)\nNote: say hello\nand wave\n\n---\n\n# The End\n';
  const created = (await request(app).post('/api/decks').send({ title: 'MD' }).expect(201)).body;
  const res = await authed(request(app).post(`/api/decks/${created.token}/import`), created.editKey)
    .field('mode', 'replace').attach('file', Buffer.from(md), 'talk.md').expect(200);
  assert.equal(res.body.added, 3);
  const deck = await getDeck(created.token, created.editKey);
  assert.equal(deck.slides.length, 3);
  assert.equal(deck.slides[1].title, 'Agenda');
  assert.equal(deck.slides[1].notes, 'say hello\nand wave');
  assert.ok(deck.slides[1].elements.some((e) => e.content.includes('<ul><li>One</li><li>Two</li></ul>')));
  assert.ok(deck.slides[1].elements.some((e) => e.type === 'image' && e.props.src === 'https://example.com/logo.png'));
  assert.ok(deck.slides[0].elements.some((e) => e.content.includes('<b>bold</b>')));

  await authed(request(app).post(`/api/decks/${created.token}/import`), created.editKey)
    .field('mode', 'append').attach('file', Buffer.from('# Extra'), 'more.md').expect(200);
  assert.equal((await getDeck(created.token, created.editKey)).slides.length, 4);
});

test('import-images appends one slide per image (multipart and JSON)', async () => {
  const created = (await request(app).post('/api/decks').send({ title: 'PDF pages' }).expect(201)).body;
  const png = makePng(40, 20, [0, 0, 255]);
  const res = await authed(request(app).post(`/api/decks/${created.token}/import-images`), created.editKey)
    .field('mode', 'replace').field('notes', JSON.stringify(['page one', 'page two']))
    .attach('files', png, 'page-1.png').attach('files', png, 'page-2.png').expect(200);
  assert.equal(res.body.added, 2);
  let deck = await getDeck(created.token, created.editKey);
  assert.equal(deck.slides.length, 2);
  assert.equal(deck.slides[0].notes, 'page one');
  assert.equal(deck.slides[0].elements[0].w, 1920);

  await authed(request(app).post(`/api/decks/${created.token}/import-images`), created.editKey)
    .send({ images: [{ name: 'p3.png', dataUrl: `data:image/png;base64,${png.toString('base64')}` }] }).expect(200);
  deck = await getDeck(created.token, created.editKey);
  assert.equal(deck.slides.length, 3);

  await authed(request(app).post(`/api/decks/${created.token}/import-images`), created.editKey)
    .attach('files', Buffer.from('<html>'), 'fake.png').expect(415);
});

test('plain image and PDF (text fallback) imports via /api/import', async () => {
  const img = await request(app).post('/api/import').attach('file', makePng(10, 10, [9, 9, 9]), 'photo.png').expect(201);
  const d1 = await getDeck(img.body.token, img.body.editKey);
  assert.equal(d1.slides.length, 1);
  assert.equal(d1.slides[0].elements[0].type, 'image');

  const pdf = await request(app).post('/api/import').attach('file', makePdf(['Quarterly Report', 'Revenue is up']), 'report.pdf').expect(201);
  const d2 = await getDeck(pdf.body.token, pdf.body.editKey);
  assert.equal(d2.slides.length, 1);
  assert.equal(d2.slides[0].title, 'Quarterly Report');
  assert.ok(d2.slides[0].elements.some((e) => e.content.includes('Revenue is up')));
});

test('LibreOffice conversions (odp export, odp + ppt import)', { skip: !findSoffice() && 'soffice not installed', timeout: 240000 }, async () => {
  const odp = await download(sample.token, sample.editKey, 'odp');
  const z = await JSZip.loadAsync(odp.body);
  assert.ok(z.file('content.xml'), 'odp has content.xml');

  // Native ODP importer on LibreOffice's output.
  const r1 = await request(app).post('/api/import').attach('file', odp.body, 'sample.odp').expect(201);
  const d1 = await getDeck(r1.body.token, r1.body.editKey);
  assert.equal(d1.slides.length, 3);
  assert.ok(JSON.stringify(d1.slides[0]).includes('Hello StageSync'));
  assert.equal(d1.slides[2].notes, 'Remember to smile');

  // Legacy .ppt goes through soffice → pptx → native importer.
  const ppt = await convert(fs.readFileSync(path.join(FIXTURES, 'sample.pptx')), 'pptx', 'ppt');
  const r2 = await request(app).post('/api/import').attach('file', ppt, 'legacy.ppt').expect(201);
  const d2 = await getDeck(r2.body.token, r2.body.editKey);
  assert.equal(d2.slides.length, 3);
  assert.ok(JSON.stringify(d2.slides[0]).includes('Hello StageSync'));
  assert.ok(r2.body.warnings.some((w) => /LibreOffice/.test(w)));
});
