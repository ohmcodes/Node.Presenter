# Changelog

All notable changes to StageSync are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

- Presenter console: 📖 Scripture picker adds passages to the Temp bin (new `temp:add` socket event for presenter + crew) and can take them on air.
- Scripture slides from licensed YouVersion versions carry the version's copyright line, as YouVersion's licence requires.
- Scripture: YouVersion Platform source (`YOUVERSION_APP_KEY`). Every Bible your key is licensed for (NIV, NIrV, NASB, AMP, TPT, … plus public-domain versions) appears in the version list, loads passages from YouVersion (bible-api.com stays the fallback for public-domain ones) and supports keyword search (`search-verses`, up to 25 hits). Copyright text is returned with each passage and shown in the picker. `YOUVERSION_LANGUAGES` picks the languages.

## [Unreleased]

### Added

- **Presenter annotations.** The presenter console has a ✎ button (D key) that draws on the ON AIR slide with a stylus, a finger or a mouse: pen, highlighter, line, arrow, rectangle, ellipse and eraser, with colour, size, undo, redo and clear. Pen pressure, pen eraser end and palm rejection are supported. Each slide step keeps its own drawing. Annotations are private until the presenter presses the **📺** toggle, which shows or hides the drawing on `/live` and program monitors (`annot:set`, `state.annotation`, `functions/annotations.js`, `public/js/screens/annotate.js`).
- **NIV** in the scripture picker. The NIV is licensed, so StageSync cannot bundle or download it. Instead it is a "bank" version: you add the verses you use and they appear in the picker, with search.
- **Scripture bank.** Verses typed or pasted by the crew are stored on the server (`stagesync-data/bible/bank.json`) for any version tag (NIV, ESV, NLT …). Banked text wins over other sources for the verses it covers, and versions that exist only in the bank are listed automatically.
- **Add scripture in the editor** (Insert → Scripture…): choose version, book, chapter and verse, type or paste the message, and it is saved to the bank and placed on the slide. Pasting a whole quote ("… John 3:16 NIV") fills the fields. The studio picker has an **➕ Add verse** button too.
- Pasting a scripture that names its version into a slide's text box saves it to the bank automatically.
- API: `POST /api/decks/:token/scripture` (crew only) parses and saves typed or pasted verses.

## [0.3.0] - 2026-12-01

### Added

- Messages between the crew and the presenter, with a **Messages** tab in the studio and a message drawer (M key) on the presenter console. Choose everyone, the crew, or one person. The last 200 messages are kept for the deck and sent only to their recipients (`msg:send`, `msg:history`, `msg` events). Public screens never receive them. Messages can be up to 500 characters, with a limit of 20 per 10 seconds per socket.
- Crew safety: **Kick** a connected screen, **Block** its network for 15 minutes, 1 hour or 24 hours, and **Unblock** from the Crew tab (`crew:kick`, `crew:blocks`, `crew:unblock`). Blocks never apply to edit-key holders.
- Rotate the presenter PIN or the edit key from the Crew tab (`deck:rotate`). A new PIN removes the presenters who used the old one. A new edit key removes the other crew screens.
- Screens removed or blocked get a notice (`kicked`). A deleted deck tells its screens first (`deck:deleted`) and shows "This presentation was deleted".
- Overlay preview: `overlay:set` with `target: 'preview'` stages an overlay for the crew only (`state.previewOverlays`). Preview, Live and Hide buttons per overlay, and **Take all overlays to live** (`overlay:take`).
- Overlay positions: a 3 × 3 picker for each overlay. Lower third and logo can take a picture from the media library or a web address. The ticker can run at the top, middle or bottom, with its own label. Clock and countdown in the same place stack.
- Step notes: a slide can use **Per click step** notes (`notesMode: 'steps'`, `stepNotes`). The presenter shows the note for the current step, with the whole-slide notes collapsed beneath.
- Element list in the Design tab: select, show or hide, lock, reorder, duplicate, delete and rename elements. Hidden elements stay visible and faded on the editor canvas, and are skipped everywhere else.
- Collapsible animation rows grouped by click step, with Collapse all and Expand all.
- **Insert into running order** on a temp slide card. It copies the slide after the slide on air, or after a chosen slide number, with a fresh id.
- The studio explains TAKE (with the transition) and CUT (instant), with a **? How it works** panel.
- Touch gestures on the presenter console, `/live` and `/view`: swipes, two-finger tap, long press, double tap and optional tap zones. Each can be turned on or off and assigned an action in the Hotkeys tab (Touch section). A touch bar on `/live` with an auto, on or off setting.
- Template pagination (10, 20, 30, 50 or 100 per page) on the home gallery and the editor's Presentations tab. The choice is remembered on the device.
- **Continue presentation** card on the home page for the most recent deck, with Editor, Studio, Presenter and Live buttons. Decks you can administer on this device can be deleted from the recent list.
- Scripture for temp slides: a **📖 Scripture** picker in the Temp bin, with versions KJV, WEB, ASV, BBE, YLT, Darby, WEB British and BSB (public-domain only), a passage or reference search, keyword search on downloaded versions, a layout choice, verses per slide, and **Add to temp bin** or **Add & take now**.
- Scripture API: `GET /api/bible/versions`, `/books`, `/passage` and `/search`, rate limited by `RATE_LIMIT_BIBLE_PER_MIN`. Offline translations are downloaded with `npm run bible:fetch`.
- `GET /api/decks/:token/summary` for the home page card.
- Site admin page at `/admin` and `/api/admin/*`, enabled by `ADMIN_KEY`. It lists and deletes decks, and moderates community templates.
- 16 new demo decks (42 in total) and a Worship category. 22 new temp slides (34 in total) in the Worship and Interactive categories.
- Environment variables `ADMIN_KEY` and `RATE_LIMIT_BIBLE_PER_MIN`.

### Changed

- `state.message.by` and `state.crewMessage.by` are objects (`{ id, role, name }`), not strings.
- The public and presenter views of `state` are built by one function (`stateFor`). `previewOverlays` is removed for presenter and public screens.
- Auto-follow also moves program when a click step is stepped in preview, so the animations play live.
- The Design tab shows the quick-insert buttons when nothing is selected, instead of repeating the Slide tab.
- The community template list accepts up to 100 per page.
- The community template categories and the demo categories include Worship.

### Fixed

- Temp bin cards overlapped each other. The grid now lays them out without overlap.
- Auto-follow ignored click steps in a slide. Stepping now moves program as well.
- The presenter's REST state (`GET /api/decks/:token/state`) could include `previewOverlays`. It no longer does.
- The Design tab duplicated the Slide tab.
- A temp slide could appear on air from **Preview**. This happens while Auto-follow is on, and is now explained by a warning in the Temp bin and in the docs.

## [0.2.0] - 2026-11-30

### Added

- Presenter countdown: a countdown target set from the studio (`timer` action `target`, clamped to 24 h). The presenter console shows the remaining time, pulses red in the last 10 percent, and counts overtime as +m:ss. Presets run from 5 to 60 minutes, plus a custom length.
- Presenter layouts (balanced, notes focus, live focus, next focus, notes only), saved per device.
- Blackout, freeze and hold buttons on the presenter console, with the keys B, Z and H.
- Two-way messages: the presenter sends the crew a message (`message:crew`, `state.crewMessage`), with a pulsing banner, a highlighted Presenter tab and an optional beep. The presenter's ✉ Crew button offers editable quick messages.
- Editable canned crew messages per deck (add, edit, remove, reset).
- Temp slides: Edit button on each Temp bin card, inline main text, countdown minutes (1, 5, 10, 15), and a Take + countdown overlay action. New built-in temp slides (starting soon, lunch break, welcome back, thank you, poll or scan QR) in Breaks, Info, Sponsor and Closing categories.
- Save a deck as a template (`POST /api/decks/:token/templates`), private-link or public, with a one-time delete key and its own rate limit. Community gallery (`GET /api/templates/community`) and template links (`/?template=<id>`). Deck template id `user:<id>`, and `blank`.
- Gallery Presentations tab: blank deck, 26 demos with categories and descriptions, community templates, category chips and search.
- Share dialog: live, crew monitor and presenter links with QR codes (`GET /api/decks/:token/share-kit`), an optional PIN in the presenter link, copy link, native share and social buttons (WhatsApp, Telegram, Messenger, X, Facebook, LinkedIn, Email, SMS). The editor link is never included.
- Viewer download: a self-contained HTML copy of the presentation (`GET /api/decks/:token/public/html`) with no notes, hidden or temp slides. The crew can turn it off with `settings.publicDownload`.
- Viewer menu (⋯) on `/view` and `/live`: Download, Review (autoplay 3 to 60 seconds, play, pause, previous, next, arrow keys) and Copy link.
- Help page at `/help`, with a ? button on every screen.
- Ten animated SVG backgrounds and ten animated themes, with Try on, Apply and Cancel in the editor.
- Animation effects: entrance (slide with blur, rise, drop, flip in, swing, rotate in, letter by letter, wave), emphasis (glow pulse, heartbeat, float, rubber band, swing, wave). Exits mirror the entrances.
- Text effects: rainbow, shimmer, neon flicker and glow pulse.
- Transition preview (▶ Preview transition) in the Slide and Deck panels.
- Accent preset dropdown on every screen.
- Landing page: Blank first, category chips and search, real thumbnails, an Open a deck box (code or link to the editor, studio, crew monitor, presenter or live output), Help and GitHub in the navigation, and a footer with the support links.
- Demo video recorder (`npm run demo:video`) and README screenshots (`npm run screenshots`).
- Environment variables `MAX_TEMPLATE_KB` (2048), `MAX_TEMPLATES_PER_DECK` (50) and `RATE_LIMIT_TEMPLATES_PER_HOUR` (20).

### Changed

- Presenter access widened to three studio switches: blackout, freeze and hold (`PRESENTER_SET_KEYS`). All other `studio:set` keys stay crew-only.
- The default port is 3018 everywhere (the code, Docker, compose, Electron and the docs).
- "OBS" wording removed. The studio is described as a broadcast-style live studio.
- The "Futuristic effects" card on the landing page is replaced by "Temp slides and overlays".
- Sponsor temp slide has a clean "Your logo" placeholder.
- Demo decks, themes, backgrounds, layouts, temp slides and text styles were expanded and given categories and descriptions.

### Fixed

- Overlays (lower third, ticker, clock, countdown and logo) did not show on the presenter's ON AIR monitor. The monitor now mirrors overlays, blackout, hold and freeze.
- Temp bin cards overflowed the studio panel. The layout now fits.
- The sponsor placeholder looked broken. It now shows a clean "Your logo" card.

## [0.1.0] - 2026-11-29

First release. StageSync is an online multi-control presenter: an OBS-style studio, a presenter console and a projector output that stay in sync, with a slide editor and a canvas mode.

### Added

**Server and live engine**
- Node.js server (Express 5, Socket.IO 4) with a tiny `server.js` entry point and modular `libs/`, `routes/` and `functions/` folders.
- Live engine (`functions/liveState.js`) with preview, program, take, cut, previewMode `next`/`manual`, auto-follow, hold edits, push edits, freeze, blackout, hold screen, overlays, crew messages and a presenter timer.
- Temp (interstitial) slides outside the running order, with a `returnTo` rule: Next goes to the slide after the one that was on air (or back to it, with the `resume` setting), and Prev goes back.
- Per-deck room hub (`functions/roomHub.js`) that broadcasts state, deck changes and presence, and strips speaker notes and crew messages for public clients.
- Access model with three levels: public (output), presenter (PIN) and crew (edit key). Edit keys are stored as SHA-256 hashes. PINs and key checks are compared in constant time. Credentials can come from a header, a query string or an httpOnly cookie.
- Data layer on Node's built-in `node:sqlite` (WAL mode), with one JSON document per deck and a `live_state` table so the projector returns to the same slide after a restart.
- Stats per slide (time on air and view counts) with a CSV export.
- Prometheus metrics at `/metrics`, protectable with `METRICS_TOKEN`, and `/healthz`.
- Configuration through environment variables (`PORT`, `HOST`, `PUBLIC_URL`, `TRUST_PROXY`, `DATA_DIR`, `CORS_ORIGINS`, `METRICS_TOKEN`, `MAX_UPLOAD_MB`, `SOFFICE_PATH`, `LOG_LEVEL`).
- Media uploads (images, video, audio, PDF and fonts) served from `/media/<token>/` under a sandbox Content Security Policy.

**Screens**
- Landing page: create a deck, start from a demo or theme, import a file, join as presenter, and see recent decks.
- Slide editor with a PowerPoint-style canvas: text, shapes, images, video, audio, embeds, code, charts, tables, icons and SVG graphics.
- Editor features: grouping, z-order, alignment and snapping, undo and redo, rich text, emoji and stickers, sections, a slide list with drag-to-reorder, hide, duplicate and move.
- Animations: entrance, emphasis, exit and motion effects, click, with-previous and after-previous triggers, delays and durations, and an animation panel with play order and preview.
- Transitions: cut, fade, slide, zoom, flip, blur, wipe and morph, set per deck, per slide or per take.
- Canvas (Prezi-style zoom world) mode, with a frame position per slide and an automatic grid when no position is set.
- Template gallery: 7 themes, 29 backgrounds (SVG and CSS gradients), 16 layouts, 7 temp-slide templates, text-style presets, graphics and demo decks.
- Temp bin in the editor, with templates and copy to and from the running order.
- Back-crew studio: Preview and Program monitors, a TAKE and CUT control, a transition picker, a slide strip, toggles (ON AIR, auto-follow, hold edits, blackout, freeze, hold screen), overlays (lower third, ticker, countdown, clock, logo), crew messages with canned replies, a presenter timer, a crew presence list, stats and hotkey settings.
- Presenter console: current and next slide, speaker notes with text size control, timer, clock, message banner, swipe and keyboard navigation, a jump-to-slide grid, and a PIN prompt.
- Projector output `/live` and crew monitor `/view` (`?follow=program` follows the on-air slide), both full-screen, with a wake lock.
- Share dialog with QR codes for the live, monitor and presenter links, and the PIN. The editor link is never shown there.
- Light and dark themes with an accent colour picker.

**Rendering**
- One shared slide renderer (`public/js/render/renderer.js`) used by the editor, the studio monitors, the presenter, the monitor, the projector, thumbnails, the PDF and PNG exports, and the offline player.
- Text effects (neon, gradient, outline, extrude, chrome, glitch, long shadow, curved, typewriter, highlight), text styles, text transform, and live clock and countdown text.
- Fallback stage (`public/js/screens/stage-fallback.js`) if the renderer fails to load.

**Import**
- PowerPoint (`.pptx`, `.ppsx`, `.potx`, `.pptm`), native parser with transitions, notes and theme colours.
- OpenDocument (`.odp`), native parser, with LibreOffice as a fallback.
- Legacy formats (`.ppt`, `.pps`, `.key`, and other formats LibreOffice reads), converted through LibreOffice when it is installed.
- PDF: each page rendered in the browser with pdf.js at 1920 px, and the page text added to the notes. A server-side text-only fallback is included.
- Markdown and plain text (`---` separates slides, `Note:` starts speaker notes).
- Images (`.png`, `.jpg`, `.gif`, `.webp`, `.svg`, `.bmp`), one slide each.
- StageSync formats: `.stagesync` (zip backup with media) and `.json`.
- Import into a new deck, append to the running order, or replace the running order.

**Export**
- PowerPoint (`.pptx`) with transitions and hidden slides.
- OpenDocument (`.odp`) through LibreOffice.
- PDF through the browser's print view.
- Offline HTML player (`.zip`), which works without a server.
- StageSync backup (`.stagesync`) and JSON (`.json`).
- PNG of the current slide.

**Platforms and deployment**
- Installable PWA with a web app manifest, icons, a service worker, and an install prompt.
- Windows desktop app (Electron): remote or local server mode, a LAN option, a projector kiosk on any display, screen deep links, and an installer and portable build.
- Android app (Capacitor) with a direct, launcher or keep-awake mode, and a Trusted Web Activity alternative (Bubblewrap).
- Dockerfile (Node 24, non-root, health check) and `docker-compose.yaml` with the named volume `stagesync_data`.
- Production compose stack with Caddy for automatic HTTPS, and an nginx alternative config.
- Scripts to fetch the self-hosted fonts and to regenerate icons.

**Fonts and assets**
- 26 self-hosted open-licence fonts (SIL OFL 1.1), listed in `CREDITS.md`.
- Original templates, graphics, logo and demo media, all under the project's MIT licence.

**Documentation and tests**
- README, user guide, developer guide, copilot design guide, API reference, architecture contract, changelog, feature checklist and deploy guide.
- Automated tests with `node:test`: the live engine, REST and socket integration, and import and export round trips.

### Security
- Upload types are checked. Uploaded media is served under a sandbox CSP with `nosniff`, so uploaded SVG or HTML cannot run script on the app origin.
- Edit keys are stored as SHA-256 hashes and compared in constant time.
- Credentials are kept in httpOnly cookies, and secrets are moved out of the address bar after the first load.
- Public clients never receive speaker notes or crew messages.
- Text and speaker notes are sanitised before they are shown.
- Wrong PINs and edit keys are rate-limited per deck and client IP: 10 failures lock that pair for 15 minutes (HTTP `429` with `Retry-After`). Socket joins are refused with `locked: true`, and a socket that fails five joins is disconnected.
- Creating decks (`POST /api/decks`, `POST /api/import`) is limited per IP (`RATE_LIMIT_CREATE_PER_HOUR`, default 30 an hour).
- `?k=` is accepted only on the HTML page routes. The API never reads it, so keys stay out of API access logs. `/metrics` accepts only an `Authorization: Bearer` header.
- HTML screens send a Content-Security-Policy that allows scripts only from the app origin. Inline scripts do not run.
- Settings IPC in the Electron app is reachable only from the settings window (`preload-settings.js` plus a sender check in `main.js`).
- The public import is capped at `MAX_PUBLIC_IMPORT_MB` (50 MB), and an archive that expands to more than 300 MB is refused with `413`, counted while inflating.
- `deck:replace` ignores a client-sent `media` list. The server keeps its own.

### Fixed
- Single-slide edits send a `deck:slide` patch instead of the whole deck, and `sync.js` applies it to each screen's copy. The full deck goes out only for structural changes and REST writes.
- `deck:replace` with a stale `baseVersion` is refused (`stale`), so a slow client no longer overwrites newer edits. A `deck.slides` value that is not an array is refused.
- Public decks and public screens no longer receive hidden slides, and a slide that becomes hidden is removed from them.
- Guarded socket events answer `Deck deleted` once the deck is gone, and `slide not found` for an unknown slide id.
- Temp slides: a hidden return point is skipped by Next, click steps on a temp slide play before Next leaves it, deleting the on-air temp slide returns to its return point, and Next or Prev leave a temp preview.
- Live countdowns count from the server's start time (`programSince`). Held edits survive a restart without reaching `/live`.
- `DELETE /api/decks/:token` disconnects every open screen of the deck.
- `GET /api/decks/:token/state` no longer loads a room into memory.
- `DECK_TTL_DAYS` works. An hourly cleanup removes idle decks, their media and their stats. It was read but never used.
- The service worker is network-first for `/public/js/` and `/public/css/`, so a deploy is not hidden behind stale modules.
- Imports return `503` with `Retry-After` when the queue is full, and LibreOffice conversions have a queue limit of 3.
