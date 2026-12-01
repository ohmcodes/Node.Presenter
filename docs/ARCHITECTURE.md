# StageSync architecture and contracts

This file is the **contract** between the server and every client screen. If you change a shape here, change the code on both sides. If you change the code, change this file too.

## 1. Big picture

```
 Browser screens                            Node server (one process)
 ┌──────────────┐  Socket.IO (wss)   ┌──────────────────────────────────────┐
 │ /:t/editor   │◀──────────────────▶│ libs/socket.js  ── functions/roomHub │
 │ /:t/presenter│                    │                    └─ LiveRoom (per   │
 │ /:t/view     │   REST (https)     │                       deck, liveState)│
 │ /:t/live     │◀──────────────────▶│ routes/*  ── functions/deckStore ──── │── SQLite (node:sqlite)
 └──────────────┘                    │                                      │── stagesync-data/media/<token>/
                                     └──────────────────────────────────────┘
```

* **The server is authoritative.** Clients send intents (`nav:next`, `studio:take`). The server applies them to the `LiveRoom` and broadcasts the new `state` to everyone in the deck room.
* **Deck edits** are persisted first (`deckStore`), then `notifyDeckChanged()` broadcasts `deck` and updates the live room. A single-slide edit (`deck:slide`) goes through `notifySlideChanged()`, which sends a `deck:slide` patch instead of the whole deck. The room also refreshes the frozen `programSlide` when the on-air slide changed.
* **Production**: one server at `https://stagesync.ohmcodes.com`. Every role joins the same room for the token from any network.

## 2. Access model

| Credential | Level | Can |
|---|---|---|
| none | `public` | Read the program/preview output (`/live`, `/view`). Gets the deck and state **without notes or crew messages**. |
| PIN (6 digits) | `presenter` | Everything public, plus `nav:*`, `timer` (start, pause, reset and the countdown target), notes, and `message:crew` (presenter → crew). From `studio:set` it may toggle only `blackout`, `freeze` and `hold` (`PRESENTER_SET_KEYS` in `libs/auth.js`). Any other key answers `{ ok: false, error: 'not allowed' }`. |
| editKey | `crew` | Everything: deck edits, studio, overlays, media, import/export. |

Opening `/:token/editor?k=KEY` or `/:token/presenter?pin=PIN` stores an httpOnly cookie (`ss_key_<token>` / `ss_pin_<token>`) and redirects to the clean URL. The Socket.IO handshake sends these cookies, so `join` picks them up automatically. Clients may also pass `key`/`pin` explicitly; they are kept in `sessionStorage` (see `public/js/core/sync.js`).

Wrong PINs and keys are counted per (token, client IP). Ten failures lock that pair for 15 minutes. REST answers `429` with `Retry-After`, and socket joins are refused with `locked: true`. `?k=` is read only by the page routes. The API and the socket never take a key from a URL.

## 3. Deck schema (JSON, stored per token)

Stage coordinates are **pixels in a 1920×1080 space** (`settings.width/height`). Renderers scale them to fit.

```jsonc
Deck {
  "title": "string",
  "settings": {
    "width": 1920, "height": 1080,
    "mode": "slides" | "canvas",          // canvas = Prezi-style zoom world (uses slide.canvas)
    "theme": "neon-future",               // id from assets/templates/themes.json
    "accent": "#00e5ff",
    "fontHeading": "Orbitron", "fontBody": "Inter",
    "background": Background,             // deck default
    "transition": Transition,             // deck default
    "tempReturn": "next" | "resume",      // what Next does on a temp slide
    "loop": false,
    "publicDownload": true                // viewers may download a self-contained HTML copy (GET /api/decks/:token/public/html)
  },
  "slides": [Slide],                      // the running order
  "tempSlides": [Slide],                  // temp bin, never part of the running order
  "media": [{ "id", "name", "type": "mime", "url": "/media/<token>/<file>", "size" }]
}

Slide {
  "id": "string", "title": "", "hidden": false, "section": null | "string",
  "notes": "speaker notes (plain text / simple html)",
  "layout": "blank" | "<layout id>",
  "background": null | Background,        // null = inherit deck
  "transition": null | Transition,        // null = inherit deck
  "canvas": null | { "x", "y", "scale", "rotate" },   // frame position in canvas mode (world px). null = 4-wide grid (see frameOf)
  "duration": null | ms,                  // auto-advance
  "elements": [Element]
}

Background = { "type": "color" | "gradient" | "image" | "video" | "template", "value": "css colour | css gradient | url | template id",
               "fit": "cover" | "contain", "dim": 0..1 }

Transition = { "type": "cut" | "fade" | "slide-left" | "slide-up" | "zoom" | "flip" | "blur" | "wipe" | "morph", "duration": ms }

Element {
  "id", "type": "text" | "shape" | "image" | "video" | "audio" | "embed" | "code" | "chart" | "table" | "icon" | "svg",
  "x", "y", "w", "h", "rotate": deg, "z": int, "opacity": 0..1, "locked": false,
  "group": null | "string",                // optional: shared id of elements grouped in the editor (Ctrl+G)
  "style": {                               // css-like; every key optional
    "fontFamily", "fontSize" (px at 1920 stage), "fontWeight", "italic", "underline", "color",
    "align": "left|center|right|justify", "valign": "top|middle|bottom", "lineHeight", "letterSpacing",
    "fill", "stroke", "strokeWidth", "radius", "shadow", "padding",
    "effect": null | "neon" | "gradient" | "outline" | "extrude" | "chrome" | "glitch" | "long-shadow" | "curved" | "typewriter" | "highlight" | "rainbow" | "shimmer" | "neon-flicker" | "glow-pulse",
    // rainbow, shimmer (effectColor = base, effectColor2 = sheen), neon-flicker and glow-pulse are new in 0.2.0
    "effectColor", "effectColor2", "textStyle": "<text-style preset id>",
    "curve": -1..1,                        // bend for effect "curved" (default 0.35)
    "textTransform": "uppercase" | "lowercase" | "capitalize"
  },
  "content": "text: sanitized HTML | code: source | svg: markup | table: JSON string",
  "props": {                               // type-specific
    // shape: { "shape": "rect|ellipse|triangle|star|arrow|line|callout|hexagon|polygon", "points" }
    // image/video/audio: { "src", "fit", "autoplay", "loop", "muted", "controls", "start", "end" }
    // embed: { "src" }   code: { "language" }   chart: { "kind": "bar|line|pie", "data": [[label, value]...] }
    // icon: { "name" }   svg graphic: { "graphic": "<graphics.json id>" }
    // text (live): { "live": "clock" | "countdown", "minutes": 5 }
    //   clock shows the server time (HH:MM). countdown uses the crew countdown overlay's endsAt when one is
    //   running, otherwise it counts down `minutes` from when the element is shown.
  },
  "animations": [Animation]
}

Animation {
  "id", "kind": "entrance" | "emphasis" | "exit" | "motion",
  "effect": "fade" | "fly-left" | "fly-right" | "fly-up" | "fly-down" | "zoom" | "pop" | "spin" | "bounce" | "pulse" | "shake" | "wipe" | "blur" | "typewriter" | "path"
          // new in 0.2.0:
          // entrance: "slide-blur-in" | "rise" | "drop" | "flip-in" | "swing" | "rotate-in" | "letter-by-letter" | "wave"
          // emphasis: "glow-pulse" | "heartbeat" | "float" | "rubber-band" | "swing" | "wave"
          // exit: the entrance list, minus "wave" (exits mirror entrances)
          // letter-by-letter and wave fall back to fade / pulse on non-text elements,
  "trigger": "click" | "with" | "after",
  "delay": ms, "duration": ms,
  "path": null | [[dx, dy], ...],          // motion path offsets in stage px
  "order": null | int                      // optional play order on the slide; the animation panel writes it. Lower plays first
}
```

**Fly effects are named by the direction of motion.** `fly-up` comes up from the bottom of the stage. `fly-left` travels in from the right. This follows the PPTX import convention. An `exit` uses the opposite direction, so `fly-left` leaves to the left.
```

**Steps.** A slide's step count is the number of animations with `trigger: "click"` (`slideSteps()` in `functions/deckModel.js`). Step `n` means the first `n` click groups have played. `with` and `after` animations belong to the preceding click group. Animations before the first click (`with`/`after` at the start) play on slide entry.

## 4. Live state (server → client `state`)

```jsonc
{
  "version": int,                    // monotonically increasing; ignore older
  "onAir": bool,
  "preview":  { "slideId", "step", "temp": bool },
  "previewMode": "next" | "manual",   // next = auto "position after program"
  "program":  { "slideId", "step", "temp": bool },
  "programSlide": Slide | null,       // frozen copy of the on-air slide: /live renders THIS
  "programSince": epochMs,            // server time the program slide went on air (live countdowns)
  "returnTo": slideId | null,         // deck slide to come back to after a temp slide
  "transition": null | Transition,    // override for the next take
  "followMode": bool,                 // auto-follow: selecting preview goes straight to program
  "holdEdits": bool, "pendingEdits": bool,
  "blackout": bool, "freeze": bool, "hold": bool,
  "overlays": {
    "lowerThird": { "visible", "title", "subtitle" },
    "ticker":     { "visible", "text" },
    "clock":      { "visible" },
    "countdown":  { "visible", "endsAt": epochMs, "label" },
    "logo":       { "visible" }
  },
  "message": null | { "text", "at", "by" },     // crew → presenter (stripped for public)
  "crewMessage": null | { "text", "at", "by" }, // presenter → crew, text ≤ 500 chars (stripped for public)
  "timer": { "running", "startedAt", "elapsed", "target": null | ms },
  // timer.target > 0 is a presenter countdown: remaining = target − elapsed. Negative remaining is overtime (+m:ss).
  // Clamped to 24 h. A reset keeps the target. 0 or null clears it.
  "lastChange": { "kind", "by": {id, role, name}, "at", "transition": Transition|null, "changedSlide": bool }
}
```

**Temp slide rule.** Taking a temp slide (`studio:temp`, or taking a preview with `temp: true`) stores `returnTo` = the deck slide that was on air. If a temp slide is already on air, `returnTo` is kept. `nav:next` from a temp slide goes to the next visible deck slide after `returnTo` (or to `returnTo` itself when `settings.tempReturn === 'resume'`). `nav:prev` goes to `returnTo`, even when it is hidden.
- A temp slide has click steps like any slide. Next plays them before it leaves the temp slide.
- A hidden `returnTo` is skipped by Next, which goes to the next visible slide after it.
- Deleting the on-air temp slide falls back to `returnTo`.
- `studio:previewNext` and `studio:previewPrev` on a temp preview step through its clicks, then leave it the same way Next and Prev do.

**Persistence.** Live state is saved to `live_state` (500 ms debounce) and restored on start. While edits are held, `heldProgramSlide` is saved with it, so a restart does not push them to `/live`. It is never sent to clients.

## 5. Socket events

Every client → server event takes `(payload, ack)`. The ack is `{ ok: true, ... } | { ok: false, error }`.

| Event | Who | Payload |
|---|---|---|
| `join` | all | `{ token, role: 'editor'|'presenter'|'view'|'live', key?, pin?, name? }` → ack `{ ok, access, role, deck, deckVersion, state, serverTime }` (`needKey` / `needPin` on refusal; `locked: true` and `retryAfter` in seconds while the pair is locked out) |
| `nav:next` `nav:prev` `nav:first` `nav:last` | crew, presenter | `{}` |
| `nav:goto` | crew, presenter | `{ slideId, step?, temp? }` |
| `studio:preview` | crew | `{ slideId, step?, temp? }` |
| `studio:previewNext` `studio:previewPrev` | crew | `{}` |
| `studio:take` | crew | `{ transition? }` |
| `studio:temp` | crew | `{ slideId, transition? }`: put a temp slide straight on air |
| `studio:pushEdits` | crew | `{}`: push held edits of the on-air slide |
| `studio:set` | crew; presenter for `blackout`/`freeze`/`hold` only | `{ key: 'blackout'|'freeze'|'hold'|'followMode'|'holdEdits'|'onAir', value: bool }`. A presenter sending any other key gets `{ ok: false, error: 'not allowed' }` |
| `studio:transition` | crew | `{ transition: Transition | null }` |
| `overlay:set` | crew | `{ name: 'lowerThird'|'ticker'|'clock'|'countdown'|'logo', data: {...} }` |
| `message:send` | crew | `{ text }` (empty clears). Crew → presenter message, stored as `state.message` |
| `message:crew` | crew, presenter | `{ text }` (empty clears). Presenter → crew message, stored as `state.crewMessage`. `lastChange.kind = 'crew-message'` |
| `timer` | crew, presenter | `{ action: 'start'|'pause'|'reset'|'target', target?: ms }`. `action: 'target'` sets `timer.target` (`0` or `null` clears it). Stored in `state.timer.target` |
| `deck:slide` | crew | `{ slide, temp? }`: upsert one slide (main editing path, debounced ~250 ms client side). `slide.id` is required. Ack `{ ok, version }` |
| `deck:replace` | crew | `{ deck, baseVersion? }`: whole deck (reorder, delete, settings). `deck.slides` must be an array. A `baseVersion` that is no longer current is refused with `{ ok: false, error: 'stale', version }`. A client-sent `media` is ignored: the server keeps its own list |
| `deck:settings` | crew | `{ settings?, title? }` |
| `metrics:pong` | all | echo of `metrics:ping` payload `{ t }` |

Server → client: `state`, `deck` (`{ deck, version, slideId, by }`), `deck:slide` (`{ slideId, temp, slide, version, by }`), `presence` (`[{ id, role, name, access, rtt, joinedAt }]`, crew/presenter only), `metrics:ping`.

`deck` carries the full deck, and only `deck:replace`, `deck:settings` and REST writes send it. `deck:slide` carries the one changed slide. Crew and presenter get it with notes. Public screens get it without notes, and only when the slide is temp or visible. When a visible slide becomes hidden, public screens get a full `deck` instead. `public/js/core/sync.js` applies the patch to its copy and re-fires `deck` with `patch: true`.

Guarded events answer `{ ok: false, error: 'Deck deleted' }` once the deck no longer exists, and `slide not found` for an unknown slide id.

## 6. REST API (summary; full list in docs/API.md)

* `POST /api/decks` `{ title?, template? }` → `{ token, editKey, pin, urls }`. `template` may be `blank`, `demo:<name>`, `theme:<id>` or `user:<id>` (a saved user template)
* `GET|PUT|DELETE /api/decks/:token`, `GET /api/decks/:token/state`, `GET /api/decks/:token/share` (QR codes)
* `GET /api/decks/:token/share-kit?pin=1` (crew): live, view and presenter links with QR codes for the Share dialog. Never includes the editor link
* `GET /api/decks/:token/public/html` (public): one self-contained HTML copy for viewers. `403` when `settings.publicDownload` is false
* `POST /api/decks/:token/templates` (crew) save the deck as a user template. `GET /api/decks/:token/templates` (crew) lists the templates saved from this deck
* `GET /api/templates/community` (public) searchable list of public user templates. `GET /api/templates/user/:id` (public or private-link) one template. `DELETE /api/templates/user/:id` (delete key or crew of the source deck)
* `POST /api/decks/:token/pin` `{ pin }` → sets the presenter cookie
* `POST|GET /api/decks/:token/media`, `DELETE /api/decks/:token/media/:id`
* `GET /api/decks/:token/stats`, `/stats.csv`
* `GET /api/templates` (catalogue, including the blank deck and demo categories)
* `GET /api/config` → `{ publicUrl, version }`
* `GET /help` page (quick start, shortcuts, FAQ)
* `POST /api/import` (multipart `file`, optional `title`) creates a new deck from a file. `POST /api/decks/:token/import` (multipart `file`, `mode=append|replace`) imports into an existing deck.
* `POST /api/decks/:token/import-images` (crew; multipart `files` or JSON `images[]` as data URLs, optional `notes`, `mode`, `background`) adds one full-bleed slide per image. The browser renders PDF pages to PNG with pdf.js at 1920 px and posts them here, so PDF import keeps full visual fidelity. The server-side PDF importer (text only) is only a fallback for `POST /api/import`.
* `GET /api/decks/:token/export/:format` where format is `pptx | stagesync | html | json | odp`. **PDF is exported client-side**: Export → PDF opens a print view in the browser (choose "Save as PDF"). The route answers `400` for `pdf`. PNG of a slide is also client-side.
* `GET /healthz`, `GET /metrics` (Prometheus, Bearer `METRICS_TOKEN`)
* **Limits.** `POST /api/decks` and `POST /api/import` share a per-IP limit (`RATE_LIMIT_CREATE_PER_HOUR`, default 30 an hour). Wrong PIN or key attempts lock per (token, IP) for 15 minutes after 10 failures (`429` with `Retry-After`). Imports run two at a time, with 20 more queued, then `503`. The public import is capped at `MAX_PUBLIC_IMPORT_MB` (50). These limits live in memory, per process.
* Full request and response shapes: `docs/API.md`.

## 7. Client modules and the renderer contract

* `public/js/core/sync.js`: `connect({role})` returns `ctx` with `.on('state'|'deck'|'presence'|'denied'|'connection'|'joined')`, `.emit(event, payload) → Promise<ack>`, and the fields `.deck`, `.deckVersion`, `.state`, `.access`, `.connected`, `.ready` (joined on the current connection). Helpers: `.noteVersion(v)`, `.serverNow()` and `.toLocalTime(serverMs)` for clock-synced times. `.beforeAir` is a hook a screen may set (the editor flushes pending saves before a Take). `sync.js` itself does not call it.
* `public/js/core/hotkeys.js`: `bindHotkeys({next, prev, ...}, {mouse})`, `toggleFullscreen()`.
* `public/js/core/theme.js`: UI dark/light + accent; `mountThemeSwitcher(el)`.
* `public/js/core/api.js`: `api()`, `toast()`, `$`, `$$`, `esc`.
* **`public/js/render/renderer.js`** is the single slide renderer, used by the editor, studio monitors, presenter, view, live and the HTML export:

```js
// Creates a scaled stage inside `host` (keeps 16:9, letterboxed). Returns a Stage controller.
createStage(host, { interactive = false, fit = 'contain' /* | 'cover' */, edit = false, thumb = false }) → Stage
//   edit:  editor canvas. Disables click-step playback and canvas mode, so every element is laid out statically.
//   thumb: static thumbnail. No live timers, no media autoplay, no transitions.

Stage.render(slide, deck, { step = 0, animate = false, transition = null /* Transition */, startedAt = null })  // draws slide; with transition, crossfades/animates from the previous render. startedAt: local-clock ms the slide went on air, from which live countdown elements count (convert server times with sync.toLocalTime)
//   `slide` may be the stub { id: '__empty', elements: [] } (renders an empty stage).
//   A deck with settings.mode === 'canvas' renders the whole deck as one zoom world (see below).
Stage.setStep(step, { animate = true })     // plays/reverses click-step animations on the current slide
Stage.setBlackout(bool)
Stage.setHold(bool, deck)                   // hold / logo screen, themed by the deck
Stage.setOverlays(overlays, { now })        // now: a number (server time, ms) or a function returning it. Keeps the clock offset for clock/countdown
Stage.element(id) → HTMLElement | null      // the element's node, for editor selection handles
Stage.patchElement(el) → HTMLElement | null // rebuild one element in place (no full re-render)
Stage.placeElement(el)                      // geometry only (drag, resize, rotate preview)
Stage.toStage(clientX, clientY) → {x, y}    // screen point → stage pixels
Stage.scale                                 // current px-per-stage-pixel factor
Stage.offset                                // { x, y } letterbox offset in host pixels
Stage.step / Stage.steps                    // current step and total click steps of the slide
Stage.onLayout                              // optional callback, called after every layout pass
Stage.destroy()

renderThumb(slide, deck, { width } = {}) → HTMLElement   // static, small, scales to its box; width fixes the size
frameOf(slide, index) → { x, y, scale, rotate }          // canvas frame of a slide; falls back to the 4-wide grid
whenReady(deck) → Promise                                // resolves when the template catalogue and deck fonts are loaded
loadDeckFonts(deck)                                      // inject @font-face for fonts used by the deck
applyDeckTheme(el, deck)                                 // sets --deck-* CSS vars (bg, text, muted, accent, fonts)
```

**Canvas mode.** When `settings.mode === 'canvas'`, `render` lays out every visible slide as a frame in one world. Each frame's position comes from `slide.canvas`. A slide with no `canvas` is placed on a 4-wide grid by `frameOf` (column = index mod 4, row = floor(index / 4), 2200 px and 1300 px apart). The camera animates to the target frame. Temp slides and `edit`/`thumb` renders never use canvas mode.

Deck CSS variables (set by `applyDeckTheme`): `--deck-bg`, `--deck-text`, `--deck-muted`, `--deck-accent`, `--deck-accent-2`, `--deck-font-heading`, `--deck-font-body`.

## 8. Templates (assets/templates)

Loaded by `functions/templates.js` and served by `GET /api/templates`. Files:
`themes.json`, `backgrounds.json` (+ `backgrounds/*.svg`), `layouts.json`, `temp-slides.json`, `text-styles.json`, `graphics.json`, `fonts.json`, `demos/*.json`. Shapes are documented at the top of `functions/templates.js`. A `Background` of `{type:'template', value:'<id>'}` resolves to `backgrounds.json` → `src`.

Background catalogue entries carry two more fields:

* `kind`: `"svg"` (the `src` is a file under `/assets/templates/backgrounds/`) or `"css"` (the `src` is a CSS gradient, applied directly as the layer's `background`). The shipped `grad-*` entries are CSS gradients.
* `tone`: `"dark"` or `"light"`. It is a label: the gallery shows it next to the category. It does not change rendering.

**Categories.** Demos (`demos/*.json`, 26 in total), themes, backgrounds, temp slides and layouts each carry a `category`. Demo categories are Business, Education, Events, Marketing, Tech, Personal and Creative. Temp slides use Breaks, Info, Sponsor and Closing. A demo's `description` is shown in the gallery.

**Animated backgrounds.** Ten entries have `category: "animated"` and `animated: true` (aurora-flow, warp-starfield, synthwave-grid, bokeh-float, lava-blobs, data-rain, waves-flow-light, pastel-mesh, light-rays, confetti-gentle). They are `kind: "svg"` and carry CSS keyframes and/or SMIL motion inside the file. `paintBackground` and `paintTemplate` in `public/js/render/deckTheme.js` inline the SVG text (an `<img>` would not run its motion) and add the `ss-bg-animated` class. `uniquifySvgIds` (`public/js/render/sanitize.js`) gives the ids of each inlined SVG a per-instance suffix (`-s<n>`) and rewrites their `url(#…)` and `href="#…"` references, so two animated backgrounds on one page never clash. Thumbnails and `prefers-reduced-motion` hold the motion still: `render.css` pauses CSS animations, and `holdStill()` pauses SMIL.

**Themes.** `themes.json` has 17 new entries, 10 of them with `category: "Animated"`. Every theme has a `category`.

**Layouts and text styles.** `layouts.json` adds `blank` and eight new layouts. `text-styles.json` adds ten.

**User templates.** A crew member saves a deck as a template (`POST /api/decks/:token/templates`). These live in SQLite table `user_templates` (`id`, `name`, `category`, `description`, `author`, `is_public`, `slides`, `data`, `owner_token`, `delete_key_hash`, `created_at`), not in `assets/templates/`. `data` is the deck JSON with its notes. Media URLs keep pointing at the source deck's `/media/<token>/` folder. Limits: `MAX_TEMPLATE_KB` (default 2048) per template, `MAX_TEMPLATES_PER_DECK` (default 50), and `RATE_LIMIT_TEMPLATES_PER_HOUR` (default 20) per IP. The public community list shows `is_public` rows only. A private-link template is reached only through `/?template=<id>`.

## 9. Folder ownership

| Area | Files |
|---|---|
| Server core | `server.js`, `libs/*`, `functions/{tokens,deckModel,deckStore,liveState,roomHub,stats,templates,userTemplates,cleanup}.js`, `libs/ratelimit.js`, `routes/{decks,media,pages,health,templates,share}.js` |
| Editor + renderer + templates | `public/js/render/*`, `public/js/editor/*` (including `share.js`, `usertemplates.js`, `transitionpreview.js`), `public/css/{editor,render}.css`, `screens/{landing,editor}.html`, `assets/templates/**`, `assets/fonts/**`, `deploy/scripts/fetch-fonts.js` |
| Live screens + studio | `public/js/studio/*`, `public/js/screens/*` (including `quickMessages.js`), `public/js/help.js`, `public/css/{studio,screens}.css`, `screens/{presenter,view,live,notfound,help}.html` |
| Import / export | `functions/importers/*`, `functions/exporters/*` (including `htmlSingle.js`, the public single-file HTML), `routes/{import,export}.js`, `public/js/io/*` |
| Demo video (recording only, not shipped to clients) | `deploy/scripts/demo-video/**` |
| Screenshots (docs only) | `deploy/scripts/screenshots.js`, `docs/screenshots/**` |
| Platforms | `public/{manifest.webmanifest,sw.js}`, `deploy/{electron,android}/**`, `deploy/caddy/**`, `deploy/nginx/**` |
