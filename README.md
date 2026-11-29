# StageSync

**Present together, in perfect sync.** StageSync is an online multi-control presenter: an OBS-style back-crew studio, a presenter console and a projector output that stay in sync over the network, with a PowerPoint-style slide editor and a Prezi-style canvas mode.

> The GitHub repository is **Node.StageSync**.

## Feature highlights

- **Slide editor.** Text, shapes, images, video, audio, charts, tables, code, icons and SVG. Groups, animations (entrance, emphasis, exit, motion), transitions, and a canvas (zoom world) mode.
- **Templates.** Themes, 29 backgrounds, layouts, temp-slide templates, text-style presets, graphics and demo decks, with a self-hosted font set.
- **Back-crew studio.** Preview → Take → Program with transitions, auto-follow, hold edits, blackout, freeze, hold screen, lower third, ticker, countdown, clock, logo, crew messages and a presenter timer.
- **Temp slides.** Break, sponsor and Q&A interruptions outside the running order, with a clear Next/Prev return rule.
- **Presenter console.** Current and next slide, notes, timer, messages, swipe, jump-to-slide, PIN protected.
- **Projector output.** `/live` is a clean full-screen output. The Windows app can put it on any display.
- **Import and export.** PowerPoint, OpenDocument, Keynote, PDF, Markdown, images and StageSync files in; PowerPoint, OpenDocument, PDF, offline HTML player, StageSync backup and JSON out.
- **Stats.** Time on each slide, session time, CSV export.
- **Secure by default.** Edit keys are stored hashed, wrong PINs and keys are rate-limited, uploaded media is sandboxed and every screen runs under a script CSP.
- **Installable.** PWA, Windows desktop app (Electron), Android app (Capacitor or Trusted Web Activity).

## Screens

Every deck has a public code (the token). Each screen is a URL under it.

| URL | Screen | Who | Access |
|---|---|---|---|
| `/` | Home: create, import, demos and themes | everyone | public |
| `/<token>/editor` | Slide editor and studio | the crew | edit key |
| `/<token>/presenter` | Presenter console | presenter | PIN (or edit key) |
| `/<token>/view` | Crew monitor (preview, `?follow=program` for on-air) | crew | public |
| `/<token>/live` | Projector / TV output | audience | public |

In production the base is `https://stagesync.ohmcodes.com`, for example `https://stagesync.ohmcodes.com/<token>/live`.

## How it works

1. **Create a token.** Make a deck from the home page. You get an editor link with its edit key, a presenter PIN, and the live link.
2. **Edit or import.** Build slides in the editor, or import a PowerPoint, PDF, Markdown or StageSync file.
3. **Go live.** Open `/<token>/live` on the projector. Open the studio to stage and take slides, and give the presenter the console link and PIN.

See [docs/USER_GUIDE.md](docs/USER_GUIDE.md) for the full walkthrough.

## Quick start

Requires **Node.js 22.13 or newer**.

```bash
npm install
npm run dev
```

Open **http://localhost:3017**. Decks are stored in `./stagesync-data/`. Copy `.env.example` to `.env` to change the port, the public URL, upload and import limits, creation limits, deck expiry (`DECK_TTL_DAYS`) or the LibreOffice path.

## Docker

```bash
docker compose up -d --build
```

Open **http://localhost:3017**. Data lives in the named volume **`stagesync_data`**, mounted at `/app/stagesync-data`. The image includes headless LibreOffice for legacy formats. Build without it with `--build-arg WITH_LIBREOFFICE=false`.

## Production deploy

Production runs StageSync behind Caddy with automatic HTTPS. See **[deploy/README.md](deploy/README.md)** for DNS, the production compose file, updates, backups, and the nginx alternative.

```bash
docker compose -f deploy/docker-compose.prod.yaml up -d --build
```

## Windows, Android and PWA builds

- **Windows desktop app (Electron).** `npm run build:win`. Connects to a server, or runs a local one with a LAN option. Projector output via *Open Live on display*. See `deploy/README.md` §4.
- **Android app.** `npm run build:android` builds a Capacitor APK (needs the Android SDK). A Trusted Web Activity alternative is in `deploy/android/twa`. See `deploy/README.md` §5.
- **PWA.** The web app installs from the browser. Install prompts and offline caching for the shell are in `public/js/pwa.js` and `public/sw.js`.

## Default hotkeys

Bindings are per browser and can be changed in the studio's **Hotkeys** tab.

| Action | Keys |
|---|---|
| Next slide or step | → · D · Space · Page Down · Enter · left click (projector with `?control=1`) |
| Previous slide or step | ← · A · Page Up · right click (projector with `?control=1`) |
| First slide | Home |
| Last slide | End |
| Toggle blackout | B · . (period) |
| Toggle fullscreen | F |
| Take (studio) | T |
| Toggle hold screen | H |
| Toggle freeze | Z |

Presentation clickers that send Page Up and Page Down work out of the box.

## Supported formats

| Direction | Format | Extensions | Notes |
|---|---|---|---|
| Import | PowerPoint | `.pptx` `.ppsx` `.potx` `.pptm` | native, no LibreOffice needed |
| Import | Legacy PowerPoint, Keynote | `.ppt` `.pps` `.key` | needs LibreOffice on the server |
| Import | OpenDocument Presentation | `.odp` | native, LibreOffice as fallback |
| Import | PDF | `.pdf` | each page rendered to a slide in the browser; text goes to notes |
| Import | Markdown and text | `.md` `.markdown` `.txt` | `---` separates slides |
| Import | Images | `.png` `.jpg` `.jpeg` `.gif` `.webp` `.svg` `.bmp` | one full-page slide each |
| Import | StageSync | `.stagesync` `.json` | full backup with media, or raw deck data |
| Export | PowerPoint | `.pptx` | transitions and hidden slides kept |
| Export | OpenDocument | `.odp` | needs LibreOffice on the server |
| Export | PDF | print dialog | client-side: choose "Save as PDF" |
| Export | Offline HTML player | `.zip` | standalone player with media and fonts |
| Export | StageSync | `.stagesync` | full backup, re-importable |
| Export | JSON | `.json` | raw deck data, media stays online |
| Export | PNG | `.png` | current slide, client-side, best effort |

## Metrics

Prometheus metrics are served at `GET /metrics` (prefix `stagesync_`), with a `/healthz` endpoint for health checks. Set `METRICS_TOKEN` to require a Bearer token for `/metrics`. The metric list is in [docs/API.md](docs/API.md).

## Tests

```bash
npm test
```

Runs the `node:test` suites in `test/`: the live engine, REST and socket integration, security hardening, and import/export. The LibreOffice round-trip test is skipped when LibreOffice is not installed.

## Documentation

| Document | For |
|---|---|
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | Presenters, crew and operators |
| [docs/DEVELOPER.md](docs/DEVELOPER.md) | Setup, configuration, project layout, extension guides, release checklist |
| [docs/DEV_GUIDE.md](docs/DEV_GUIDE.md) | Why the code is shaped this way, and what to change together |
| [docs/API.md](docs/API.md) | Every REST endpoint and socket event |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | The contract: deck schema, live state, socket events, renderer |
| [deploy/README.md](deploy/README.md) | Production, Docker, Electron, Android, PWA |
| [CHANGELOG.md](CHANGELOG.md) | Release history |
| [FEATURES.md](FEATURES.md) | Feature checklist and what still needs hardware testing |
| [CREDITS.md](CREDITS.md) | Font and asset credits |

## License

MIT. See [LICENSE](LICENSE).
