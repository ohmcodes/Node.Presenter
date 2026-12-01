# StageSync deployment and packaging

This folder holds everything outside the Node server itself:

| Path | What |
|---|---|
| `docker-compose.prod.yaml` | Production stack: StageSync + Caddy (automatic HTTPS) |
| `caddy/Caddyfile` | Caddy site for `stagesync.ohmcodes.com` |
| `nginx/stagesync.conf` | nginx alternative (WebSocket upgrade, 200 MB uploads, 1 h timeouts) |
| `electron/` | Windows desktop app (remote server or bundled local server, projector output) |
| `android/` | Android app (Capacitor) + TWA / Bubblewrap alternative |
| `scripts/make-icons.js` | Rebuilds every PNG/ICO in `assets/icons/` from the logo geometry (no deps) |
| `scripts/fetch-fonts.js` | Downloads the self-hosted fonts |

---

## 1. Production server (Docker + Caddy)

### DNS
Add an **A record** at your DNS provider:

| Type | Name | Value |
|---|---|---|
| A | `stagesync` | your server's public IPv4 |
| AAAA (optional) | `stagesync` | your server's IPv6 |

Wait until `nslookup stagesync.ohmcodes.com` returns the server IP. Caddy can only get the certificate after that.

### First deploy
```bash
git clone https://github.com/ohmcodes/Node.StageSync.git stagesync && cd stagesync
cp .env.example .env            # optional: METRICS_TOKEN, MAX_UPLOAD_MB, CORS_ORIGINS ...
docker compose -f deploy/docker-compose.prod.yaml up -d --build
docker compose -f deploy/docker-compose.prod.yaml logs -f
```
- Ports **80** and **443** (TCP and UDP) must be open. Caddy redirects HTTP to HTTPS and renews the certificate itself.
- The app container is **not** published to the host. Only Caddy reaches it on the `stagesync_net` network.
- The compose file sets `PUBLIC_URL=https://stagesync.ohmcodes.com`, `TRUST_PROXY=1` and `PORT=3018`. These override `.env`.
- Data (SQLite + uploaded media) lives in the named volume **`stagesync_data`**, mounted at `/app/stagesync-data`. It is project-named on purpose, never a generic `/data`.
- Caddy's certificates live in `stagesync_caddy_data` and its config in `stagesync_caddy_config`.

To use another domain, change `PUBLIC_URL` in the compose file and the site address in `caddy/Caddyfile`.

### Update
```bash
cd stagesync
git pull
docker compose -f deploy/docker-compose.prod.yaml up -d --build
docker image prune -f
```
Running shows reconnect automatically after the restart. The clients re-join and the server restores the deck state.

### Backups
Back up the `stagesync_data` volume:
```bash
# backup -> ./stagesync-data-YYYYMMDD.tgz
docker run --rm -v stagesync_data:/src:ro -v "$PWD":/backup alpine \
  tar czf /backup/stagesync-data-$(date +%Y%m%d).tgz -C /src .

# restore (stop the app first)
docker compose -f deploy/docker-compose.prod.yaml stop stagesync
docker run --rm -v stagesync_data:/dst -v "$PWD":/backup alpine \
  sh -c "rm -rf /dst/* && tar xzf /backup/stagesync-data-YYYYMMDD.tgz -C /dst"
docker compose -f deploy/docker-compose.prod.yaml start stagesync
```
For a consistent SQLite copy, stop the app first or back up during a quiet time. A nightly cron job with the backup command is enough for most setups.

### LibreOffice (legacy formats)
The Docker image installs headless LibreOffice by default (`WITH_LIBREOFFICE=true`). It enables import of `.ppt`, `.key` and `.odp` and export to `.odp`. `.pptx` and PDF need no LibreOffice.
- To build a ~600 MB smaller image without it, add `args: { WITH_LIBREOFFICE: "false" }` under `build:`.
- On bare-metal / Windows, install LibreOffice and StageSync detects `soffice` automatically. You can also set `SOFFICE_PATH`, for example `C:\Program Files\LibreOffice\program\soffice.exe`.

### nginx instead of Caddy
Run the app on the host (`HOST=127.0.0.1 PORT=3018 TRUST_PROXY=1 PUBLIC_URL=https://stagesync.ohmcodes.com node server.js`, for example under systemd or pm2). Then use `nginx/stagesync.conf` and `certbot --nginx -d stagesync.ohmcodes.com`. The config already sets the WebSocket `Upgrade`/`Connection` headers, `proxy_read_timeout 3600s` and `client_max_body_size 200m`.

---

## 2. PWA (installable web app)

The server already serves `/manifest.webmanifest` and `/sw.js` (with `Service-Worker-Allowed: /`). Each screen opts in with:

```html
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#070a12">
<link rel="icon" href="/assets/icons/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png">
<script type="module">import('/public/js/pwa.js').then((m) => m.initPwa())</script>
```

`public/js/pwa.js` exports:

| Export | What |
|---|---|
| `initPwa({ sw, keepAwake, onUpdate })` | Registers `/sw.js` (HTTPS or localhost only) and wires the install prompt. On `/:token/live` it also keeps the screen awake. |
| `promptInstall()` | Shows the browser's install dialog. Resolves to `'accepted' \| 'dismissed' \| 'unavailable'`. |
| `canInstall()`, `isStandalone()` | State helpers |
| `requestWakeLock()`, `releaseWakeLock()` | Screen Wake Lock, or the Capacitor KeepAwake plugin inside the Android app |

**Install button:** add any element with `data-pwa-install`, for example `<button data-pwa-install hidden>Install app</button>`. `initPwa()` shows it when the browser offers installation and handles the click. Without such an element, listen for the `stagesync:installable` window event.

**Service worker caching** (`public/sw.js`):
- `/assets/`, `/vendor/` and fonts are cache-first.
- `/public/` and the manifest are stale-while-revalidate.
- HTML is network-first, with an offline fallback page.
- `/api`, `/socket.io`, `/media`, `/metrics`, `/healthz`, non-GET requests, range requests and query-string URLs are never cached.
- Bump `VERSION` in `sw.js` to drop old caches.

**Installing:**
- Chrome / Edge: the install icon in the address bar, or the app's install button.
- Android Chrome: menu > *Install app*.
- iOS Safari: Share > *Add to Home Screen*.

---

## 3. Icons

`assets/icons/logo.svg` and `maskable.svg` are the masters. The PNG/ICO files are committed and generated by:

```bash
node deploy/scripts/make-icons.js
```

It produces `favicon-32/64`, `icon-192/512/1024`, `icon.png` (Electron), `maskable-192/512`, `apple-touch-icon` and `icon.ico` (16–256 px). The script uses no dependencies: it draws the same geometry with signed-distance functions and encodes PNG with `node:zlib`. If you change the logo, change the geometry in both the SVG and the script.

---

## 4. Windows desktop app (Electron)

```bash
npm run build:win          # from the repo root: cd deploy/electron && npm install && npm run dist
```
Before `dist`, make the root `node_modules` production-only, because they are bundled for the local server mode:
```bash
npm ci --omit=dev          # in the repo root
cd deploy/electron && npm install && npm run dist
```
Output in `deploy/electron/dist/`:
- `StageSync-Setup-<ver>.exe`: NSIS installer
- `StageSync-Portable-<ver>.exe`: portable build

Development run (uses the repo's server files directly): `cd deploy/electron && npm install && npm run dev`.

**Modes** (File > Settings, stored in `%APPDATA%\StageSync\settings.json`):
- **Connect to a server** (default `https://stagesync.ohmcodes.com`).
- **Local server**: starts the bundled server with Electron's own Node (`ELECTRON_RUN_AS_NODE`) on port 3018, with data in `%APPDATA%\StageSync\stagesync-data`. Tick *Share on LAN* to bind `0.0.0.0` so phones and tablets on the same network can join at `http://<pc-ip>:3018`. The log is in `server.log` in the same folder.

**Menus:**
- Window > New Editor / Presenter / View / Live window (`Ctrl+Shift+1..4`). These use the token of the focused window.
- Window > **Open Live on display** lists every monitor. It opens a frameless kiosk window covering that display, which is true projector output that keeps the display awake. `Esc` leaves kiosk mode and `Ctrl+W` closes the window.
- `F11` toggles fullscreen. `F12` opens dev tools (dev builds only).

**Deep links:** `stagesync://<token>/live` (or `/editor`, `/presenter`, `/view`). The installer registers the protocol. A Live link opens on a secondary monitor when one exists.

Pages can detect the desktop app through `window.stagesyncDesktop` (`displays()`, `openLive(displayId, token)`, `openRole(role)`, `openSettings()`).

---

## 5. Android app

### Option A: Capacitor (native shell)
Requirements:
- JDK 17+
- Android SDK, with `ANDROID_HOME` set (Android Studio installs both)

```bash
npm run build:android      # from the repo root: cd deploy/android && npm install && npm run build
```
`npm run build` (in `deploy/android`) does the following:
1. `scripts/configure.js` writes `capacitor.config.json` and stages `launcher/` + icons into `www/` (generated, git-ignored).
2. `npx cap add android` runs if the `android/` folder is missing.
3. `npx cap sync android` runs next.
4. Finally `cd android && ./gradlew assembleDebug` runs. On Windows the script calls `gradlew.bat assembleDebug`.

The APK is written to `deploy/android/android/app/build/outputs/apk/debug/app-debug.apk`.

**Build modes:**
- `npm run build`: **direct**. The app opens `PUBLIC_URL` (default `https://stagesync.ohmcodes.com`). If the server is unreachable, the bundled launcher is shown (`server.errorPath`). Use `PUBLIC_URL=https://other.host npm run build` for another server.
- `npm run build:launcher`: **launcher**. The app opens the bundled launcher. There you enter the server URL, the token and an optional PIN/key, and pick a role (Live / Presenter / View / Editor). These values are remembered in `localStorage`; the PIN/key is not stored. This mode allows any server, including `http://` LAN servers.
- `npm run build:release`: `assembleRelease`. Set up signing in `android/app/build.gradle` first.

**Keep screen on:** the Live role calls the `@capacitor-community/keep-awake` plugin, which sets Android's `FLAG_KEEP_SCREEN_ON`. `pwa.js` does the same on `/:token/live` when it runs inside the app.

To change icons, put your images in `assets/icons` and run `npx @capacitor/assets generate --android`, or replace the `mipmap-*` files in Android Studio (`npm run open`).

### Option B: Trusted Web Activity (Bubblewrap)
This is a thin Play-Store wrapper around the PWA, using Chrome as the engine.
```bash
npm i -g @bubblewrap/cli
cd deploy/android/twa
bubblewrap init --manifest https://stagesync.ohmcodes.com/manifest.webmanifest   # or start from twa-manifest.json here
bubblewrap build
```
- `twa-manifest.json` is a ready template (package `com.ohmcodes.stagesync.twa`).
- To remove the URL bar, serve `/.well-known/assetlinks.json` from the server with your signing key's SHA-256. See `assetlinks.example.json` and get the fingerprint with `bubblewrap fingerprint`.
- The TWA uses the web Wake Lock API from `pwa.js` on the Live screen.

---

## 6. Line endings
`.gitattributes` stores text as LF (`*.bat`/`*.cmd`/`*.ps1` as CRLF) and marks images, fonts, office files, archives, APKs and keystores as binary.
