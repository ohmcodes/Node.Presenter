// Writes capacitor.config.json and stages the launcher into www/ (www/ is generated, not committed).
//
//   node scripts/configure.js              direct mode: the app opens PUBLIC_URL (default https://stagesync.ohmcodes.com)
//   node scripts/configure.js --launcher   launcher mode: the app opens the bundled launcher (pick any server / LAN)
//
// In direct mode the launcher is still bundled as server.errorPath, so a dead server shows it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(HERE, '..', '..');
const launcher = process.argv.includes('--launcher');
const publicUrl = (process.env.PUBLIC_URL || 'https://stagesync.ohmcodes.com').replace(/\/$/, '');
const host = new URL(publicUrl).host;
const cleartext = publicUrl.startsWith('http:');

const config = {
  appId: 'com.ohmcodes.stagesync',
  appName: 'StageSync',
  webDir: 'www',
  server: launcher
    ? { androidScheme: 'https', cleartext: true, allowNavigation: ['*'] }
    : {
        url: publicUrl,
        androidScheme: 'https',
        errorPath: 'index.html',
        allowNavigation: [...new Set([host, '*.ohmcodes.com'])],
        ...(cleartext ? { cleartext: true } : {}),
      },
  android: {
    backgroundColor: '#070a12',
    allowMixedContent: launcher || cleartext,
    captureInput: true,
    webContentsDebuggingEnabled: process.argv.includes('--debug-webview'),
  },
};

const file = path.join(HERE, 'capacitor.config.json');
const json = `${JSON.stringify(config, null, 2)}\n`;
if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== json) fs.writeFileSync(file, json);

// Stage www/: launcher page + icons.
const www = path.join(HERE, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'icons'), { recursive: true });
let html = fs.readFileSync(path.join(HERE, 'launcher', 'index.html'), 'utf8');
html = html.replaceAll('__DEFAULT_SERVER__', publicUrl);
fs.writeFileSync(path.join(www, 'index.html'), html);
for (const f of ['logo.svg', 'icon-192.png', 'favicon-32.png']) {
  fs.copyFileSync(path.join(ROOT, 'assets', 'icons', f), path.join(www, 'icons', f));
}
console.log(`[configure] ${launcher ? 'launcher' : 'direct'} mode, server ${launcher ? '(chosen in app)' : publicUrl}`);
