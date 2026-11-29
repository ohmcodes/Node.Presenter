// LibreOffice headless bridge: converts legacy/foreign formats (.ppt, .key, .odp …) to .pptx for
// the native importer, and .pptx → .odp for export. Runs in a private temp dir with a timeout.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { config } from '../../libs/config.js';
import { ImportError } from './util.js';

const CANDIDATES = [
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice', '/usr/local/bin/soffice', '/snap/bin/libreoffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
];

let cached; // undefined = not probed yet, null = not found

// Locate soffice: SOFFICE_PATH, then PATH, then well-known install folders.
export function findSoffice() {
  if (cached !== undefined) return cached;
  const exe = process.platform === 'win32' ? ['soffice.exe', 'soffice.com'] : ['soffice', 'libreoffice'];
  const fromPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean).flatMap((d) => exe.map((e) => path.join(d, e)));
  const list = [config.sofficePath, ...fromPath, ...CANDIDATES].filter(Boolean);
  cached = list.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
  return cached;
}
export const _resetSofficeCache = () => { cached = undefined; };

const sofficeMissing = () => new ImportError('This format needs LibreOffice on the server (set SOFFICE_PATH or install LibreOffice). Save it as .pptx and try again.', 415);

// Serialise conversions: LibreOffice is heavy and a shared profile dir can't be used concurrently.
// At most MAX_WAITING jobs may wait behind the running one; more are refused with 503 (try later).
let queue = Promise.resolve();
export const MAX_WAITING = 3;
let pending = 0; // running + waiting jobs
export const sofficeQueueDepth = () => pending;

// Convert `buffer` (file with extension `ext`) to `toExt`; returns the converted Buffer.
export function convert(buffer, ext, toExt, { timeoutMs = 120000 } = {}) {
  const bin = findSoffice();
  if (!bin) return Promise.reject(sofficeMissing());
  if (pending > MAX_WAITING) return Promise.reject(new ImportError('The converter is busy. Try again in a minute.', 503));
  pending++;
  const job = queue.then(() => runConvert(bin, buffer, ext, toExt, timeoutMs)).finally(() => { pending--; });
  queue = job.catch(() => {});
  return job;
}

async function runConvert(bin, buffer, ext, toExt, timeoutMs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stagesync-soffice-'));
  try {
    const safeExt = String(ext).replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
    const input = path.join(dir, `input.${safeExt}`);
    const outDir = path.join(dir, 'out');
    fs.mkdirSync(outDir);
    fs.writeFileSync(input, buffer);
    // A private profile avoids clashing with a desktop LibreOffice the user may have open.
    const profile = pathToFileURL(path.join(dir, 'profile')).href;
    const args = [`-env:UserInstallation=${profile}`, '--headless', '--norestore', '--nologo', '--nolockcheck', '--convert-to', toExt, '--outdir', outDir, input];
    await new Promise((resolve, reject) => {
      execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) return reject(new ImportError(err.killed ? 'LibreOffice conversion timed out.' : `LibreOffice conversion failed: ${String(stderr || err.message).slice(0, 300)}`, 422));
        resolve();
      });
    });
    const out = fs.readdirSync(outDir).find((f) => f.toLowerCase().endsWith(`.${toExt}`));
    if (!out) throw new ImportError('LibreOffice could not convert this file.', 422);
    return fs.readFileSync(path.join(outDir, out));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
