# StageSync (Node.StageSync)

StageSync is an online multi-control presenter. It has four screens:
- a slide editor (PowerPoint-style, plus a Prezi-style canvas mode)
- a broadcast-style back-crew studio (Preview → Take → Program)
- a presenter console
- a fullscreen projector/TV output

All four stay in sync over Socket.IO. Production runs at `https://stagesync.ohmcodes.com/<token>/<editor|presenter|view|live>`.

## Commands

| Task | Command |
|---|---|
| Install | `npm install` |
| Run (dev, auto-reload) | `npm run dev` → http://localhost:3018 |
| Run | `npm start` |
| Tests | `npm test` (node:test) |
| Fetch self-hosted fonts | `npm run fonts:fetch` |
| Docker | `docker compose up -d --build` |
| Windows app | `npm run build:win` (deploy/electron) |
| Android APK | `npm run build:android` (deploy/android, needs Android SDK) |

## Layout
- `server.js`: tiny entry point; `libs/app.js` assembles Express + Socket.IO.
- `libs/`: config, db (built-in `node:sqlite`), socket, auth, metrics, logger.
- `routes/`: REST and page routes, one file per area.
- `functions/`: business logic.
  - `liveState.js` is the live engine (preview/program/temp slides).
  - `deckStore.js` handles persistence.
  - `roomHub.js` handles broadcasting.
  - `importers/` and `exporters/` handle file formats.
- `screens/`: HTML shells. `public/`: client ES modules + CSS (no bundler). `assets/`: templates, fonts, images.
- `docs/`:
  - `ARCHITECTURE.md` is **the contract** for the deck schema, socket events and renderer API. Read it before changing either side.
  - `DEV_GUIDE.md` explains the reasoning behind the design.
  - `API.md` and `USER_GUIDE.md` cover the REST API and end-user usage.
- `deploy/`: Caddy/nginx prod compose, Electron, Android (Capacitor), scripts.

## Rules
- Keep `server.js` tiny. New logic goes in `functions/`, new endpoints in `routes/`.
- The server is authoritative for live state. Clients send intents and render the `state` they receive.
- One slide renderer (`public/js/render/renderer.js`) is used everywhere: editor, monitors, live, export.
- No front-end build step; vanilla ES modules only. Vendor libraries are served from `node_modules` via static routes.
- Port **3018**. Data lives in **`stagesync-data/`** (Docker volume `stagesync_data`), never a generic `/data`.
- Keep `README.md`, `CHANGELOG.md`, `FEATURES.md`, `CREDITS.md`, `docs/*` current with every feature.
- Fonts and graphics must be open-licensed (SIL OFL / MIT) and listed in `CREDITS.md`.

## Git
- Author: `ohmcodes <ohmcodes@gmail.com>`
- Add this trailer to each commit: `Co-authored-by: Mark-Oasan <markoasan@gmail.com>`. Do not add Claude as co-author.
- Commit and push to `origin main` automatically after each finished phase.
