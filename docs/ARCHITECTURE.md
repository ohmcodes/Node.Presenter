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
* **Deck edits** are persisted first (`deckStore`), then `notifyDeckChanged()` broadcasts `deck` and updates the live room. The room also refreshes the frozen `programSlide` when the on-air slide changed.
* **Production**: one server at `https://stagesync.ohmcodes.com`. Every role joins the same room for the token from any network.

## 2. Access model

| Credential | Level | Can |
|---|---|---|
| none | `public` | Read the program/preview output (`/live`, `/view`). Gets the deck and state **without notes or crew messages**. |
| PIN (6 digits) | `presenter` | Everything public, plus `nav:*`, `timer`, notes, messages. |
| editKey | `crew` | Everything: deck edits, studio, overlays, media, import/export. |

Opening `/:token/editor?k=KEY` or `/:token/presenter?pin=PIN` stores an httpOnly cookie (`ss_key_<token>` / `ss_pin_<token>`) and redirects to the clean URL. The Socket.IO handshake sends these cookies, so `join` picks them up automatically. Clients may also pass `key`/`pin` explicitly; they are kept in `sessionStorage` (see `public/js/core/sync.js`).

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
    "loop": false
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
    "effect": null | "neon" | "gradient" | "outline" | "extrude" | "chrome" | "glitch" | "long-shadow" | "curved" | "typewriter" | "highlight",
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
  "effect": "fade" | "fly-left" | "fly-right" | "fly-up" | "fly-down" | "zoom" | "pop" | "spin" | "bounce" | "pulse" | "shake" | "wipe" | "blur" | "typewriter" | "path",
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
  "timer": { "running", "startedAt", "elapsed" },
  "lastChange": { "kind", "by": {id, role, name}, "at", "transition": Transition|null, "changedSlide": bool }
}
```

**Temp slide rule.** Taking a temp slide (`studio:temp`, or taking a preview with `temp: true`) stores `returnTo` = the deck slide that was on air. If a temp slide is already on air, `returnTo` is kept. The next `nav:next` from anyone goes to `returnTo + 1` (or to `returnTo` when `settings.tempReturn === 'resume'`). `nav:prev` goes to `returnTo`.

## 5. Socket events

Every client → server event takes `(payload, ack)`. The ack is `{ ok: true, ... } | { ok: false, error }`.

| Event | Who | Payload |
|---|---|---|
| `join` | all | `{ token, role: 'editor'|'presenter'|'view'|'live', key?, pin?, name? }` → ack `{ ok, access, role, deck, deckVersion, state, serverTime }` (`needKey` / `needPin` on refusal) |
| `nav:next` `nav:prev` `nav:first` `nav:last` | crew, presenter | `{}` |
| `nav:goto` | crew, presenter | `{ slideId, step?, temp? }` |
| `studio:preview` | crew | `{ slideId, step?, temp? }` |
| `studio:previewNext` `studio:previewPrev` | crew | `{}` |
| `studio:take` | crew | `{ transition? }` |
| `studio:temp` | crew | `{ slideId, transition? }`: put a temp slide straight on air |
| `studio:pushEdits` | crew | `{}`: push held edits of the on-air slide |
| `studio:set` | crew | `{ key: 'blackout'|'freeze'|'hold'|'followMode'|'holdEdits'|'onAir', value: bool }` |
| `studio:transition` | crew | `{ transition: Transition | null }` |
| `overlay:set` | crew | `{ name: 'lowerThird'|'ticker'|'clock'|'countdown'|'logo', data: {...} }` |
| `message:send` | crew | `{ text }` (empty clears) |
| `timer` | crew, presenter | `{ action: 'start'|'pause'|'reset' }` |
| `deck:slide` | crew | `{ slide, temp? }`: upsert one slide (main editing path, debounced ~250 ms client side) |
| `deck:replace` | crew | `{ deck }`: whole deck (reorder, delete, settings) |
| `deck:settings` | crew | `{ settings?, title? }` |
| `metrics:pong` | all | echo of `metrics:ping` payload `{ t }` |

Server → client: `state`, `deck` (`{ deck, version, slideId, by }`), `presence` (`[{ id, role, name, access, rtt, joinedAt }]`, crew/presenter only), `metrics:ping`.

## 6. REST API (summary; full list in docs/API.md)

* `POST /api/decks` `{ title?, template? }` → `{ token, editKey, pin, urls }`
* `GET|PUT|DELETE /api/decks/:token`, `GET /api/decks/:token/state`, `GET /api/decks/:token/share` (QR codes)
* `POST /api/decks/:token/pin` `{ pin }` → sets the presenter cookie
* `POST|GET /api/decks/:token/media`, `DELETE /api/decks/:token/media/:id`
* `GET /api/decks/:token/stats`, `/stats.csv`
* `GET /api/templates`
* `GET /api/config` → `{ publicUrl, version }`
* `POST /api/import` (multipart `file`, optional `title`) creates a new deck from a file. `POST /api/decks/:token/import` (multipart `file`, `mode=append|replace`) imports into an existing deck.
* `POST /api/decks/:token/import-images` (crew; multipart `files` or JSON `images[]` as data URLs, optional `notes`, `mode`, `background`) adds one full-bleed slide per image. The browser renders PDF pages to PNG with pdf.js at 1920 px and posts them here, so PDF import keeps full visual fidelity. The server-side PDF importer (text only) is only a fallback for `POST /api/import`.
* `GET /api/decks/:token/export/:format` where format is `pptx | stagesync | html | json | odp`. **PDF is exported client-side**: Export → PDF opens a print view in the browser (choose "Save as PDF"). The route answers `400` for `pdf`. PNG of a slide is also client-side.
* `GET /healthz`, `GET /metrics` (Prometheus, `METRICS_TOKEN`)
* Full request and response shapes: `docs/API.md`.

## 7. Client modules and the renderer contract

* `public/js/core/sync.js`: `connect({role})` returns `ctx` with `.on('state'|'deck'|'presence'|'denied'|'connection')`, `.emit(event, payload) → Promise<ack>`, `.deck`, `.state`, `.access`.
* `public/js/core/hotkeys.js`: `bindHotkeys({next, prev, ...}, {mouse})`, `toggleFullscreen()`.
* `public/js/core/theme.js`: UI dark/light + accent; `mountThemeSwitcher(el)`.
* `public/js/core/api.js`: `api()`, `toast()`, `$`, `$$`, `esc`.
* **`public/js/render/renderer.js`** is the single slide renderer, used by the editor, studio monitors, presenter, view, live and the HTML export:

```js
// Creates a scaled stage inside `host` (keeps 16:9, letterboxed). Returns a Stage controller.
createStage(host, { interactive = false, fit = 'contain' /* | 'cover' */, edit = false, thumb = false }) → Stage
//   edit:  editor canvas. Disables click-step playback and canvas mode, so every element is laid out statically.
//   thumb: static thumbnail. No live timers, no media autoplay, no transitions.

Stage.render(slide, deck, { step = 0, animate = false, transition = null /* Transition */ })  // draws slide; with transition, crossfades/animates from the previous render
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

## 9. Folder ownership

| Area | Files |
|---|---|
| Server core | `server.js`, `libs/*`, `functions/{tokens,deckModel,deckStore,liveState,roomHub,stats,templates}.js`, `routes/{decks,media,pages,health,templates}.js` |
| Editor + renderer + templates | `public/js/render/*`, `public/js/editor/*`, `public/css/{editor,render}.css`, `screens/{landing,editor}.html`, `assets/templates/**`, `assets/fonts/**`, `deploy/scripts/fetch-fonts.js` |
| Live screens + studio | `public/js/studio/*`, `public/js/screens/*`, `public/css/{studio,screens}.css`, `screens/{presenter,view,live,notfound}.html` |
| Import / export | `functions/importers/*`, `functions/exporters/*`, `routes/{import,export}.js`, `public/js/io/*` |
| Platforms | `public/{manifest.webmanifest,sw.js}`, `deploy/{electron,android}/**`, `deploy/caddy/**`, `deploy/nginx/**` |
