# StageSync developer guide

This guide covers setup, the project layout, configuration, scripts, and the usual extension tasks. Read `docs/ARCHITECTURE.md` before changing a deck shape, a socket event or a renderer call. It is the contract between the server and every screen. `docs/DEV_GUIDE.md` explains why the code is shaped this way. `docs/API.md` lists every endpoint.

## 1. Requirements

- **Node.js 22.13 or newer.** StageSync uses the built-in `node:sqlite` module, which needs this version. `package.json` declares `engines.node >=22.13`.
- No compiler toolchain is needed for the server. SQLite comes from Node, and the front end has no build step.
- **LibreOffice (optional).** It is needed for legacy formats (`.ppt .key .odp`, and `.odp` export). Install it, or set `SOFFICE_PATH`. Without it those formats return `415` and `.pptx`/PDF still work.
- Docker is optional, for the container path.
- Windows desktop builds need the Electron tooling in `deploy/electron`. Android builds need the Android SDK and JDK 17+ (see `deploy/README.md`).

## 2. Setup

```bash
git clone <repo> StageSync && cd StageSync
npm install
cp .env.example .env          # optional, the defaults work
npm run dev                   # node --watch server.js
```

Open http://localhost:3018. Create a deck from the landing page. The server stores decks in `./stagesync-data/` (`DATA_DIR`).

The server reloads on file changes under `npm run dev`. Client files under `public/` are read from disk on each request, so a browser refresh is enough. The service worker is network-first for `/public/js/` and `/public/css/`, and stale-while-revalidate for other `/public/` files. Bump `VERSION` in `public/sw.js` on every release (the current value is in that file) so clients drop old caches.

Scripture works online out of the box. To look up passages and search offline, download the translations once with `npm run bible:fetch -- kjv web` (see §4). Nothing is downloaded unless you run that command.

## 3. Configuration

Most variables are read in `libs/config.js`. A few limits are read in the module that uses them. The **Used by** column names the file for each one. `.env.example` lists the ones you normally set. The table below is complete.

| Variable | Default | Used by | Purpose |
|---|---|---|---|
| `PORT` | `3018` | `libs/config.js` | HTTP port. StageSync always uses 3018 unless you change it. |
| `HOST` | `0.0.0.0` | `libs/config.js` | Bind address. Use `127.0.0.1` behind a reverse proxy on the same host. |
| `PUBLIC_URL` | `http://localhost:<PORT>` | `libs/config.js`, share links, cookies | Public base URL. It builds share links and QR codes. Cookies are `Secure` when it starts with `https`. Trailing slash is removed. |
| `TRUST_PROXY` | `0` | `libs/app.js` | Set to `1` behind Caddy or nginx so client IPs and secure cookies work. It also sets the client IP that the rate limits and PIN lockouts use. |
| `DATA_DIR` | `./stagesync-data` | `libs/config.js`, `libs/db.js` | Data folder: `stagesync.sqlite` and `media/<token>/`. Always project-named, never a generic `/data`. |
| `CORS_ORIGINS` | empty | `libs/app.js`, `libs/socket.js` | Comma-separated extra origins for the Electron and Capacitor apps. `.env.example` sets `capacitor://localhost,http://localhost,app://stagesync`. |
| `METRICS_TOKEN` | empty (open) | `routes/health.js` | Protects `GET /metrics`. Send it as `Authorization: Bearer`. `?token=` is not accepted. |
| `MAX_UPLOAD_MB` | `200` | `libs/config.js`, upload routes | Largest accepted upload, per file. |
| `SOFFICE_PATH` | auto-detect | `functions/importers/soffice.js` | Path to `soffice` for legacy formats. |
| `LOG_LEVEL` | `info` | `libs/logger.js` | `debug`, `info`, `warn` or `error`. |
| `DECK_TTL_DAYS` | `0` (keep forever) | `libs/config.js`, `functions/cleanup.js` | Hourly cleanup. Deletes decks (rows, live state, slide stats and media) that nobody has edited or presented for this many days. A deck with a screen connected is never deleted. `0` keeps everything. |
| `RATE_LIMIT_CREATE_PER_HOUR` | `30` | `libs/config.js`, `libs/ratelimit.js` | New decks per IP per hour on `POST /api/decks` and `POST /api/import`. `0` turns the limit off. Always off when `NODE_ENV=test`. |
| `MAX_PUBLIC_IMPORT_MB` | `50` | `libs/config.js`, `routes/import.js` | Upload cap for the public `POST /api/import`, which takes no key. Crew imports use `MAX_UPLOAD_MB`. |
| `MAX_TEMPLATE_KB` | `2048` | `functions/userTemplates.js` | Largest saved user template (deck JSON, in KB). Larger saves answer `413`. Media belongs in uploads, not in the template. |
| `MAX_TEMPLATES_PER_DECK` | `50` | `functions/userTemplates.js` | How many user templates one deck may own. Over the limit answers `429`. |
| `RATE_LIMIT_TEMPLATES_PER_HOUR` | `20` | `routes/templates.js` | Templates saved per IP per hour on `POST /api/decks/:token/templates`. `0` turns it off. Off when `NODE_ENV=test` unless set. |
| `ADMIN_KEY` | empty (admin off) | `libs/config.js`, `functions/admin.js`, `routes/admin.js` | Turns on the `/admin` page and the `/api/admin/*` routes (`docs/API.md` §2.10). Empty means every admin route and the page answer `404`. Use a long random value. Wrong keys share the PIN lockout, per client IP. |
| `RATE_LIMIT_BIBLE_PER_MIN` | `60` | `routes/bible.js` | Scripture lookups (`/api/bible/passage` and `/search`) per IP per minute. `0` turns it off. Off when `NODE_ENV=test` unless set. The offline files live in `DATA_DIR/bible/`. |
| `NODE_ENV` | unset | `libs/app.js`, `libs/logger.js` | `production` sets a 1 h static cache for `/public`. `test` silences the logger. The Dockerfile sets `production`. |

Read only by the environment, not by `config.js`:

- `npm_package_version`: set by npm. It fills the `version` field of `/healthz` and `/api/config`.

The Docker image sets `NODE_ENV=production`, `PORT=3018` and `DATA_DIR=/app/stagesync-data`.

## 4. npm scripts

| Script | Command | What it does |
|---|---|---|
| `npm start` | `node server.js` | Production start |
| `npm run dev` | `node --watch server.js` | Restarts on server file changes |
| `npm test` | `node --test --test-concurrency=1 "test/**/*.test.js"` | Runs the full test suite (see §8) |
| `npm run fonts:fetch` | `node deploy/scripts/fetch-fonts.js` | Downloads the self-hosted fonts into `assets/fonts/` |
| `npm run build:win` | `cd deploy/electron && npm install && npm run dist` | Windows installer and portable exe. See `deploy/README.md` §4 |
| `npm run build:android` | `cd deploy/android && npm install && npm run build` | Debug APK through Capacitor. See `deploy/README.md` §5 |
| `npm run screenshots` | `node deploy/scripts/screenshots.js` | Starts its own server on port 3020 with a temporary data folder, drives the screens with `playwright-core` (Chrome channel) and writes the PNGs in `docs/screenshots/`. Always stops the server at the end |
| `npm run demo:video` | `node deploy/scripts/demo-video/record.js` | Records the demo video and subtitles (`docs/media/`). Separate from the screenshots script |
| `npm run bible:fetch -- <ids>` | `node deploy/scripts/fetch-bible.js <ids>` | Downloads public-domain Bible translations (for example `kjv web`, or `--list` to see them) into `DATA_DIR/bible/<id>.json`. Offline lookup and keyword search need these files. The server picks them up without a restart. Sources: getBible API v2, and scrollmapper/bible_databases for Darby. Nothing is downloaded unless you run the script |

Scripts inside `deploy/` have their own `package.json`. Their scripts are listed in `deploy/README.md`.

## 5. Project layout

```
server.js                 entry point (kept tiny; wiring is in libs/app.js)
libs/
  app.js                  Express + Socket.IO assembly, static routes, CSP for /media
  config.js               every environment variable, read here only
  db.js                   node:sqlite, schema, WAL mode
  socket.js               Socket.IO events, join logic, presence, metrics:pong
  auth.js                 access levels, cookie names, can.* predicates
  ratelimit.js            PIN and key lockouts, and the per-IP limit on creating decks
  metrics.js              Prometheus counters, gauges, histograms
  logger.js               leveled console logger
routes/                   one file per area: decks, media, import, export, pages, templates, share, health, admin, bible
functions/
  deckModel.js            defaults, normalizeDeck/normalizeSlide, slideSteps, stepNotes and element hidden/name
  deckStore.js            the only place decks are read and written; in-memory cache
  liveState.js            the live engine (preview, program, temp slides, overlays). Pure logic
  overlayModel.js         overlay defaults, sanitising and the 3×3 position names (pos9)
  messages.js             the message log (last 200) and the recipient rule (canSee)
  credentials.js          rotate the presenter PIN or the edit key (deck:rotate)
  roomHub.js              one LiveRoom per deck; broadcasting, public/notes stripping, deck:deleted
  tokens.js               ids, edit keys, PINs, hashing, constant-time compare
  stats.js                time per slide from slide_views
  cleanup.js              DECK_TTL_DAYS housekeeping (hourly)
  templates.js            reads assets/templates; deckFromTemplate (blank, demo:, user:)
  userTemplates.js        user templates: save, community list, delete keys (SQLite user_templates)
  bible.js                scripture: versions, references, offline and online passages, keyword search
  admin.js                ADMIN_KEY check and lockout, deck list, removeDeck (used by /admin)
  importers/              one file per input format, dispatched by importers/index.js
  exporters/              one file per output format, dispatched by exporters/index.js
  exporters/htmlSingle.js the public single-file HTML that viewers download
screens/                  HTML shells: landing, editor, presenter, view, live, notfound, help, admin
public/
  js/core/                sync (socket client), api, hotkeys, theme
  js/render/              THE slide renderer, shared by every screen
  js/editor/              editor UI modules (state, persist, canvas, inspector, ...). Also share.js (Share dialog), usertemplates.js (save and browse templates), transitionpreview.js, pager.js (template pages), recent.js (recent decks), notes.js (per-step notes), elementlist.js (the element list)
  js/studio/              back-crew studio, share dialog, stats, hotkey settings, bible.js (the scripture picker)
  js/screens/             presenter, live, view, output bootstrap, common helpers, quickMessages.js (canned crew messages), messages.js (message drawer and history), stepNotes.js (per-step notes)
  js/admin.js             the /admin page
  js/help.js              the /help page
  js/io/io.js             import and export dialogs, PDF print view, PNG capture
  js/pwa.js, sw.js        PWA install prompt, service worker, manifest
  css/                    editor, studio, screens, render, theme, io, admin
assets/
  templates/              themes, backgrounds, layouts, temp slides, text styles, graphics, fonts, demos (42 demo decks)
  fonts/                  self-hosted woff2 files (fetched by npm run fonts:fetch)
  icons/, img/            logos, icons, demo media
deploy/                   Docker/Caddy/nginx, Electron, Android, scripts (fetch-fonts, fetch-bible, make-icons, screenshots, demo-video)
docs/                     ARCHITECTURE, API, DEVELOPER, DEV_GUIDE, USER_GUIDE
test/                     node:test suites and fixtures (including a sample .pptx and a small Bible fixture)
```

**Ownership.** `docs/ARCHITECTURE.md` §9 says which area owns which files. A change that crosses areas, such as a new deck field, touches both sides.

**No bundler.** The client is vanilla ES modules, loaded straight by the browser from `/public/js/...`. Vendor libraries are served from `node_modules` by static routes (`/vendor/pdfjs`). Socket.IO serves its own browser client at `/socket.io/`. Add a new vendor library by adding a static route in `libs/app.js`, not by copying files into `public/`.

## 6. Extension guides

### 6.1 Add an element type

Example: a `timer` element.

1. **Schema.** Add the type to the comment in `docs/ARCHITECTURE.md` §3 (`Element.type`) and to the `newElement` comment in `functions/deckModel.js`. `normalizeSlide` keeps unknown types, so the server accepts them. The renderer has to handle them.
2. **Renderer.** In `public/js/render/elements.js`, add a builder to the `BUILDERS` map. The builder receives `(anim, el, style, ctx)`, where `anim` is the node to fill. Unknown types fall back to the text builder, so a missing builder shows up as the wrong thing on screen, not as an error. Use `textStyle(node, style)` and `effectiveStyle(el)` for consistent styling. For media, follow the `video`/`audio` builders and `syncMedia`, so autoplay respects the step animations. For live text, set `props.live` the way text elements do: `ctx.live.push(...)` registers the node for the 500 ms ticker in `createStage`.
3. **Editor.** Add an insert helper in `public/js/editor/insert.js` (see `heading`, `text`, `live`). Add a property panel to `public/js/editor/inspector.js` for any props the user edits.
4. **Thumbnails and export.** `renderThumb` uses the same builders, so thumbnails work automatically. Add the type to `functions/exporters/pptx.js` if PowerPoint should keep it. Otherwise it degrades to plain styling or is skipped. Check `functions/exporters/htmlPlayer.js`, which embeds the renderer for offline players.
5. **Fallback.** If the stage-fallback renderer (`public/js/screens/stage-fallback.js`) should also draw it, add it there. It is used only when `renderer.js` fails to load.
6. **Tests.** Add a case to `test/importexport.test.js` for the export, and update `docs/ARCHITECTURE.md`.

### 6.2 Add an importer

Example: a hypothetical `.fodg` importer. The steps are the same for any format.

1. **Write the importer** in `functions/importers/<format>.js`. Export an async function `(buffer, { name }) → { title, slides, media, settings?, tempSlides?, warnings? }`.
   - Build slides with `newSlide` and `newElement` from `functions/deckModel.js`.
   - Put every media file in `media: [{ buffer, name, mime, ref }]`. In the slides, reference it as `ssref://<ref>`. `routes/import.js` stores the referenced files through `addMediaFile` and rewrites the references to `/media/...` URLs.
   - Use the helpers in `functions/importers/util.js`: `ImportError` (status 400 by default, 415 for an unsupported format), `MediaBag`, `LIMITS`, `loadZip`, `safeZipPath` (use it for any path read from an archive), `escapeHtml`, and `textOf`/`findAll` for XML.
   - Be best-effort. Skip unknown parts and do not throw for them. Throw `ImportError` only for input that cannot be read.
2. **Register it** in `functions/importers/index.js`:
   - Add the extension to `SUPPORTED`.
   - Add a branch in `importFile` that checks the magic bytes, then calls your importer. Follow the `odp` branch. Fall back to LibreOffice when your parser fails, if the format allows it.
3. **Client.** Add the extension to the `ACCEPT` string in `public/js/io/io.js`, and to the description in the import dialog.
4. **Docs.** Update `docs/API.md` §2.6 and `docs/USER_GUIDE.md`.
5. **Tests.** Add a fixture and an assertion to `test/importexport.test.js`. Keep fixtures small.

### 6.3 Add an exporter

Example: `.csv` of the running order.

1. **Write the exporter** in `functions/exporters/<format>.js`. Export an async function `(deck) → { buffer, warnings? }`. Use `common.js` helpers for media and theme colours.
2. **Register it** in `functions/exporters/index.js`. Add an entry to `FORMATS`: `{ run, ext, mime, suffix? }`. The route, file name and content type come from this entry.
3. **Client.** Add the format to the `FORMATS` array in `public/js/io/io.js` (id, label, extension, hint).
4. **Docs.** Update the format table in `docs/API.md` §2.7 and `docs/USER_GUIDE.md`.
5. **Tests.** Add a case to `test/importexport.test.js`. Check the status and content type, and any warnings.

`routes/export.js` rejects `pdf` on purpose. PDF is produced in the browser. Keep it that way.

### 6.4 Add a socket event

Example: `studio:mute` that sets a flag on the live room.

1. **Live engine.** Put the logic in `functions/liveState.js`, as a method on `LiveRoom`. It must return `this.bump(kind, by, extra)`, so the version and `lastChange` update. Keep the method free of sockets so the unit tests can drive it.
2. **Socket.** In `libs/socket.js`, add the event with the existing helper. Use `studio(...)` for crew-only studio controls, `nav(...)` for crew and presenter navigation, `guard(...)` for anything else. The helper checks that the client joined, checks the access level, returns the ack, and calls `broadcastState` with the new snapshot. Validate the payload before passing it to the engine.
3. **Client.** Call `sync.emit('studio:mute', {...})` and handle the returned ack. Do not change local state. The new `state` event redraws the UI.
4. **Docs.** Add the event to `docs/ARCHITECTURE.md` §5 and to `docs/API.md` §4. Keep the two tables identical.
5. **Tests.** Add a case to `test/api.test.js` for the access rule (a `live` or `presenter` client must be refused) and a case to `test/liveState.test.js` for the state change.

### 6.5 Add a template

Templates are data, not code. The server reads them from `assets/templates/` on each request (`functions/templates.js`), and the gallery picks them up.

| Kind | File | Shape |
|---|---|---|
| Theme | `themes.json` | `{ id, name, description, settings, vars }`. `vars` sets the `--deck-*` colours |
| Background | `backgrounds.json` + `backgrounds/<id>.svg` | `{ id, name, category, tone, kind: 'svg' or 'css', src }`. Animated ones add `animated: true` and `category: 'animated'`. See the animated-background notes in `docs/DEV_GUIDE.md` §15 |
| Layout | `layouts.json` | `{ id, name, slide }` where `slide` is a slide without `id` |
| Temp slide | `temp-slides.json` | `{ id, name, slide }`. The first four are used when a deck is created from a theme |
| Text style | `text-styles.json` | `{ id, name, style }`, where `style` is an element style |
| Graphic | `graphics.json` | `{ id, name, category, svg }` |
| Font | `fonts.json` | `{ family, file, category, license }`. The `.woff2` file goes in `assets/fonts/` |
| Demo deck | `demos/<name>.json` | a whole deck (`title`, `description`, `category`, `slides`, `tempSlides`, `settings`). Use `demo:<name>` as the template id. `category` is one of Business, Education, Events, Marketing, Tech, Personal, Creative or Worship. Temp slides use Breaks, Info, Sponsor, Closing, Worship or Interactive |

Rules:

- **License.** Fonts and graphics must be open-licensed (SIL OFL or MIT). Add every font to `CREDITS.md`. Add every graphic to the list in `CREDITS.md` if it is not original work.
- **Ids.** Ids must be unique within their file. Template ids are stable: decks store them, for example `settings.background.value`.
- **Demo decks** may omit ids. `normalizeDeck` assigns them when the deck is created.
- After adding a template, check it in the gallery and create a deck from it.

## 7. Working on the client

- **One renderer.** Every screen draws slides with `public/js/render/renderer.js`. Do not write a second slide drawer. If the renderer lacks something, add it there.
- **Screens are thin.** `presenter.js`, `output.js` and `view.js` read `state` and call the player in `screens/common.js`. The editor writes intents through `persist.js` and `state.js`.
- **Debounce.** Per-slide edits go through `persist.slide`, which sends `deck:slide` about 250 ms after the last keystroke. Structural edits go through `persist.replace`, which sends `deck:replace` about 200 ms later and supersedes queued slide sends. Settings go through `persist.settings`.
- **Patches.** The server answers a `deck:slide` with a one-slide patch. `public/js/core/sync.js` applies it to the copy and re-fires `deck` with `patch: true`, so screens that only read the deck need no change.
- **Remote merges.** `persist.merge` keeps local slides that have unsent edits or are being typed into. Do not overwrite a slide the user is editing.
- **Hotkeys.** `public/js/core/hotkeys.js` defines the action names and the defaults. Add an action there and wire a handler in each screen that should respond.

## 8. Testing

```bash
npm test
```

`npm test` runs every file under `test/` with `node:test`, one file at a time (`--test-concurrency=1`).

| File | Covers |
|---|---|
| `test/liveState.test.js` | The live engine: next and prev, steps, temp return rules (`next`, `resume`, stacked temp slides), preview and take, auto-follow, freeze, edits held on the on-air slide, overlays, message, timer, loop |
| `test/api.test.js` | REST and socket integration on a real server: health, deck creation, public versus crew access, cookie redirect, socket roles and permissions, temp slide flow, live edits, metrics, stats, templates |
| `test/hardening.test.js` | Security and robustness: PIN and key lockout, the socket join limit, `?k=` on pages only, page CSP, stale `deck:replace`, unknown slide ids, `deck:slide` patches and public filtering, deleted decks, room eviction, the zip size guard |
| `test/importexport.test.js` | Imports (pptx, markdown, stagesync, images, plain image and PDF text fallback) and exports (pptx, json, stagesync, html player). The LibreOffice round trip runs only when `soffice` is installed; otherwise it is skipped |
| `test/liveRound2.test.js` | 0.3.0 live rules: auto-follow with click steps, temp preview isolation, overlay preview and take, the message routing rules and 200-message cap, `stripNotes` for step notes, crew kick, block and unblock, PIN and edit-key rotation, `deck:deleted` |
| `test/presenterControls.test.js` | Timer target, crew message and its stripping, the presenter's three studio keys, `message:crew`, and the public HTML download |
| `test/admin.test.js` | `/admin` is a 404 without `ADMIN_KEY`; key checks, 403 and 429 lockout; deck list and delete; template list and delete; community limit; owner delete; summary; step notes and element flags in the deck model |
| `test/bible.test.js` | Book list, reference parser, versions, offline lookup from a fixture, the online fallback (stubbed fetch), keyword search, the REST routes, the fetch converter, and the scripture temp-slide layouts |
| `test/userTemplates.test.js` | Template sanitising, the catalogue, saving (public and private), the community list, share links, creating a deck from `user:<id>`, delete credentials, size caps, and the share kit |
| `test/screenHelpers.test.js` | Client helpers: touch gestures and tap zones, touch settings, message labels and recipients, step-note views |

The API tests create a server on an in-memory SQLite database (`dbFile: ':memory:'`) and a temporary `DATA_DIR`, so they do not touch your data.

Manual checks that the tests do not cover: the renderer's look and animations, the studio layout, PDF print output, the Electron and Android shells, and the PWA install flow. Use the checklist in `docs/USER_GUIDE.md` and `FEATURES.md`. Mark anything verified only in a browser as such.

## 9. Release checklist

1. **Version.** Bump `version` in the root `package.json`, `deploy/electron/package.json` and `deploy/android/package.json`. Keep them equal. The server reads the root version through `npm_package_version`. Also bump `VERSION` in `public/sw.js`, so clients drop the old cache.
2. **Docs.** Update `CHANGELOG.md` (new version section, dated), `FEATURES.md` (✅ for built, 🧪 for needs real hardware), `README.md` if the screens or quick start changed, and `docs/API.md` if an endpoint changed. Update `docs/ARCHITECTURE.md` for any contract change.
3. **Tests.** Run `npm test`. All suites should pass. A skipped LibreOffice test is acceptable only if LibreOffice is not installed.
4. **Smoke test.** `npm run dev`, create a deck from a template, edit a slide, open `/live` in a second window, take a slide, and check the console for errors.
5. **Assets.** If the logo changed, run `node deploy/scripts/make-icons.js`. If fonts changed, run `npm run fonts:fetch` and update `CREDITS.md`.
6. **Docker.** `docker compose up -d --build`, then `curl http://localhost:3018/healthz`. The image health check does the same.
7. **Desktop and Android** (only when shipping them): `npm run build:win` and `npm run build:android`. Test the installer or APK on real hardware and record the result in `FEATURES.md`.
8. **Tag and push** according to the repo's branch policy. Do not push untested builds to the production server.

## 10. Docker and production notes

- **Dev image.** `docker-compose.yaml` builds the root `Dockerfile` and publishes `3018:3018`. The data volume is `stagesync_data` mounted at `/app/stagesync-data`.
- **Image.** `node:24-bookworm-slim`, runs as the `node` user, installs production dependencies only, and includes headless LibreOffice by default (`--build-arg WITH_LIBREOFFICE=false` removes it, saving about 600 MB). The health check calls `/healthz`.
- **Prod stack.** `deploy/docker-compose.prod.yaml` runs StageSync plus Caddy. StageSync is not published to the host. Caddy handles HTTPS for `stagesync.ohmcodes.com` on ports 80 and 443. The compose file sets `PUBLIC_URL`, `TRUST_PROXY=1`, `NODE_ENV=production` and the data volume. Values under `environment:` win over the same keys in `.env`.
- **Volume naming.** The data volume is `stagesync_data` (Docker name) and `stagesync-data` (folder name). Do not rename it to a generic name such as `data`. Other containers on the same host use generic names, and a clash would expose or overwrite StageSync data.
- **Port.** 3018 everywhere: the app, the Dockerfile, the compose files, Electron's local server and the Caddy and nginx upstreams.
- **Backups.** Back up the `stagesync_data` volume. `deploy/README.md` §1 has the commands. Stop the app first for a consistent SQLite copy.
- **Proxy.** Behind Caddy or nginx, set `TRUST_PROXY=1`. Without it, client IPs are wrong and secure cookies may not be set. The rate limits and PIN lockouts also key on the client IP, so without it every client shares the proxy's limit. nginx needs WebSocket upgrade headers and a long read timeout (`deploy/nginx/stagesync.conf` already sets both).
- **Single process.** Live state lives in memory, one `LiveRoom` per deck, in the server process. Run one StageSync process per data directory. Running two processes against the same data would give each its own live state.
