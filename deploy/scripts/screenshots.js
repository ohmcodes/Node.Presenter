// Screenshot generator for the README and docs. Run with `npm run screenshots`.
//
// What it does:
//   1. Starts its own StageSync server on port 3020 with a fresh temporary data folder.
//   2. Creates a deck from the live-event demo (POST /api/decks).
//   3. Drives the screens with playwright-core (system Chrome, channel "chrome") and writes PNGs to
//      docs/screenshots/. Crew actions (preview, take, overlay) go through socket.io-client, so the
//      captured state is the same one a real crew member would see.
//   4. Stops the server (always, even on error) and removes the temporary data folder.
//
// Requirements: Google Chrome installed. playwright-core is a devDependency; no browser download is needed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const PORT = 3020;
const BASE = `http://localhost:${PORT}`;
const DEMO = 'demo:live-event-demo';
const SETTLE_MS = 1800; // time for entrance animations and transitions to finish before a capture

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${BASE}/healthz`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`Server did not answer /healthz within ${timeoutMs} ms`);
}

function stopServer(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}

// One crew socket for the actions the screenshots need.
function crewSocket(token, editKey) {
  const sock = io(BASE, { transports: ['websocket'], reconnection: false, forceNew: true });
  const emit = (event, payload = {}) => new Promise((resolve) => sock.emit(event, payload, resolve));
  const ready = new Promise((resolve, reject) => {
    sock.on('connect', resolve);
    sock.on('connect_error', reject);
  });
  return { sock, ready, emit };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-screenshots-'));
  let server = null;
  let browser = null;
  let crew = null;
  const serverLog = [];

  try {
    server = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', PUBLIC_URL: BASE, DATA_DIR: dataDir, LOG_LEVEL: 'warn' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (d) => serverLog.push(String(d)));
    server.stderr.on('data', (d) => serverLog.push(String(d)));
    await waitForHealth();

    // 2. The deck.
    const created = await fetch(`${BASE}/api/decks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ template: DEMO }),
    }).then((r) => {
      if (!r.ok) throw new Error(`POST /api/decks failed: ${r.status}`);
      return r.json();
    });
    const { token, editKey, pin } = created;
    const deck = await fetch(`${BASE}/api/decks/${token}`, { headers: { 'x-edit-key': editKey } }).then((r) => r.json());
    const slides = deck.deck.slides.filter((s) => !s.hidden);
    const takeSlide = slides[Math.min(1, slides.length - 1)];

    // 3. Browser.
    browser = await chromium.launch({ channel: 'chrome' });
    const desktop = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' };
    // opts.settle: wait longer for slow entrance animations. opts.hideHint: drop the projector's
    // "press F for fullscreen" card, which stays up until fullscreen is entered.
    const shot = async (page, name, opts = {}) => {
      await sleep(opts.settle ?? SETTLE_MS);
      if (opts.hideHint) await page.evaluate(() => document.getElementById('hint')?.classList.add('hidden'));
      await page.screenshot({ path: path.join(OUT, name), type: 'png' });
      console.log(`  wrote docs/screenshots/${name}`);
    };
    const open = async (ctx, url, waitFor) => {
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      // Socket.IO keeps a connection open, so networkidle may never come. A short cap is enough.
      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
      if (waitFor) await page.waitForSelector(waitFor, { timeout: 15000 }).catch(() => {});
      return page;
    };

    // Landing and gallery (no key needed).
    const pub = await browser.newContext(desktop);
    let page = await open(pub, `${BASE}/`, '#templates > *:not(.muted)');
    await shot(page, 'landing.png');
    await page.evaluate(() => document.getElementById('gallery')?.scrollIntoView({ block: 'start' }));
    await shot(page, 'landing-templates.png');
    await page.close();

    // Editor in edit mode (crew key via the page route, which moves it into a cookie).
    const crewCtx = await browser.newContext(desktop);
    page = await open(crewCtx, `${BASE}/${token}/editor?k=${editKey}`, '.tab-pane .slide, #tab-slides *');
    await shot(page, 'editor.png');

    // Crew stages the slide and takes it. Then the studio tab shows Preview and Program.
    crew = crewSocket(token, editKey);
    await crew.ready;
    await crew.emit('join', { token, role: 'editor', key: editKey });
    await crew.emit('studio:preview', { slideId: takeSlide.id });
    await crew.emit('studio:take', {});
    await crew.emit('overlay:set', {
      name: 'lowerThird',
      data: { visible: true, title: 'Maya Chen', subtitle: 'Head of Product, Northwind' },
    });
    await sleep(800);

    await page.click('[data-mode="studio"]').catch(() => {});
    await shot(page, 'studio.png');
    await crewCtx.close();

    // Presenter console with the PIN, and the overlay mirrored on the console.
    const presenterCtx = await browser.newContext(desktop);
    page = await open(presenterCtx, `${BASE}/${token}/presenter?pin=${pin}`, '#presenter, .presenter, body');
    await shot(page, 'presenter.png');
    await presenterCtx.close();

    // Projector output, crew monitor and help (public, no key).
    page = await open(pub, `${BASE}/${token}/live`);
    await shot(page, 'live.png', { settle: 4000, hideHint: true });
    await page.close();

    page = await open(pub, `${BASE}/${token}/view`);
    await shot(page, 'view.png', { settle: 4000, hideHint: true });
    await page.close();

    page = await open(pub, `${BASE}/help`);
    await shot(page, 'help.png');
    await page.close();

    // Phone-sized presenter console.
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'dark' });
    page = await open(phoneCtx, `${BASE}/${token}/presenter?pin=${pin}`, 'body');
    await shot(page, 'presenter-mobile.png');
    await phoneCtx.close();
    await pub.close();

    console.log(`Screenshots written to ${path.relative(ROOT, OUT)}`);
  } catch (err) {
    console.error(err);
    if (serverLog.length) console.error('--- server output ---\n' + serverLog.join(''));
    process.exitCode = 1;
  } finally {
    try { crew?.sock.close(); } catch { /* ignore */ }
    if (browser) await browser.close().catch(() => {});
    stopServer(server);
    await sleep(500);
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* locked files: leave the temp folder */ }
  }
}

main();
