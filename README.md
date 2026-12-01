# StageSync

**Present together, in perfect sync.** StageSync is an online multi-control presenter: a broadcast-style back-crew studio, a presenter console and a projector output that stay in sync over the network, with a PowerPoint-style slide editor and a Prezi-style canvas mode.

> The GitHub repository is **Node.StageSync**.

## Feature highlights

- **Slide editor.** Text, shapes, images, video, audio, charts, tables, code, icons and SVG. Groups, animations (entrance, emphasis, exit, motion), transitions with a preview, and a canvas (zoom world) mode.
- **Templates.** A blank deck, 42 demo decks in eight categories (including Worship), community templates you can save and share, ten animated backgrounds and animated themes, layouts, temp slides, text styles and graphics. Fonts are self-hosted.
- **Back-crew studio.** Preview → Take → Program with transitions, auto-follow, hold edits, blackout, freeze, hold screen, overlays (lower third, ticker, countdown, clock and logo) that you preview before they go live, with 3 × 3 positions, editable crew messages, a messages tab and a presenter timer. The Crew tab can remove or block a screen, and rotate the PIN or the edit key.
- **Temp slides.** Breaks, sponsor, Q&A, worship and closing screens outside the running order, with a clear Next/Prev return rule. Edit them, insert them into the running order, set countdown minutes, or add Bible scripture with the 📖 picker.
- **Presenter console.** Current and next slide, notes (including per-click-step notes), a countdown timer with a target, five layouts (including a teleprompter view), blackout, freeze and hold, two-way messages with the crew, touch gestures, jump-to-slide, PIN protected.
- **Site admin.** An optional `/admin` page (enabled by `ADMIN_KEY`) to list and delete decks and moderate community templates.
- **Projector output.** `/live` is a clean full-screen output. The Windows app can put it on any display.
- **Sharing.** A share dialog with QR codes and copy and social buttons. Viewers can download a self-contained HTML copy of the presentation, or review it on their own screen.
- **Import and export.** PowerPoint, OpenDocument, Keynote, PDF, Markdown, images and StageSync files in; PowerPoint, OpenDocument, PDF, offline HTML player, StageSync backup and JSON out.
- **Stats.** Time on each slide, session time, CSV export.
- **Secure by default.** Edit keys are stored hashed, wrong PINs and keys are rate-limited, uploaded media is sandboxed and every screen runs under a script CSP. The presenter PIN can only toggle blackout, freeze and hold in the studio.
- **Help built in.** A `/help` page with a quick start, shortcuts and FAQ.
- **Installable.** PWA, Windows desktop app (Electron), Android app (Capacitor or Trusted Web Activity).

## Screenshots

These are generated from a running server by `npm run screenshots` (`deploy/scripts/screenshots.js`).

| | |
|---|---|
| ![Home page with the template gallery](docs/screenshots/landing.png) **Home.** Create a deck from a blank slide, a demo, a community template or a theme. | ![Template gallery](docs/screenshots/landing-templates.png) **Template gallery.** Filter by category or search. Every card has a real thumbnail. |
| ![Slide editor](docs/screenshots/editor.png) **Editor.** Build slides on the canvas, with the inspector, speaker notes and the temp bin. | ![Studio](docs/screenshots/studio.png) **Studio.** Preview a slide, then TAKE it to Program. The overlay and the ON AIR state are shown in the monitors. |
| ![Presenter console](docs/screenshots/presenter.png) **Presenter console.** Current slide, speaker notes, the next slide, timer and blackout, freeze and hold, with the lower third mirrored on screen. | ![Projector output](docs/screenshots/live.png) **Projector output.** The clean program feed for the projector or TV. |
| ![Crew monitor](docs/screenshots/view.png) **Crew monitor.** Shows the preview to the crew, and the next slide. | ![Help page](docs/screenshots/help.png) **Help.** A quick start, the screen guide, shortcuts and FAQ at `/help`. |
| ![Presenter console on a phone](docs/screenshots/presenter-mobile.png) **Presenter on a phone.** The console fits a 390 px screen, with large controls. | |

## Demo video

![StageSync demo preview](docs/media/demo-preview.gif)

The GIF above is a short preview. The full demo video, with a side-by-side view of the editor, studio, presenter and projector, and subtitles, is produced by `npm run demo:video` (see `deploy/scripts/demo-video`).

## Screens

Every deck has a public code (the token). Each screen is a URL under it.

| URL | Screen | Who | Access |
|---|---|---|---|
| `/` | Home: create, import, demos and themes | everyone | public |
| `/<token>/editor` | Slide editor and studio | the crew | edit key |
| `/<token>/presenter` | Presenter console | presenter | PIN (or edit key) |
| `/<token>/view` | Crew monitor (preview, `?follow=program` for on-air) | crew | public |
| `/<token>/live` | Projector / TV output | audience | public |
| `/help` | Help: quick start, screen guide, shortcuts and FAQ | everyone | public |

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

Open **http://localhost:3018**, or open `/help` for a quick start. Decks are stored in `./stagesync-data/`. Copy `.env.example` to `.env` to change the port, the public URL, upload and import limits, creation and template limits, scripture rate limit, the admin key (`ADMIN_KEY`, which turns on `/admin`), deck expiry (`DECK_TTL_DAYS`) or the LibreOffice path.

## Docker

```bash
docker compose up -d --build
```

Open **http://localhost:3018**. Data lives in the named volume **`stagesync_data`**, mounted at `/app/stagesync-data`. The image includes headless LibreOffice for legacy formats. Build without it with `--build-arg WITH_LIBREOFFICE=false`.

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

The presenter console uses the same B, Z and H keys for blackout, freeze and hold. Touch gestures (swipes, two-finger tap, long press) on the presenter console and the live screen can be set in the Touch section of the Hotkeys tab.

## Scripture

The 📖 Scripture picker in the studio's Temp bin builds Bible temp slides. It uses only public-domain translations, read online by default. To read and search offline, download them once on the server: `npm run bible:fetch -- kjv web`.

Licensed versions such as the **NIV** cannot be bundled, so they work through the **scripture bank**: add verses with **➕ Add verse** in the picker or Insert → Scripture… in the editor (type or paste). They are stored in `stagesync-data/bible/bank.json` and then behave like any other version, including keyword search. Make sure your church licence covers this use.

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

To refresh the screenshots, run `npm run screenshots`. It starts its own server on port 3020 with a temporary data folder, and needs Google Chrome installed.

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

## Support

If StageSync helps your work, you can support its development:

- [Patreon](https://www.patreon.com/ohmcodes)
- [PayPal](https://www.paypal.com/paypalme/ohmcodes)
- [Buy Me a Coffee](https://buymeacoffee.com/ohmcodes)

© 2026 [ohmcodes.com](https://ohmcodes.com)

## License

MIT. See [LICENSE](LICENSE).
