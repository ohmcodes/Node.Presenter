# StageSync feature checklist

**Legend**

- ✅ built and covered by the code or the automated tests
- 🧪 built, but needs testing on real hardware or with the platform SDK (the Electron build, the Android APK and the Trusted Web Activity)
- ❌ not built yet (listed so the gap is visible)

Status reflects the code at version 0.1.0. A ✅ means the feature exists and is wired end to end. It does not mean every browser, device or file has been checked by hand. See `docs/DEVELOPER.md` §8 for what the tests cover and what they do not.

---

## 1. Decks, access and sharing links

- ✅ Create a deck with a token, an edit key and a presenter PIN (`POST /api/decks`)
- ✅ Three access levels: public (output), presenter (PIN) and crew (edit key)
- ✅ Edit key stored as a SHA-256 hash, compared in constant time
- ✅ httpOnly cookies for the edit key and the PIN (90 days)
- ✅ Secrets in links (`?k=`, `?pin=`) moved into cookies and removed from the address bar
- ✅ PIN and edit key lockout: 10 wrong tries lock the pair for 15 minutes (`429` with `Retry-After`)
- ✅ Per-IP limit on creating decks (`RATE_LIMIT_CREATE_PER_HOUR`, default 30 an hour)
- ✅ Speaker notes and crew messages removed for public clients
- ✅ Recent decks on the home page (stored per browser)
- ✅ Join as presenter from the home page (code and PIN)
- ✅ Delete a deck (crew, removes its data and media)
- ✅ Share dialog with live, monitor and presenter links, QR codes and the PIN (the editor link is never shown)
- ✅ Presence list of connected screens (role, name, access, latency)
- ❌ Changing the PIN after creation (no endpoint yet)
- ✅ Deck expiry: `DECK_TTL_DAYS` deletes idle decks hourly (a deck with a screen connected is kept)

## 2. Slide editor

- ✅ Slide list with drag-to-reorder, sections, hide and show, duplicate, move, copy to temp bin and delete
- ✅ Canvas with selection handles, resize, rotate, Shift to keep the ratio and Alt to skip snapping
- ✅ Undo and redo
- ✅ Copy, cut, paste and duplicate, with Ctrl shortcuts
- ✅ Group and ungroup (Ctrl+G and Ctrl+Shift+G)
- ✅ Z-order: front, back, forward and backward
- ✅ Alignment and distribution helpers
- ✅ Per-slide background, transition, auto-advance seconds and notes
- ✅ Deck settings: default background, default transition, theme, heading and body fonts, accent, mode (slides or canvas) and temp return rule
- ✅ Apply a setting to all slides
- ✅ Autosave: per-slide edits (about 250 ms), structural edits (about 200 ms), and a save on page leave
- ✅ Remote edits merged without overwriting a slide that is being typed into
- ✅ Editor edit and studio tabs in one page
- ✅ Phone notice (the editor is built for wide screens)

## 3. Elements

- ✅ Text (rich text, headings, bullet lists), with effects: neon, gradient, outline, extrude, chrome, glitch, long shadow, curved, typewriter and highlight
- ✅ Text styles (preset list), text transform (uppercase, lowercase, capitalize)
- ✅ Live text: clock and countdown (`props.live`)
- ✅ Shapes: rectangle, ellipse, triangle, star, arrow, line, callout, hexagon and polygon
- ✅ Images, with fit options
- ✅ Video and audio, with autoplay, loop, mute, controls and start and end times
- ✅ Embeds (web pages in an iframe)
- ✅ Code blocks with a language setting
- ✅ Charts: bar, line and pie
- ✅ Tables
- ✅ Icons and SVG graphics from the graphics catalogue
- ✅ Emoji and stickers
- ✅ Element group id (editor grouping)

## 4. Animations and transitions

- ✅ Entrance effects: fade, fly (by direction), zoom, pop, spin, bounce, wipe, blur and typewriter
- ✅ Emphasis effects: shake, pulse, spin, bounce, zoom, fade and blur
- ✅ Exit effects, leaving in the opposite direction of the fly effects
- ✅ Motion along a path (offsets in stage pixels)
- ✅ Triggers: on click (a new step), with previous and after previous, with delay and duration
- ✅ Play order in the animation panel (`order`)
- ✅ Click steps shown in the presenter counter and step tracking
- ✅ Preview animations in the editor
- ✅ Transitions: cut, fade, slide left and up, zoom, flip, blur, wipe and morph
- ✅ Transition override for the next take (studio)

## 5. Canvas (Prezi-style) mode

- ✅ Deck mode switch: slides or canvas
- ✅ One zoom world with a frame per slide
- ✅ Camera glides to the on-air frame
- ✅ Per-slide frame position, scale and rotation
- ✅ Automatic four-wide grid when no frame is set
- ✅ Canvas demo deck

## 6. Templates and gallery

- ✅ Seven themes
- ✅ 29 backgrounds (SVG and CSS gradients), with category and tone
- ✅ 16 layouts
- ✅ Seven temp-slide templates (four are added with a theme)
- ✅ Text-style presets
- ✅ Graphics catalogue (callouts, arrows, badges, frames, dividers, HUD elements, icons)
- ✅ Demo decks (a canvas-mode demo, a tour and a live-event demo)
- ✅ Media library per deck (upload, list and delete, with a size limit)
- ✅ Template gallery from the editor's File menu

## 7. Fonts

- ✅ 26 self-hosted open-licence families (SIL OFL 1.1), listed in `CREDITS.md`
- ✅ Fonts loaded per deck (`@font-face`)
- ✅ Fetch script for the self-hosted fonts (`npm run fonts:fetch`)

## 8. Temp slides (interruptions)

- ✅ Temp bin in the editor, kept outside the running order
- ✅ Take a temp slide now, or preview it and take it
- ✅ Next and Prev return rule (`returnTo`), with the `next` and `resume` settings
- ✅ Stacked temp slides keep the original return point
- ✅ Banner in the studio and presenter showing where Next goes
- ✅ Copy a slide to the temp bin, and copy a temp slide into the running order
- ✅ Click steps on temp slides (Next plays them before leaving)
- ✅ Deleting the on-air temp slide returns to the slide it interrupted
- 🧪 Hidden return point: the server skips it, but the presenter's "Next → N" label can disagree (see DEV_GUIDE §12)

## 9. Studio (back crew)

- ✅ Preview and Program monitors
- ✅ TAKE and CUT
- ✅ Transition picker and duration (per take)
- ✅ Preview previous and next, and program first, previous, next and last
- ✅ Slide strip: click to preview, double-click to take
- ✅ ON AIR flag (stats recorded only while on air)
- ✅ Auto-follow: a preview pick goes straight to program
- ✅ Hold edits, with Push edits and a pending indicator
- ✅ Blackout, freeze and hold screen, with keys (B, Z and H)
- ✅ Overlays: lower third, ticker, countdown, clock and logo
- ✅ Crew messages to the presenter, with canned replies
- ✅ Presenter timer control
- ✅ Crew presence with latency colours
- ✅ Stats tab
- ✅ Hotkeys tab (rebind keys and mouse buttons)
- ✅ Live window button (opens the projector output in a window)
- ✅ Share button

## 10. Presenter console

- ✅ Current and next slide, with the counter and steps
- ✅ Speaker notes with text size control
- ✅ Timer (start, pause and reset) and a clock
- ✅ Message banner, with dismiss
- ✅ Prev and Next buttons, keyboard, clicker and swipe navigation
- ✅ Jump to any slide or temp slide from a grid
- ✅ Badges for temp on air, blackout, freeze, hold and off air
- ✅ PIN prompt, and a light and dark theme toggle
- ✅ Keeps the screen awake

## 11. Projector and monitor output

- ✅ `/live` full-screen program output, display only by default
- ✅ `?control=1` enables mouse navigation on the projector window
- ✅ Last frame kept while disconnected, reconnects by itself
- ✅ Blackout, hold screen and overlays drawn on the output
- ✅ Freeze keeps the current picture
- ✅ Fullscreen with F, and a fullscreen hint
- ✅ Screen wake lock (where the browser allows it)
- ✅ `/view` crew monitor, showing the preview by default, or the on-air slide with `?follow=program`
- ✅ Monitor shows the next slide and status flags
- 🧪 Projector kiosk on a chosen display (Electron, *Open Live on display*)

## 12. Hotkeys and clickers

- ✅ Default bindings for next, previous, first, last, blackout, fullscreen, take, hold and freeze
- ✅ Rebind per browser (keys and mouse buttons), reset to defaults
- ✅ Presentation clickers (Page Up and Page Down) work out of the box
- ✅ Keys ignored while typing in a text field

## 13. Import

- ✅ PowerPoint (`.pptx`, `.ppsx`, `.potx`, `.pptm`), native parser
- ✅ OpenDocument Presentation (`.odp`), native parser
- ✅ Legacy formats (`.ppt`, `.pps`, `.key` and others) through LibreOffice, when installed
- ✅ PDF, rendered page by page in the browser, with page text in the notes (up to 500 pages)
- ✅ PDF text-only fallback on the server
- ✅ Markdown and plain text (`---` separates slides, `Note:` starts notes)
- ✅ Images, one slide each (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`)
- ✅ StageSync backup (`.stagesync`) and JSON (`.json`)
- ✅ Import as a new deck, append to the running order, or replace it (API)
- ✅ Warnings reported after import
- ✅ Upload size limit and file type checks (magic bytes)
- ✅ Public import capped at `MAX_PUBLIC_IMPORT_MB` (50 MB by default); archives that unpack to more than 300 MB are refused
- ✅ Import queue: 2 at a time, 20 waiting, then `503` with `Retry-After`; LibreOffice queue capped at 3

## 14. Export

- ✅ PowerPoint (`.pptx`) with transitions and hidden slides
- ✅ OpenDocument (`.odp`) through LibreOffice
- ✅ PDF through the browser's print view
- ✅ Offline HTML player (`.zip`), works without a server
- ✅ StageSync backup (`.stagesync`), re-importable
- ✅ JSON (`.json`)
- ✅ PNG of the current slide (best effort)
- ✅ Export warnings sent in a response header

## 15. Stats

- ✅ Time on each slide and view counts, recorded while the show is on air
- ✅ Session time and on-air time
- ✅ CSV download

## 16. Appearance

- ✅ Light and dark UI themes
- ✅ Accent colour picker (per browser)
- ✅ Deck themes (seven) and per-deck accent and fonts

## 17. Platforms

- ✅ Installable PWA: manifest, icons, service worker, install prompt
- ✅ Service worker caching rules (`/public/js` and `/public/css` network-first, assets cached, API and media never cached)
- 🧪 Windows desktop app (Electron): remote server or local server mode, LAN sharing, projector kiosk, deep links, menus, installer and portable build
- ✅ Settings IPC is reachable only from the settings window (sender check, `preload-settings.js`)
- 🧪 Android app (Capacitor APK): direct mode, launcher mode, keep-awake on the Live screen
- 🧪 Trusted Web Activity (Bubblewrap) for the Play Store

## 18. Deployment and operations

- ✅ Dockerfile (Node 24, non-root user, health check)
- ✅ `docker-compose.yaml` with the named volume `stagesync_data` and port 3017
- ✅ Production compose stack with Caddy (automatic HTTPS)
- ✅ nginx alternative configuration (WebSocket upgrade, 200 MB uploads, long timeouts)
- ✅ Content-Security-Policy on HTML screens (scripts from the app origin only); media served under a sandbox CSP
- ✅ Hourly cleanup of idle decks (`DECK_TTL_DAYS`)
- ✅ Health endpoint `/healthz`
- ✅ Prometheus metrics at `/metrics`, optionally protected by a token
- ✅ Backup and restore commands for the data volume (`deploy/README.md`)
- ✅ Environment variables documented (`.env.example`, `docs/DEVELOPER.md`)
- ✅ LibreOffice optional in the image (build argument)

## 19. Testing and documentation

- ✅ Live engine tests (`test/liveState.test.js`)
- ✅ Hardening tests (`test/hardening.test.js`): PIN lockout, join limits, stale writes, unknown ids, deck patches, deleted decks, room eviction, zip size guard
- ✅ REST and socket integration tests (`test/api.test.js`)
- ✅ Import and export tests, including a LibreOffice round trip when installed (`test/importexport.test.js`)
- ✅ README, user guide, developer guide, copilot design guide, API reference, architecture contract, changelog and this checklist
- 🧪 Manual testing on real projectors, TVs and phones (not yet recorded)
