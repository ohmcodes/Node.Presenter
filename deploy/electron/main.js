// StageSync desktop shell (Electron).
//
// Two modes (Settings window, stored in <userData>/settings.json):
//   remote : load a StageSync server (default https://stagesync.ohmcodes.com)
//   local  : start the bundled StageSync server (Electron's Node via ELECTRON_RUN_AS_NODE) on PORT 3018
//            with DATA_DIR in userData, for offline / LAN shows. "Share on LAN" binds 0.0.0.0.
//
// Extras: one window per role, "Open Live on display" = frameless kiosk window on a chosen monitor
// (true projector output), deep links stagesync://<token>/<role>, F11 fullscreen.
'use strict';
const { app, BrowserWindow, Menu, screen, shell, ipcMain, dialog, powerSaveBlocker } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');

const DEV = process.argv.includes('--dev') || !app.isPackaged;
const ROLES = ['editor', 'presenter', 'view', 'live'];
const TOKEN_RE = /^[a-z0-9]{4,40}$/i;
const ICON = app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(__dirname, '..', '..', 'assets', 'icons', 'icon.png');

// ---------- settings ----------
const DEFAULTS = { mode: 'remote', serverUrl: 'https://stagesync.ohmcodes.com', localPort: 3018, lanShare: false, lastToken: '' };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
function loadSettings() {
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { settings = { ...DEFAULTS }; }
}
function saveSettings(next) {
  const clean = { ...settings };
  if (next.mode === 'remote' || next.mode === 'local') clean.mode = next.mode;
  if (typeof next.serverUrl === 'string') {
    try {
      const u = new URL(next.serverUrl.trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') clean.serverUrl = u.origin;
    } catch { /* keep old */ }
  }
  if (Number.isInteger(Number(next.localPort)) && Number(next.localPort) > 0 && Number(next.localPort) < 65536) clean.localPort = Number(next.localPort);
  if (typeof next.lanShare === 'boolean') clean.lanShare = next.lanShare;
  if (typeof next.lastToken === 'string') clean.lastToken = next.lastToken;
  settings = clean;
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  return settings;
}
const baseUrl = () => (settings.mode === 'local' ? `http://localhost:${settings.localPort}` : settings.serverUrl);

// ---------- local server ----------
let serverProc = null;
function serverDir() {
  return app.isPackaged ? path.join(process.resourcesPath, 'server') : path.resolve(__dirname, '..', '..');
}
function ping(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}
async function startLocalServer() {
  const health = `http://127.0.0.1:${settings.localPort}/healthz`;
  if (await ping(health)) return true; // already running (another instance / dev server)
  const dir = serverDir();
  const dataDir = path.join(app.getPath('userData'), 'stagesync-data');
  serverProc = spawn(process.execPath, [path.join(dir, 'server.js')], {
    cwd: dir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(settings.localPort),
      HOST: settings.lanShare ? '0.0.0.0' : '127.0.0.1',
      DATA_DIR: dataDir,
      PUBLIC_URL: `http://localhost:${settings.localPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const logFile = fs.createWriteStream(path.join(app.getPath('userData'), 'server.log'), { flags: 'a' });
  serverProc.stdout.pipe(logFile);
  serverProc.stderr.pipe(logFile);
  serverProc.on('exit', (code) => { if (code) console.error(`[stagesync] local server exited with ${code}`); serverProc = null; });
  for (let i = 0; i < 60; i++) {
    if (await ping(health)) return true;
    if (!serverProc) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}
function stopLocalServer() {
  if (serverProc) { serverProc.kill(); serverProc = null; }
}

// ---------- windows ----------
const isOurUrl = (url) => { try { return new URL(url).origin === new URL(baseUrl()).origin; } catch { return false; } };

function tokenFromUrl(url) {
  try {
    const m = new URL(url).pathname.match(/^\/([^/]+)\/(editor|presenter|view|live)\/?$/);
    return m && TOKEN_RE.test(m[1]) ? m[1] : null;
  } catch { return null; }
}
function currentToken() {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const t = win && !win.isDestroyed() ? tokenFromUrl(win.webContents.getURL()) : null;
  if (t && t !== settings.lastToken) saveSettings({ lastToken: t });
  return t || settings.lastToken || null;
}

function hardenWebContents(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurUrl(url)) { openWindow(url); return { action: 'deny' }; }
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOurUrl(url) && !url.startsWith('file:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('did-navigate', (_e, url) => { const t = tokenFromUrl(url); if (t) saveSettings({ lastToken: t }); });
  win.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = aborted (normal on redirects)
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(errorPage(url, desc))}`);
  });
}

function errorPage(url, desc) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><meta charset="utf-8"><title>StageSync</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#070a12;color:#e6f1ff;font:15px system-ui;text-align:center">
<div><h2>Cannot reach the StageSync server</h2><p style="opacity:.7">${esc(url)}<br>${esc(desc)}</p>
<p style="opacity:.7">Open <b>File &gt; Settings</b> to change the server or switch to the local server.</p>
<button onclick="location.href='${esc(url)}'" style="padding:.6em 1.2em;border-radius:8px;border:0;background:#00e5ff;font-weight:700">Retry</button></div></body>`;
}

function openWindow(url = baseUrl(), opts = {}) {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    backgroundColor: '#070a12', icon: ICON, title: 'StageSync', show: false,
    autoHideMenuBar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    ...opts,
  });
  hardenWebContents(win);
  win.once('ready-to-show', () => win.show());
  win.loadURL(url);
  return win;
}

function openRole(role) {
  const token = currentToken();
  if (!token) {
    dialog.showMessageBox({ type: 'info', message: 'Open or create a presentation first.', detail: 'The new window uses the token of the presentation in the focused window.' });
    return openWindow(baseUrl());
  }
  return openWindow(`${baseUrl()}/${token}/${role}`);
}

// Projector output: frameless kiosk window covering the chosen display. Esc leaves kiosk, Ctrl+W closes.
let blockerId = null;
const liveWindows = new Set();
function openLiveOnDisplay(displayId, token = currentToken()) {
  if (!token) return dialog.showMessageBox({ type: 'info', message: 'Open or create a presentation first.' });
  const display = screen.getAllDisplays().find((d) => d.id === displayId) || screen.getPrimaryDisplay();
  const { x, y, width, height } = display.bounds;
  const win = new BrowserWindow({
    x, y, width, height, frame: false, fullscreen: true, kiosk: true, backgroundColor: '#000000', icon: ICON,
    autoHideMenuBar: true, title: 'StageSync Live',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);
  hardenWebContents(win);
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'Escape' && win.isKiosk()) { win.setKiosk(false); win.setFullScreen(false); e.preventDefault(); }
    if (input.key.toLowerCase() === 'w' && (input.control || input.meta)) { win.close(); e.preventDefault(); }
  });
  liveWindows.add(win);
  if (blockerId === null) blockerId = powerSaveBlocker.start('prevent-display-sleep');
  win.on('closed', () => {
    liveWindows.delete(win);
    if (!liveWindows.size && blockerId !== null) { powerSaveBlocker.stop(blockerId); blockerId = null; }
  });
  win.loadURL(`${baseUrl()}/${token}/live`);
  return win;
}

let settingsWin = null;
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  settingsWin = new BrowserWindow({
    width: 520, height: 520, resizable: false, minimizable: false, maximizable: false, title: 'StageSync Settings',
    backgroundColor: '#070a12', icon: ICON, autoHideMenuBar: true,
    parent: BrowserWindow.getFocusedWindow() || undefined,
    // Its own preload: only this local window gets the settings bridge (remote pages never do).
    webPreferences: { preload: path.join(__dirname, 'preload-settings.js'), contextIsolation: true, sandbox: true },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}

// ---------- menu ----------
function buildMenu() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay().id;
  const displayItems = displays.map((d, i) => ({
    label: `Display ${i + 1}${d.id === primary ? ' (primary)' : ''}  ${d.size.width}x${d.size.height}${d.label ? `  ${d.label}` : ''}`,
    click: () => openLiveOnDisplay(d.id),
  }));
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Home', accelerator: 'CmdOrCtrl+Shift+H', click: () => (BrowserWindow.getFocusedWindow() || openWindow()).loadURL(baseUrl()) },
        { label: 'New Window', accelerator: 'CmdOrCtrl+N', click: () => openWindow() },
        { type: 'separator' },
        { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: openSettings },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Window',
      submenu: [
        ...ROLES.map((r, i) => ({ label: `New ${r[0].toUpperCase()}${r.slice(1)} Window`, accelerator: `CmdOrCtrl+Shift+${i + 1}`, click: () => openRole(r) })),
        { type: 'separator' },
        { label: 'Open Live on display', submenu: displayItems.length ? displayItems : [{ label: 'No displays', enabled: false }] },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen', accelerator: 'F11' },
        ...(DEV ? [{ role: 'toggleDevTools', accelerator: 'F12' }] : []),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'StageSync website', click: () => shell.openExternal('https://stagesync.ohmcodes.com') },
        { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) },
        { label: `Mode: ${settings.mode === 'local' ? `local server (port ${settings.localPort})` : settings.serverUrl}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- deep links: stagesync://<token>/<role> ----------
function handleDeepLink(raw) {
  if (!raw || !raw.toLowerCase().startsWith('stagesync://')) return false;
  const parts = raw.slice('stagesync://'.length).split(/[/?#]/).filter(Boolean);
  const [token, role = 'live'] = parts;
  if (!token || !TOKEN_RE.test(token) || !ROLES.includes(role)) return false;
  saveSettings({ lastToken: token });
  if (role === 'live' && screen.getAllDisplays().length > 1) {
    // prefer a secondary monitor for the projector output
    const secondary = screen.getAllDisplays().find((d) => d.id !== screen.getPrimaryDisplay().id);
    openLiveOnDisplay(secondary.id, token);
  } else {
    openWindow(`${baseUrl()}/${token}/${role}`);
  }
  return true;
}
const deepLinkFromArgv = (argv) => argv.find((a) => a.toLowerCase().startsWith('stagesync://'));

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient('stagesync', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('stagesync');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!handleDeepLink(deepLinkFromArgv(argv))) {
      const w = BrowserWindow.getAllWindows()[0];
      if (w) { if (w.isMinimized()) w.restore(); w.focus(); } else openWindow();
    }
  });
  app.on('open-url', (e, url) => { e.preventDefault(); if (app.isReady()) handleDeepLink(url); else pendingLink = url; }); // macOS
}
let pendingLink = deepLinkFromArgv(process.argv);

// ---------- IPC (settings window + pages) ----------
// Settings are only readable/writable from the local settings window: StageSync pages are remote
// content (any server URL), so they must not be able to repoint the app or read its config.
const fromSettingsWin = (e) => !!settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents;
ipcMain.handle('stagesync:getSettings', (e) => {
  if (!fromSettingsWin(e)) throw new Error('not allowed');
  return { ...settings, isPackaged: app.isPackaged, version: app.getVersion() };
});
ipcMain.handle('stagesync:saveSettings', async (e, next) => {
  if (!fromSettingsWin(e)) throw new Error('not allowed');
  const prev = { ...settings };
  saveSettings(next || {});
  const serverChanged = prev.mode !== settings.mode || prev.localPort !== settings.localPort || prev.lanShare !== settings.lanShare;
  if (serverChanged) {
    stopLocalServer();
    if (settings.mode === 'local' && !(await startLocalServer())) {
      return { ok: false, error: 'The local server did not start. See server.log in the data folder.', settings };
    }
  }
  buildMenu();
  for (const w of BrowserWindow.getAllWindows()) if (w !== settingsWin && !w.isDestroyed()) w.loadURL(baseUrl());
  return { ok: true, settings };
});
ipcMain.handle('stagesync:displays', () => screen.getAllDisplays().map((d, i) => ({ id: d.id, index: i + 1, label: d.label || '', width: d.size.width, height: d.size.height, primary: d.id === screen.getPrimaryDisplay().id })));
ipcMain.handle('stagesync:openLive', (_e, { displayId, token } = {}) => { openLiveOnDisplay(Number(displayId), token && TOKEN_RE.test(token) ? token : undefined); return true; });
ipcMain.handle('stagesync:openRole', (_e, role) => { if (ROLES.includes(role)) openRole(role); return true; });
ipcMain.handle('stagesync:openSettings', () => { openSettings(); return true; });

// ---------- lifecycle ----------
app.whenReady().then(async () => {
  loadSettings();
  if (settings.mode === 'local' && !(await startLocalServer())) {
    dialog.showErrorBox('StageSync', `The local server did not start on port ${settings.localPort}. Check server.log in ${app.getPath('userData')}.`);
  }
  buildMenu();
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, buildMenu);
  if (!(pendingLink && handleDeepLink(pendingLink))) openWindow();
  pendingLink = null;
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) openWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', stopLocalServer);
