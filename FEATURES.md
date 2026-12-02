# StageSync feature checklist

**Legend**

- ✅ built and covered by the code or the automated tests
- 🧪 built, but needs testing on real hardware or with the platform SDK (the Electron build, the Android APK and the Trusted Web Activity)
- ❌ not built yet (listed so the gap is visible)

Status reflects the code at version 0.3.0. A ✅ means the feature exists and is wired end to end. It does not mean every browser, device or file has been checked by hand. See `docs/DEVELOPER.md` §8 for what the tests cover and what they do not.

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
- ✅ Share dialog: optional PIN in the presenter link (`share-kit`), copy link, native share and social buttons
- ✅ Presence list of connected screens (role, name, access, latency)
- ✅ Presenter may toggle blackout, freeze and hold only (server-enforced key list, `PRESENTER_SET_KEYS`)
- ✅ Presenter → crew messages (`message:crew`), stored as `crewMessage` and stripped for public clients
- ✅ Crew ↔ presenter message log (`msg:send`, `msg:history`), delivered only to recipients, last 200 kept
- ✅ Crew kick, timed network block and unblock (`crew:kick`, `crew:blocks`, `crew:unblock`); edit-key holders are never blocked
- ✅ Rotate the presenter PIN or the edit key from the Crew tab (`deck:rotate`), removing the affected screens
- ✅ Removed and deleted screens get a clear notice (`kicked`, `deck:deleted`)
- ✅ Viewer download switch: `settings.publicDownload` (crew can turn the download off)
- ✅ Continue presentation card and deleting a deck from the recent list (this device only)
- ✅ Site admin page `/admin` (enabled by `ADMIN_KEY`): list and delete decks, moderate community templates
- ❌ Changing the PIN by REST (only the socket `deck:rotate` exists)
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
- ✅ Text effects added: rainbow, shimmer, neon flicker and glow pulse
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
- ✅ Element list (Design tab): select, show or hide, lock, reorder, duplicate, delete and rename
- ✅ Hidden elements: faded in the editor, skipped everywhere else
- ✅ Per-step speaker notes (`notesMode: 'steps'`, `stepNotes`), shown on the presenter console
- ✅ Overlay preview and take (`previewOverlays`, `overlay:take`), with 3 × 3 positions and images for lower third and logo

## 4. Animations and transitions

- ✅ Entrance effects: fade, fly (by direction), zoom, pop, spin, bounce, wipe, blur and typewriter
- ✅ New entrance effects: slide with blur, rise, drop, flip in, swing, rotate in, letter by letter and wave
- ✅ Emphasis effects: shake, pulse, spin, bounce, zoom, fade and blur
- ✅ New emphasis effects: glow pulse, heartbeat, float, rubber band, swing and wave
- ✅ Exit effects, leaving in the opposite direction of the fly effects
- ✅ Motion along a path (offsets in stage pixels)
- ✅ Triggers: on click (a new step), with previous and after previous, with delay and duration
- ✅ Collapsible animation rows grouped by click step (Collapse all, Expand all)
- ✅ Play order in the animation panel (`order`)
- ✅ Click steps shown in the presenter counter and step tracking
- ✅ Preview animations in the editor
- ✅ Transition preview (▶ Preview transition) in the Slide and Deck panels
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
- ✅ 24 themes, ten animated (categories on every theme)
- ✅ 39 backgrounds (SVG and CSS gradients), with category and tone
- ✅ 25 layouts
- ✅ 34 temp-slide templates in Breaks, Info, Sponsor, Closing, Worship and Interactive (four are added with a theme)
- ✅ Scripture temp slides: passage and keyword picker, public-domain translations, online or downloaded for offline use
- ✅ Text-style presets
- ✅ Graphics catalogue (callouts, arrows, badges, frames, dividers, HUD elements, icons)
- ✅ 42 demo decks with categories (Business, Education, Events, Marketing, Tech, Personal, Creative, Worship) and descriptions
- ✅ Blank presentation as the first gallery choice
- ✅ Media library per deck (upload, list and delete, with a size limit)
- ✅ Template gallery from the editor's File menu
- ✅ Presentations tab: blank, demos and community templates, with category chips and search
- ✅ Save a deck as a template (private link or public), with a one-time delete key
- ✅ Community gallery: search, category filter, pages of 24 (max 100), first-slide previews
- ✅ Template pagination (10, 20, 30, 50 or 100 per page), remembered per device
- ✅ Shared template links (`/?template=<id>`) and `user:<id>` as a deck template id
- ✅ Ten animated SVG backgrounds (category animated, paused in thumbnails and for reduced motion), with Try on, Apply and Cancel
- ✅ Open a deck by code or link from the home page

## 7. Fonts

- ✅ 26 self-hosted open-licence families (SIL OFL 1.1), listed in `CREDITS.md`
- ✅ Fonts loaded per deck (`@font-face`)
- ✅ Fetch script for the self-hosted fonts (`npm run fonts:fetch`)

## 8. Temp slides (interruptions)

- ✅ Temp bin in the editor, kept outside the running order
- ✅ Built-in temp slides in categories (Breaks, Info, Sponsor, Closing), with new starting-soon, lunch, welcome back, thank you and poll slides
- ✅ Sponsor card with a clean logo placeholder
- ✅ Take a temp slide now, or preview it and take it
- ✅ Next and Prev return rule (`returnTo`), with the `next` and `resume` settings
- ✅ Stacked temp slides keep the original return point
- ✅ Banner in the studio and presenter showing where Next goes
- ✅ Copy a slide to the temp bin, and copy a temp slide into the running order
- ✅ Insert into running order from a temp card (after the slide on air, or after a chosen number), with a fresh id
- ✅ Scripture picker in the Temp bin (📖 Scripture): versions, passage, keyword search, layout, verses per slide
- ✅ NIV and other licensed versions through the scripture bank: type or paste verses once, reuse them in the picker and search
- ✅ Editor Insert → Scripture…: version, book, chapter, verse and message; saved to the bank and placed on the slide. Pasted scripture that names its version is banked automatically
- ✅ Click steps on temp slides (Next plays them before leaving)
- ✅ Temp bin cards: Edit (opens the slide in the editor), inline main text and countdown minutes (1, 5, 10, 15)
- ✅ Take + countdown overlay for countdown temp slides
- ✅ Temp bin layout fixed: cards no longer overflow the studio panel
- ✅ Deleting the on-air temp slide returns to the slide it interrupted
- 🧪 Hidden return point: the server skips it, but the presenter's "Next → N" label can disagree (see DEV_GUIDE §12)

## 9. Studio (back crew)

- ✅ Preview and Program monitors
- ✅ TAKE and CUT
- ✅ Transition picker and duration (per take)
- ✅ Preview previous and next, and program first, previous, next and last
- ✅ Slide strip: click to preview, double-click to take
- ✅ ON AIR flag (stats recorded only while on air)
- ✅ Auto-follow: a preview pick, or a click step in preview, goes straight to program (with a warning in the Temp bin)
- ✅ TAKE (with transition) and CUT (instant), with a ? How it works panel
- ✅ Messages tab: history, recipient picker (everyone, crew or one person), flash and beep for presenter messages
- ✅ Crew tab: kick, timed block and unblock, and rotate the PIN or the edit key
- ✅ Hold edits, with Push edits and a pending indicator
- ✅ Blackout, freeze and hold screen, with keys (B, Z and H)
- ✅ Overlays: lower third, ticker, countdown, clock and logo, each with Preview, Live and Hide, and 3 × 3 positions
- ✅ Take all overlays to live
- ✅ Crew messages to the presenter, with canned replies
- ✅ Canned crew messages editable per deck (add, edit, remove, reset)
- ✅ Presenter messages to the crew: pulsing banner and highlighted Presenter tab
- ✅ Presenter countdown target shown in the Presenter tab
- ✅ Presenter timer control
- ✅ Presenter annotations (D key): pen, highlighter, line, arrow, rectangle, ellipse, eraser; colour and size; undo/redo; stylus pressure, palm rejection, touch and mouse; one drawing per slide step, private by default; a 📺 toggle shows or hides it live on the projector and program monitors
- ✅ Countdown target from the studio (server-side, clamped to 24 h), overtime shown as +m:ss
- ✅ Crew presence with latency colours
- ✅ Stats tab
- ✅ Hotkeys tab (rebind keys and mouse buttons)
- ✅ Live window button (opens the projector output in a window)
- ✅ Share button

## 10. Presenter console

- ✅ Current and next slide, with the counter and steps
- ✅ Speaker notes with text size control
- ✅ Timer (start, pause and reset) and a clock
- ✅ Countdown with presets (5 to 60 minutes) and custom length; last 10 percent turns red and pulses
- ✅ Blackout, freeze and hold buttons, with B, Z and H
- ✅ Message banner, with dismiss
- ✅ Message drawer (M key): history, recipient picker, unread badge
- ✅ Per-step notes: the current step's note, with whole-slide notes collapsed beneath
- ✅ Touch gestures (swipes, two-finger tap, long press, double tap, optional tap zones), configurable
- ✅ Layouts saved per device: balanced, notes focus, live focus, next focus, notes only (teleprompter)
- ✅ ✉ Crew button with the quick messages and free text
- ✅ Optional beep for new crew messages, with a mute bell
- ✅ Prev and Next buttons, keyboard, clicker and swipe navigation
- ✅ Jump to any slide or temp slide from a grid
- ✅ Badges for temp on air, blackout, freeze, hold and off air
- ✅ PIN prompt, and a light and dark theme toggle
- ✅ Keeps the screen awake

## 11. Projector and monitor output

- ✅ `/live` full-screen program output, display only by default
- ✅ `?control=1` enables mouse navigation on the projector window
- ✅ Last frame kept while disconnected, reconnects by itself
- ✅ ON AIR monitor mirrors overlays, blackout, hold and freeze (fixed: overlays did not show)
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
- ✅ Touch settings in the Hotkeys tab: each gesture on or off, with its action, and a touch bar setting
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
- ✅ Viewer download: one self-contained HTML file (`GET /api/decks/:token/public/html`), no notes, hidden or temp slides, cached per deck version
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
- ✅ Accent preset dropdown on every screen (nine presets and Custom…)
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
- ✅ `docker-compose.yaml` with the named volume `stagesync_data` and port 3018
- ✅ Production compose stack with Caddy (automatic HTTPS)
- ✅ nginx alternative configuration (WebSocket upgrade, 200 MB uploads, long timeouts)
- ✅ Content-Security-Policy on HTML screens (scripts from the app origin only); media served under a sandbox CSP
- ✅ Hourly cleanup of idle decks (`DECK_TTL_DAYS`)
- ✅ Health endpoint `/healthz`
- ✅ Prometheus metrics at `/metrics`, optionally protected by a token
- ✅ Backup and restore commands for the data volume (`deploy/README.md`)
- ✅ Environment variables documented (`.env.example`, `docs/DEVELOPER.md`)
- ✅ Template limits: `MAX_TEMPLATE_KB`, `MAX_TEMPLATES_PER_DECK`, `RATE_LIMIT_TEMPLATES_PER_HOUR`
- ✅ Scripture: `RATE_LIMIT_BIBLE_PER_MIN`; offline translations with `npm run bible:fetch`
- ✅ Site admin behind `ADMIN_KEY` (disabled and `404` when unset)
- ✅ LibreOffice optional in the image (build argument)

## 19. Testing and documentation

- ✅ Live engine tests (`test/liveState.test.js`, `test/liveRound2.test.js`, `test/presenterControls.test.js`)
- ✅ Admin, scripture, user template and client helper tests (`test/admin.test.js`, `test/bible.test.js`, `test/userTemplates.test.js`, `test/screenHelpers.test.js`)
- ✅ Hardening tests (`test/hardening.test.js`): PIN lockout, join limits, stale writes, unknown ids, deck patches, deleted decks, room eviction, zip size guard
- ✅ REST and socket integration tests (`test/api.test.js`)
- ✅ Import and export tests, including a LibreOffice round trip when installed (`test/importexport.test.js`)
- ✅ README, user guide, developer guide, copilot design guide, API reference, architecture contract, changelog and this checklist
- 🧪 Manual testing on real projectors, TVs and phones (not yet recorded)

## 20. Sharing, viewers and help

- ✅ `/help` page: five-step quick start, which screen am I on, open-a-deck box, shortcuts and FAQ
- ✅ Help button (?) on every screen
- ✅ Viewer menu on `/view` and `/live` (⋯): download, review and copy link
- ✅ Review mode: autoplay 3 to 60 seconds, play, pause, previous, next, arrow keys, Space and Esc
- ✅ `/live` menu hides until the mouse moves
- ✅ Landing footer with the donate links and © 2026 ohmcodes.com
- ✅ Landing: category chips and search for templates, real thumbnails, and an Open a deck box
- ✅ Demo video recorder (`npm run demo:video`) and README screenshots (`npm run screenshots`)
