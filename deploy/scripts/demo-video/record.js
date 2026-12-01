#!/usr/bin/env node
// StageSync demo-video recorder.
//
//   npm run demo:video            (or: node deploy/scripts/demo-video/record.js [--keep-frames] [--headed])
//
// 1. Starts its own StageSync server (PORT 3019, DATA_DIR = a fresh temp folder): never touches real data or port 3018.
// 2. Creates a demo deck from a template (REST), adds a few click animations so NEXT has something to show.
// 3. Opens a 1920×1080 "director" page (stage.html) with the four screens side by side in iframes,
//    a label bar per screen and a caption bar at the bottom.
// 4. Plays the scripted show in steps.js: real clicks in the real UI (with a glowing highlight and a fake
//    cursor so viewers can follow), a socket.io connection for the few things that have no button.
// 5. Captures the page with the Chrome DevTools screencast (sharp JPEG frames with timestamps) and encodes
//    out/stagesync-demo.mp4 (H.264, yuv420p, 1080p30, faststart) + out/stagesync-demo.srt, plus a 15 s
//    GIF preview at docs/media/demo-preview.gif.
//
// Needs: Google Chrome installed (Playwright drives it; no Playwright browser download) and ffmpeg on PATH.
// Steps that can't find their buttons (the UI keeps evolving) are skipped with a warning, not fatal.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';
import { STEPS, INTRO_CARD, OUTRO_CARD, GIF_FROM_STEP, GIF_SECONDS } from './steps.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(HERE, 'out');
const GIF_OUT = path.join(ROOT, 'docs', 'media', 'demo-preview.gif');
const PORT = Number(process.env.DEMO_PORT || 3019);
const ORIGIN = `http://localhost:${PORT}`;          // Editor + Presenter (cookies live on this host)
const PUBLIC_ORIGIN = `http://127.0.0.1:${PORT}`;   // Live + View: another host = no cookies = public audience
const TEMPLATE = process.env.DEMO_TEMPLATE || 'demo:live-event-demo';
const args = new Set(process.argv.slice(2));
const HEADED = args.has('--headed');
const KEEP_FRAMES = args.has('--keep-frames');
const PROBE = args.has('--probe'); // load the four screens, save a screenshot, print console errors, stop
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[demo]', ...a);
const warnings = [];
const warn = (msg) => { warnings.push(msg); console.warn('[demo] WARN', msg); };

// ---------------------------------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------------------------------
async function startServer(dataDir, logFile) {
  const out = fs.openSync(logFile, 'w');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, HOST: '0.0.0.0', PUBLIC_URL: ORIGIN, LOG_LEVEL: 'warn', DECK_TTL_DAYS: '0', RATE_LIMIT_CREATE_PER_HOUR: '0',
      // The demo's "stranger" socket sends X-Forwarded-For so a crew Block hits its fake address, not 127.0.0.1
      // (which every real screen in the demo shares). Browsers send no such header, so they are unaffected.
      TRUST_PROXY: '1' },
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  child.on('exit', (code) => { if (code && !stopping) console.error(`[demo] server exited with ${code}; see ${logFile}`); });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${ORIGIN}/healthz`); if (r.ok) return child; } catch { /* not up yet */ }
    if (child.exitCode != null) break;
    await sleep(200);
  }
  killServer(child);
  throw new Error(`StageSync did not start on port ${PORT} (is it in use?). Log: ${logFile}`);
}
let stopping = false;
function killServer(child) {
  if (!child || child.exitCode != null) return;
  stopping = true;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

async function api(method, url, body, headers = {}) {
  const r = await fetch(`${ORIGIN}${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${j.error || ''}`);
  return j;
}

// Pick the template: the preferred one if it exists, else any demo that has temp slides.
async function pickTemplate() {
  const t = await api('GET', '/api/templates');
  const demos = t.demos || [];
  if (demos.some((d) => d.id === TEMPLATE)) return TEMPLATE;
  const alt = demos.find((d) => /live|event|conference/i.test(d.id)) || demos[0];
  warn(`template ${TEMPLATE} not found, using ${alt?.id || 'blank'}`);
  return alt?.id || 'blank';
}

// Click-step animations so the presenter's NEXT has builds to show. Only added when the deck has none.
const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
function addBuilds(deck) {
  const clicks = (s) => (s.elements || []).reduce((n, e) => n + (e.animations || []).filter((a) => a.trigger === 'click').length, 0);
  const vis = deck.slides.filter((s) => !s.hidden);
  if (vis.some((s) => clicks(s) > 0)) return null;
  // The third visible slide gets two click builds on its two largest texts after the first.
  const s = vis[2] || vis[vis.length - 1];
  const texts = (s.elements || []).filter((e) => e.type === 'text' && plain(e.content)).sort((a, b) => (b.style?.fontSize || 0) - (a.style?.fontSize || 0));
  // Click 1: the biggest text. Click 2: the lowest other text on the slide (usually the subtitle).
  const first = texts[0];
  const second = texts.slice(1).sort((a, b) => (b.y || 0) - (a.y || 0))[0];
  if (first) first.animations = [{ id: 'demo-a1', kind: 'entrance', effect: 'zoom', trigger: 'click', delay: 0, duration: 800, path: null, order: 0 }];
  if (second) second.animations = [{ id: 'demo-a2', kind: 'entrance', effect: 'fly-up', trigger: 'click', delay: 0, duration: 700, path: null, order: 1 }];
  // The slide after it gets one build on its lowest text (the bullets), for the Auto-follow step.
  const s2 = vis[vis.indexOf(s) + 1];
  const t2 = (s2?.elements || []).filter((e) => e.type === 'text' && plain(e.content));
  const low = t2.sort((a, b) => (b.y || 0) - (a.y || 0))[0];
  if (low && t2.length > 1) low.animations = [{ id: 'demo-a3', kind: 'entrance', effect: 'fly-up', trigger: 'click', delay: 0, duration: 700, path: null, order: 0 }];
  return s.id;
}

// Per-step speaker notes (Slide.notesMode 'steps') for the build slide, when the deck has none.
const STEP_NOTES = [
  'Welcome the speaker. Wait for the applause.',
  'Say her name slowly: <b>Dr. Ada Example</b>.',
  'Read the talk title, then hand over the clicker.',
];

// ---------------------------------------------------------------------------------------------------
// Screencast (CDP): sharp JPEG frames with timestamps → concat list → ffmpeg.
// ---------------------------------------------------------------------------------------------------
async function startScreencast(page, dir) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  let n = 0;
  const writes = [];
  cdp.on('Page.screencastFrame', (f) => {
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    const file = path.join(dir, `f${String(++n).padStart(6, '0')}.jpg`);
    const t = f.metadata?.timestamp || Date.now() / 1000;
    frames.push({ file, t });
    writes.push(fs.promises.writeFile(file, Buffer.from(f.data, 'base64')));
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  return {
    frames,
    async stop() { await cdp.send('Page.stopScreencast').catch(() => {}); await Promise.all(writes); },
  };
}

function ffmpeg(argv, label) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...argv], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${label})`);
}

function encode(frames, t0, tEnd, workDir, mp4) {
  const lines = [];
  const list = frames.filter((f) => f.t >= t0 - 0.05).sort((a, b) => a.t - b.t);
  if (!list.length) throw new Error('no frames captured');
  for (let i = 0; i < list.length; i++) {
    const next = i + 1 < list.length ? list[i + 1].t : tEnd;
    const start = i === 0 ? t0 : list[i].t;
    const dur = Math.max(0.001, next - start);
    lines.push(`file '${list[i].file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`, `duration ${dur.toFixed(4)}`);
  }
  lines.push(`file '${list[list.length - 1].file.replace(/\\/g, '/')}'`); // concat demuxer: repeat the last file
  const listFile = path.join(workDir, 'frames.txt');
  fs.writeFileSync(listFile, lines.join('\n'));
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile,
    '-vf', 'fps=30,scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'stillimage', '-profile:v', 'high', '-r', '30',
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', mp4], 'encode mp4');
}

function makeGif(mp4, from, seconds, gif) {
  fs.mkdirSync(path.dirname(gif), { recursive: true });
  ffmpeg(['-ss', from.toFixed(2), '-t', String(seconds), '-i', mp4,
    '-vf', 'fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    '-loop', '0', gif], 'gif');
}

const srtTime = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// ---------------------------------------------------------------------------------------------------
// Director: helpers the steps use (see steps.js for the API).
// ---------------------------------------------------------------------------------------------------
class SkipStep extends Error {}

const extras = []; // stranger sockets, closed at the end

function makeDirector(page, { token, editKey, pin, crew, tiles }) {
  const cues = [];     // { t, text } subtitles; each cue lasts until the next one
  let curStep = null;
  let promptAnswer = null;
  let confirmNext = false;  // d.click(…, { confirm: true }) accepts the confirm() that click opens
  page.on('dialog', async (d) => {
    try {
      if (d.type() === 'prompt' && promptAnswer != null) await d.accept(String(promptAnswer));
      else if (d.type() === 'confirm' && confirmNext) await d.accept();
      else await d.dismiss();
    } catch { /* gone */ }
    promptAnswer = null;
    confirmNext = false;
  });

  const fl = (tile) => page.frameLocator(`#f-${tile}`);
  const loc = (tile, target) => (typeof target === 'string' ? fl(tile).locator(target) : target(fl(tile))).first();
  const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  const d = {
    token, editKey, pin, origin: ORIGIN, publicOrigin: PUBLIC_ORIGIN,
    SkipStep,
    wait: (ms) => sleep(ms),
    warn: (msg) => warn(`[${curStep?.id || '-'}] ${msg}`),
    skip: (msg) => { throw new SkipStep(msg); },

    // ----- director page -----
    focus: (ids) => page.evaluate((x) => window.demo.focus(x), ids || []),
    caption(n, of, title, body) {
      cues.push({ t: Date.now() / 1000, text: `${stripHtml(title)}\n${stripHtml(body)}`.trim() });
      return page.evaluate(([a, b, c, e]) => window.demo.caption(a, b, c, e), [n, of, title, body]);
    },
    // Replace the caption body mid-step (also a new subtitle cue).
    say(body) {
      cues.push({ t: Date.now() / 1000, text: `${stripHtml(curStep?.title || '')}\n${stripHtml(body)}`.trim() });
      return page.evaluate((b) => { document.getElementById('capB').innerHTML = b; const c = document.getElementById('cap'); c.classList.remove('swap'); void c.offsetWidth; c.classList.add('swap'); }, body);
    },
    card(html, subtitle) { if (html) cues.push({ t: Date.now() / 1000, text: subtitle || '' }); return page.evaluate((h) => window.demo.card(h), html || null); },
    cursorOff: () => page.evaluate(() => window.demo.cursorOff()),

    // ----- screens -----
    locator: loc,
    frame: async (tile) => (await page.$(`#f-${tile}`))?.contentFrame(),
    async load(tile, url, readySel) {
      const t = tiles.find((x) => x.id === tile);
      await page.evaluate(([id, u]) => window.demo.load(id, u), [tile, url]);
      try { const p = new URL(url); await page.evaluate(([id, s]) => window.demo.setPath(id, s), [tile, p.pathname]); } catch { /* ignore */ }
      if (readySel || t?.ready) {
        try { await fl(tile).locator(readySel || t.ready).first().waitFor({ state: 'attached', timeout: 20000 }); }
        catch { warn(`${tile}: not ready after 20 s (${readySel || t.ready})`); }
      }
    },
    async css(tile, text) { try { const f = await d.frame(tile); await f?.addStyleTag({ content: text }); } catch (e) { warn(`${tile}: css ${e.message}`); } },
    async exists(tile, target, timeout = 2500) {
      try { await loc(tile, target).waitFor({ state: 'visible', timeout }); return true; } catch { return false; }
    },

    // Move the fake cursor to an element and make it glow (no click).
    async point(tile, target, { glowMs = 1600, timeout = 4000, required = false, optional = false } = {}) {
      const l = loc(tile, target);
      try { await l.waitFor({ state: 'visible', timeout }); } catch {
        const msg = `${tile}: not found: ${typeof target === 'string' ? target : 'locator'}`;
        if (required) throw new SkipStep(msg);
        if (!optional) d.warn(msg);
        return null;
      }
      await l.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => {});
      let box = await l.boundingBox().catch(() => null);
      const tcfg = tiles.find((x) => x.id === tile);
      if (tcfg?.domClick) {
        // Cross-process iframe scaled by CSS: map the element's rect through the iframe's position and scale.
        const r = await l.evaluate((el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }).catch(() => null);
        const fr = await page.$eval(`#f-${tile}`, (f) => { const b = f.getBoundingClientRect(); return { x: b.x, y: b.y, s: b.width / f.offsetWidth }; }).catch(() => null);
        if (r && fr) box = { x: fr.x + r.x * fr.s, y: fr.y + r.y * fr.s, width: r.width * fr.s, height: r.height * fr.s };
      }
      if (box) { const c = center(box); await page.evaluate(([x, y]) => window.demo.cursor(x, y), [c.x, c.y]); }
      await l.evaluate((el, ms) => {
        const doc = el.ownerDocument;
        if (!doc.getElementById('__demo_css')) {
          const s = doc.createElement('style');
          s.id = '__demo_css';
          s.textContent = '.__demo_glow{outline:5px solid #ffd400 !important;outline-offset:3px !important;box-shadow:0 0 0 9px rgba(255,212,0,.33),0 0 40px 14px rgba(255,212,0,.55) !important;transition:outline-color .2s,box-shadow .2s;position:relative;z-index:9999}';
          doc.head.appendChild(s);
        }
        el.classList.add('__demo_glow');
        clearTimeout(el.__demoT);
        el.__demoT = setTimeout(() => el.classList.remove('__demo_glow'), ms);
      }, glowMs).catch(() => {});
      await sleep(600);
      return { l, box };
    },
    // Point, glow, click. Returns false (and warns) when the element isn't there.
    async click(tile, target, { dbl = false, timeout = 4000, required = false, optional = false, after = 350, confirm = false } = {}) {
      const p = await d.point(tile, target, { timeout, required, optional });
      if (!p) return false;
      confirmNext = confirm;
      if (p.box) { const c = center(p.box); await page.evaluate(([x, y]) => window.demo.ripple(x, y), [c.x, c.y]); }
      // Live/View are cross-process iframes (another host) scaled by CSS: a DOM click is the reliable way in.
      const domClick = tiles.find((x) => x.id === tile)?.domClick;
      try {
        if (domClick) await p.l.evaluate((el, two) => { el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); el.click(); if (two) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }, dbl);
        else await (dbl ? p.l.dblclick({ timeout: 3000 }) : p.l.click({ timeout: 3000 }));
      }
      catch (e) {
        try { await p.l.dispatchEvent(dbl ? 'dblclick' : 'click'); }
        catch { const msg = `${tile}: click failed: ${e.message.split('\n')[0]}`; if (required) throw new SkipStep(msg); d.warn(msg); return false; }
      }
      await sleep(after);
      return true;
    },
    async select(tile, target, value, { prompt = null } = {}) {
      const p = await d.point(tile, target);
      if (!p) return false;
      promptAnswer = prompt;
      try {
        if (tiles.find((x) => x.id === tile)?.domClick) await p.l.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, String(value));
        else await p.l.selectOption(String(value), { timeout: 3000 });
        return true;
      }
      catch (e) { d.warn(`${tile}: select ${value} failed: ${e.message.split('\n')[0]}`); return false; }
    },
    // Type into an input like a person (clears it first).
    async type(tile, target, text, { delay = 55, clear = true } = {}) {
      const ok = await d.click(tile, target, { after: 150 });
      if (!ok) return false;
      const l = loc(tile, target);
      if (clear) await l.fill('').catch(() => {});
      await l.pressSequentially(text, { delay });
      return true;
    },
    async press(tile, key) { const f = await d.frame(tile); await f?.page().keyboard.press(key); },
    async typeKeys(text, delay = 70) { await page.keyboard.type(text, { delay }); },

    // A real one-finger swipe: TouchEvents dispatched on the element (the app's gesture code runs as on a
    // phone), with a finger drawn on the director page. dir = left | right | up | down.
    async swipe(tile, target, dir, { dist = 0.45 } = {}) {
      const p = await d.point(tile, target, { glowMs: 900 });
      if (!p) return false;
      const ux = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const uy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      await d.cursorOff();
      if (p.box) {
        const c = center(p.box);
        const len = (ux ? p.box.width : p.box.height) * dist;
        await page.evaluate(([x0, y0, x1, y1]) => window.demo.finger(x0, y0, x1, y1, 420), [c.x - (ux * len) / 2, c.y - (uy * len) / 2, c.x + (ux * len) / 2, c.y + (uy * len) / 2]);
      }
      const r = await p.l.evaluate(async (el, [ux, uy, dist]) => {
        const b = el.getBoundingClientRect();
        const len = (ux ? b.width : b.height) * dist;
        const x0 = b.left + b.width / 2 - (ux * len) / 2, y0 = b.top + b.height / 2 - (uy * len) / 2;
        const mk = (x, y) => new Touch({ identifier: 7, target: el, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y, radiusX: 12, radiusY: 12, force: 1 });
        const fire = (type, t, list) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, composed: true, touches: list, targetTouches: list, changedTouches: [t] }));
        let t = mk(x0, y0);
        fire('touchstart', t, [t]);
        for (let i = 1; i <= 8; i++) { await new Promise((ok) => setTimeout(ok, 45)); t = mk(x0 + (ux * len * i) / 8, y0 + (uy * len * i) / 8); fire('touchmove', t, [t]); }
        fire('touchend', t, []);
        return 'ok';
      }, [ux, uy, dist]).catch((e) => e.message);
      if (r !== 'ok') { d.warn(`${tile}: swipe failed: ${r}`); return false; }
      return true;
    },

    // Full-frame scene over the 2x2 grid (landing page, help). url = null hides it.
    async full(url, { readySel = 'body', label = '' } = {}) {
      await page.evaluate(([u, l]) => window.demo.full(u, l), [url, label]);
      if (!url) return;
      try { await fl('full').locator(readySel).first().waitFor({ state: 'visible', timeout: 15000 }); }
      catch { warn(`full: not ready (${readySel})`); }
    },

    // An extra socket (not on screen) that joins like someone else's laptop: role, credentials, name.
    // It sends X-Forwarded-For with a fake address (the demo server trusts one proxy hop), so a Block
    // refuses that address only. Returns { id, socket, rejoin() → join ack of a fresh socket } or null.
    async stranger({ role = 'presenter', name = 'Unknown laptop', ip = '203.0.113.66' } = {}) {
      const join = () => new Promise((resolve) => {
        const s = io(ORIGIN, { transports: ['websocket'], reconnection: false, extraHeaders: { 'x-forwarded-for': ip } });
        extras.push(s);
        const to = setTimeout(() => resolve({ socket: s, ack: { ok: false, error: 'timeout' } }), 8000);
        s.on('connect', () => s.emit('join', { token, role, pin, name }, (ack) => { clearTimeout(to); resolve({ socket: s, ack }); }));
        s.on('connect_error', (e) => { clearTimeout(to); resolve({ socket: s, ack: { ok: false, error: e.message } }); });
      });
      const first = await join();
      if (!first.ack?.ok) { d.warn(`stranger join refused: ${first.ack?.error}`); return null; }
      return { id: first.socket.id, socket: first.socket, rejoin: async () => (await join()).ack };
    },

    // ----- socket (crew key) for things without a button -----
    emit: (ev, payload = {}) => new Promise((res) => crew.socket.timeout(8000).emit(ev, payload, (err, ack) => res(err ? { ok: false, error: 'timeout' } : ack))),
    state: () => crew.state,
    serverNow: () => Date.now() + crew.offset,
    timerElapsed() {
      const t = crew.state?.timer;
      if (!t) return 0;
      return (t.elapsed || 0) + (t.running && t.startedAt ? d.serverNow() - t.startedAt : 0);
    },
  };
  return { d, cues, setStep: (s) => { curStep = s; } };
}

async function connectCrew(token, key) {
  const socket = io(ORIGIN, { transports: ['websocket'], reconnection: true });
  const crew = { socket, state: null, offset: 0 };
  socket.on('state', (s) => { if (!crew.state || s.version >= crew.state.version) crew.state = s; });
  await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('socket join timeout')), 10000);
    socket.on('connect', () => socket.emit('join', { token, role: 'editor', key, name: 'Stage manager' }, (ack) => {
      clearTimeout(to);
      if (!ack?.ok) return reject(new Error(`join refused: ${ack?.error || 'unknown'}`));
      crew.state = ack.state; crew.offset = (ack.serverTime || Date.now()) - Date.now();
      resolve();
    }));
  });
  return crew;
}

// ---------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------
async function main() {
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) throw new Error('ffmpeg is not on PATH');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-demo-'));
  const dataDir = path.join(work, 'stagesync-data');
  const frameDir = path.join(work, 'frames');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(frameDir, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  log(`work dir ${work}`);

  let server = null, browser = null, crew = null;
  const cleanup = () => { try { crew?.socket.close(); } catch { /* ignore */ } for (const s of extras) { try { s.close(); } catch { /* ignore */ } } killServer(server); };
  process.on('SIGINT', () => { cleanup(); process.exit(130); });
  try {
    server = await startServer(dataDir, path.join(work, 'server.log'));
    log(`server up on ${ORIGIN}`);

    // ---- deck ----
    const template = await pickTemplate();
    const created = await api('POST', '/api/decks', { template, title: 'Future Stage Conf 2026' });
    const { token, editKey, pin } = created;
    const H = { 'x-edit-key': editKey };
    const { deck } = await api('GET', `/api/decks/${token}`, null, H);
    const built = addBuilds(deck);
    if (built) await api('PUT', `/api/decks/${token}`, { deck }, H);
    log(`deck ${token} from ${template}${built ? ' (+ click builds)' : ''}, pin ${pin}`);

    crew = await connectCrew(token, editKey);
    // Step notes on the build slide (through deck:slide, like the editor's notes panel) if no slide has any.
    const hasStepNotes = deck.slides.some((s) => s.notesMode === 'steps' && Array.isArray(s.stepNotes) && s.stepNotes.length);
    const noteSlide = deck.slides.find((s) => s.id === built) || deck.slides.filter((s) => !s.hidden)[2];
    if (!hasStepNotes && noteSlide) {
      const r = await new Promise((res) => crew.socket.timeout(8000).emit('deck:slide', { slide: { ...noteSlide, notesMode: 'steps', stepNotes: STEP_NOTES } }, (err, a) => res(err ? { ok: false } : a)));
      if (!r?.ok) warn(`step notes not set: ${r?.error || 'timeout'}`);
    }
    await new Promise((r) => crew.socket.emit('studio:set', { key: 'onAir', value: true }, r));

    // ---- browser ----
    browser = await chromium.launch({
      executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
      channel: fs.existsSync(CHROME) ? undefined : 'chrome',
      headless: !HEADED,
      args: ['--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none',
        // Live/View are framed from 127.0.0.1 inside a localhost page; Chrome's Local Network Access checks would block their socket.
        '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'],
    });
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'no-preference' });
    // The public screens are framed from another host: drop their frame-blocking headers (demo only).
    await context.route(`${PUBLIC_ORIGIN}/**`, async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      try {
        const resp = await route.fetch();
        const headers = { ...resp.headers() };
        delete headers['x-frame-options'];
        if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace(/frame-ancestors[^;]*;?/i, '');
        await route.fulfill({ response: resp, headers });
      } catch { await route.continue().catch(() => {}); }
    });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || PROBE) console.log('[page]', m.type(), m.text().slice(0, 300)); });
    page.on('pageerror', (e) => console.log('[page] error', e.message));
    const html = fs.readFileSync(path.join(HERE, 'stage.html'), 'utf8');
    const TILES = [
      { id: 'editor', n: 1, name: 'EDITOR + STUDIO', who: 'back crew · laptop', scale: 0.62, ready: '#deck-title' },
      { id: 'presenter', n: 2, name: 'PRESENTER', who: "speaker's laptop / tablet", scale: 0.72, ready: '#counter' },
      { id: 'live', n: 3, name: 'LIVE', who: 'projector / TV · what the audience sees', scale: 0.72, ready: '#stage', domClick: true },
      { id: 'view', n: 4, name: 'VIEW', who: 'crew monitor · follows Preview', scale: 0.72, ready: '#stage', domClick: true },
    ];
    const stageHtml = html.replace('<script>', `<script>window.DEMO = ${JSON.stringify({ tiles: TILES.map((t) => ({ ...t, path: '' })) })};</script>\n<script>`);
    await page.route(`${ORIGIN}/__demo/stage`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: stageHtml }));
    await page.goto(`${ORIGIN}/__demo/stage`);

    const { d, cues, setStep } = makeDirector(page, { token, editKey, pin, crew, tiles: TILES });
    await d.card(INTRO_CARD);

    // Load the four screens behind the title card.
    await Promise.all([
      d.load('editor', `${ORIGIN}/${token}/editor?k=${encodeURIComponent(editKey)}`),
      d.load('presenter', `${ORIGIN}/${token}/presenter?pin=${encodeURIComponent(pin)}`),
      d.load('live', `${PUBLIC_ORIGIN}/${token}/live`),
      d.load('view', `${PUBLIC_ORIGIN}/${token}/view`),
    ]);
    // Wait until each screen has actually joined and drawn.
    const ready = async (tile, fn, what) => { try { const f = await d.frame(tile); await f.waitForFunction(fn, null, { timeout: 20000 }); } catch { warn(`${tile}: ${what} not seen`); } };
    await Promise.all([
      ready('editor', () => !document.getElementById('boot') && document.querySelectorAll('.slide-item').length > 0, 'slide list'),
      ready('presenter', () => /\d/.test(document.getElementById('counter')?.textContent || '') && document.getElementById('pinScreen')?.classList.contains('hidden'), 'presenter join'),
      ready('live', () => document.querySelector('#stage .ss-el, #stage [class*="ss-"]'), 'live render'),
      ready('view', () => document.querySelector('#stage .ss-el, #stage [class*="ss-"]'), 'view render'),
    ]);
    // Projector screens show a "click for fullscreen" hint until clicked; a real projector would be fullscreen.
    for (const t of ['live', 'view']) await d.css(t, '#hint{display:none !important}');
    await sleep(2500); // fonts, backgrounds, first transitions
    if (PROBE) {
      await d.card(null); await sleep(1200);
      await page.screenshot({ path: path.join(OUT, 'probe.png') });
      for (const t of TILES) { const f = await d.frame(t.id); log(t.id, f?.url(), await f?.evaluate(() => ({ stage: document.getElementById('stage')?.innerHTML.length, body: document.body.innerText.slice(0, 120) })).catch((e) => e.message)); }
      log('probe saved to out/probe.png');
      return;
    }

    // ---- record ----
    const cast = await startScreencast(page, frameDir);
    await sleep(300);
    const t0 = Date.now() / 1000;
    cues.length = 0;
    cues.push({ t: t0, text: 'StageSync: one live show, four screens, always in sync.' });
    await sleep(6500);
    await d.card(null);
    await sleep(900);

    const stepTimes = {};
    const skipped = [];
    const total = STEPS.length;
    for (let i = 0; i < total; i++) {
      const s = STEPS[i];
      setStep(s);
      const start = Date.now();
      stepTimes[s.id] = start / 1000 - t0;
      log(`step ${i + 1}/${total} ${s.id}`);
      await d.focus(s.tiles);
      await d.caption(i + 1, total, s.title, s.body);
      const warnBefore = warnings.length;
      try {
        await s.run(d);
      } catch (e) {
        const why = e instanceof SkipStep ? e.message : `error: ${e.message.split('\n')[0]}`;
        skipped.push({ id: s.id, why });
        warn(`step ${s.id} skipped: ${why}`);
      }
      if (warnings.length > warnBefore && !skipped.find((x) => x.id === s.id)) skipped.push({ id: s.id, why: `partial: ${warnings.slice(warnBefore).join('; ')}`, partial: true });
      await d.cursorOff();
      const left = (s.min || 4) * 1000 - (Date.now() - start);
      if (left > 0) await sleep(left);
    }
    await d.focus([]);
    await d.card(OUTRO_CARD, 'StageSync · stagesync.ohmcodes.com · © 2026 ohmcodes.com');
    await sleep(6000);
    const tEnd = Date.now() / 1000;
    await cast.stop();
    log(`captured ${cast.frames.length} frames over ${(tEnd - t0).toFixed(1)} s`);

    // ---- encode ----
    const mp4 = path.join(OUT, 'stagesync-demo.mp4');
    const srt = path.join(OUT, 'stagesync-demo.srt');
    encode(cast.frames, t0, tEnd, work, mp4);
    // A cue replaced within 0.4 s (a step title followed at once by d.say) is dropped.
    const kept = cues.filter((c, i) => !(i + 1 < cues.length && cues[i + 1].t - c.t < 0.4));
    cues.length = 0; cues.push(...kept);
    const srtText = cues.map((c, i) => {
      const a = c.t - t0;
      const b = (i + 1 < cues.length ? cues[i + 1].t : tEnd) - t0;
      return `${i + 1}\n${srtTime(a)} --> ${srtTime(Math.max(a + 0.3, b - 0.05))}\n${c.text}\n`;
    }).join('\n');
    fs.writeFileSync(srt, srtText);
    const gifFrom = Math.max(0, (stepTimes[GIF_FROM_STEP] ?? 20) - 0.5);
    try { makeGif(mp4, gifFrom, GIF_SECONDS, GIF_OUT); } catch (e) { warn(`gif: ${e.message}`); }
    fs.writeFileSync(path.join(OUT, 'steps.json'), JSON.stringify({ duration: tEnd - t0, stepTimes, skipped, warnings }, null, 2));

    log(`video ${mp4} (${(tEnd - t0).toFixed(1)} s, ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB)`);
    log(`subtitles ${srt}`);
    if (fs.existsSync(GIF_OUT)) log(`gif ${GIF_OUT} (${(fs.statSync(GIF_OUT).size / 1e6).toFixed(1)} MB)`);
    if (skipped.length) { log('skipped / partial steps:'); skipped.forEach((x) => log(`  - ${x.id}: ${x.why}`)); } else log('all steps ran');
    await browser.close();
    browser = null;
  } finally {
    if (browser) await browser.close().catch(() => {});
    cleanup();
    if (!KEEP_FRAMES) { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* the server may still hold the DB for a moment */ } }
    else log(`frames kept in ${work}`);
  }
}

main().catch((e) => { console.error('[demo] FAILED:', e); process.exitCode = 1; });
