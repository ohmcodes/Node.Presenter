# StageSync API reference

Every REST route is defined in `routes/*.js`. Every socket event is handled in `libs/socket.js`. The socket table in §3 mirrors `docs/ARCHITECTURE.md` §5. Keep both in sync.

## 1. Conventions

**Base URL.** Production is `https://stagesync.ohmcodes.com`. Local development is `http://localhost:3018`. Share links are built from `PUBLIC_URL`.

**Format.** Requests and responses are JSON unless noted. Multipart uploads use the field names listed for each route.

**Token.** `:token` is the public deck id. It is 10 characters from an alphabet without `0 1 i l o`. Any value that does not match `^[a-z0-9]{6,32}$`, or that names no deck, returns `404 {"error":"Deck not found"}`.

**Access levels.** Every route below is one of these:

| Level | Who | How it is proven |
|---|---|---|
| `public` | anyone | no credential |
| `presenter` | presenter console or better | the deck PIN (6 digits) |
| `crew` | editor / studio | the edit key |

A route marked `crew` answers `403 {"error":"Not allowed — open the editor link with its key, or enter the PIN."}` when the credential is missing or wrong.

**Credentials.** The server accepts these, in this order:

| Credential | Edit key | PIN |
|---|---|---|
| Header | `x-edit-key` | `x-pin` |
| Query string | not read (page routes only, §3) | `?pin=` |
| Body | — | `pin` (only on `POST /pin`) |
| httpOnly cookie | `ss_key_<token>` | `ss_pin_<token>` |

Cookies are `SameSite=Lax`, last 90 days, and are `Secure` when `PUBLIC_URL` starts with `https`. The API reads a key from the header or the cookie, and a PIN from the header, query string, body or cookie. A `?k=` on an API call is ignored. The page routes accept `?k=` and `?pin=` once, move them into the cookie and redirect (§3).

**Lockout.** Wrong PINs and keys are counted per (deck token, client IP). After 10 wrong attempts within 15 minutes the pair is locked for 15 minutes. While it is locked, a request that carries a credential gets `429` with `Retry-After` (seconds), even when the credential is right. Socket joins are refused with `locked: true` and `retryAfter`. A socket that fails five joins is disconnected. The counters are in memory and reset on restart.

**Errors.** Every error body is `{ "error": "message" }`.

| Status | Meaning |
|---|---|
| 400 | bad input, unknown export format, or an import the server could not read (`ImportError`) |
| 401 | `/metrics` token missing or wrong (plain text body) |
| 403 | access level too low, or wrong PIN |
| 404 | unknown deck or unknown route (`{"error":"Not found"}`) |
| 413 | upload larger than `MAX_UPLOAD_MB` (or `MAX_PUBLIC_IMPORT_MB` on the public import), or an archive that expands to more than 300 MB |
| 415 | unsupported file type, or a format that needs LibreOffice when it is missing |
| 429 | too many wrong PIN / key attempts (`Retry-After`), or the per-IP limit on creating decks is reached (`Retry-After`) |
| 503 | the import queue is full (`Retry-After: 30`), or the LibreOffice queue is full |
| 500 | server error (logged) |

**Body limits.** JSON bodies are capped at 25 MB. Uploads are capped at `MAX_UPLOAD_MB` (default 200) per file. The public `POST /api/import`, which takes no key, is capped at `MAX_PUBLIC_IMPORT_MB` (default 50).

**Public versus crew data.** A `public` caller never receives speaker notes (`slide.notes`) or crew messages (`state.message`). A presenter or crew caller receives both. Public decks also leave out hidden slides.

## 2. REST endpoints

### 2.1 Health, metrics, config

#### `GET /healthz`
Access: `public`.
Response `200`: `{ "ok": true, "uptime": 1234, "version": "0.1.0" }`. The Dockerfile health check calls this.

#### `GET /metrics`
Access: `public`, unless `METRICS_TOKEN` is set. Then send `Authorization: Bearer <METRICS_TOKEN>`. Only the header is read, so the token never sits in a URL or an access log. A missing or wrong token gets `401`.
Response: Prometheus text format. Metric names carry the `stagesync_` prefix:

| Metric | Type | Labels |
|---|---|---|
| `stagesync_socket_connections` | gauge | `role` |
| `stagesync_active_decks` | gauge | — |
| `stagesync_decks_total` | gauge | — |
| `stagesync_socket_events_total` | counter | `event` |
| `stagesync_program_changes_total` | counter | `kind` |
| `stagesync_client_rtt_ms` | histogram | `role` |
| `stagesync_import_seconds` | histogram | `format`, `ok` |
| `stagesync_export_seconds` | histogram | `format`, `ok` |
| `stagesync_http_requests_total` | counter | `method`, `status` |

Default Node process metrics are included.

#### `GET /api/config`
Access: `public`.
Response: `{ "publicUrl": "https://…", "version": "0.1.0" }`.

### 2.2 Templates

#### `GET /api/templates`
Access: `public`. Sent with `Cache-Control: public, max-age=300`.
Response:

```jsonc
{
  "themes": [ { "id", "name", "description", "settings", "vars" } ],
  "backgrounds": [ { "id", "name", "category", "tone", "kind": "svg" | "css", "src", "animated"? } ],
  "layouts": [ { "id", "name", "slide" } ],
  "tempSlides": [ { "id", "name", "category", "slide" } ],
  "textStyles": [ { "id", "name", "style" } ],
  "graphics": [ { "id", "name", "category", "svg" } ],
  "fonts": [ { "family", "file", "category", "license" } ],
  "themes": [ { "id", "name", "description", "category", "settings", "vars" } ],
  "blank": { "id": "blank", "name": "Blank presentation", "description", "category": "Blank", "theme": "minimal-light" },
  "demos": [ { "id": "demo:<file>", "name", "description", "category", "slides", "thumbnail" } ]
}
```

`blank` is the empty one-slide deck that the gallery offers first. `animated: true` marks the ten animated SVG backgrounds (`category: "animated"`). Demo `category` is one of Business, Education, Events, Marketing, Tech, Personal or Creative.

The catalogue is read from `assets/templates/` (see `docs/ARCHITECTURE.md` §8).

### 2.3 Decks

#### `POST /api/decks`
Access: `public`.
Body: `{ "title"?: string, "template"?: string }`. `template` is one of `blank`, `demo:<name>`, `user:<id>` (a template saved with `POST /api/decks/:token/templates`), `theme:<id>` or a bare theme id. Without a template the deck starts with one title slide. An unknown `user:<id>` answers `404`.
Response `201`:

```json
{
  "token": "k7m2x9p4qa",
  "editKey": "…",
  "pin": "048213",
  "urls": {
    "live": ".../<token>/live",
    "view": ".../<token>/view",
    "presenter": ".../<token>/presenter?pin=048213",
    "editor": ".../<token>/editor?k=<editKey>"
  }
}
```

Also sets the `ss_key_<token>` cookie. The edit key and PIN are secrets. The edit key appears only in this response. The share endpoint never returns it.

Rate limited: each IP may create `RATE_LIMIT_CREATE_PER_HOUR` decks an hour (default 30). `POST /api/import` shares the same count. Over the limit the response is `429` with `Retry-After`.

#### `GET /api/decks/:token`
Access: `any` (`public` gets the public view).
Response: `{ "deck": Deck, "version": 12, "access": "public" | "presenter" | "crew" }`. For `public`, every slide's `notes` is removed (including temp slides) and hidden slides are left out of `deck.slides`.

#### `PUT /api/decks/:token`
Access: `crew`.
Body: `{ "deck": Deck }`. The whole deck is replaced and broadcast to every screen.
Response: `{ "version": 13 }`. `400` when `deck` is missing.

#### `DELETE /api/decks/:token`
Access: `crew`.
Deletes the deck row, its live state, its media folder and its in-memory room, and clears the key cookie. Every open screen of the deck is disconnected. Its `slide_views` stats rows are kept until the `DECK_TTL_DAYS` cleanup removes them.
Response: `{ "ok": true }`.

#### `GET /api/decks/:token/state`
Access: `any`.
Response: the live state snapshot (`docs/ARCHITECTURE.md` §4). For `public`, `message` is removed and `programSlide` has no notes. The route never loads a room: it reads the loaded room if there is one, or builds a snapshot from the saved state.

#### `GET /api/decks/:token/share`
Access: `crew`.
Response: `{ "token", "pin", "urls": { live, view, presenter, editor }, "qr": { live, view, presenter, editor } }`. Each `qr` value is a PNG data URL (256 px). The `presenter` link includes `?pin=` and `editor` is the bare editor path. This endpoint never returns the edit key. The Share dialog shows only the live, view and presenter links.

#### `POST /api/decks/:token/pin`
Access: `any`. A `public` caller gets `403 {"error":"Wrong PIN"}`.
Body: `{ "pin": "048213" }` (optional when a valid cookie or header is already present).
Behaviour: when the caller is not `public` and a `pin` is sent, the server sets the `ss_pin_<token>` cookie to that value.
Response: `{ "ok": true, "access": "presenter" | "crew" }`.

### 2.4 Media

Uploaded files are stored in `DATA_DIR/media/<token>/`. Each file is renamed to a random id. Item `url` is `/media/<token>/<file>`.

#### `GET /api/decks/:token/media`
Access: `crew`. Response: the deck's media array.

#### `POST /api/decks/:token/media`
Access: `crew`. Multipart, field `files` (up to 50 files).
Allowed MIME types: `image/*`, `video/*`, `audio/*`, `application/pdf`, `font/*`. Any other type returns `415 {"error":"Unsupported file type: …"}`.
Response `201`: `{ "items": [{ "id", "name", "type", "url", "size" }], "version": 14 }`.

#### `DELETE /api/decks/:token/media/:id`
Access: `crew`. Removes the item and its file.
Response: `{ "ok": true }`, or `{ "ok": false }` when the id is unknown.

#### `GET /media/:token/:file`
Access: `public`. Static file served with `Content-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'; sandbox` and `X-Content-Type-Options: nosniff`, so an uploaded SVG or HTML file cannot run script on the StageSync origin. Cached for 7 days. Unknown files return 404.

### 2.5 Stats

Time per slide is recorded from the moment a slide goes on air until the next slide change (`slide_views` table).

#### `GET /api/decks/:token/stats`
Access: `crew`.
Response:

```jsonc
{
  "slides": [ { "slideId", "temp", "views", "totalMs", "avgMs", "index", "title" } ],
  "session": { "start", "end", "totalMs" },
  "presence": [ { "id", "role", "name", "access", "rtt", "joinedAt" } ]
}
```

`index` is the 1-based running-order position, or `null` for temp slides and deleted slides.

#### `GET /api/decks/:token/stats.csv`
Access: `crew`. Sent as an attachment named `stagesync-<token>-stats.csv`.
Header row: `slide,title,temp,views,total_seconds,avg_seconds`.

### 2.6 Import

Imports go through `functions/importers/index.js`. Supported extensions: `pptx ppsx potx pptm ppsm potm odp ppt pps pot key odg otp sxi fodp pdf md markdown txt stagesync json png jpg jpeg gif webp svg bmp`. Legacy formats (`ppt pps pot key odg otp sxi fodp`, and `odp` when the native parser fails) go through LibreOffice when it is installed. Otherwise they return `415`.

**Limits and busy responses.** Imports run two at a time, with up to 20 more waiting. When the queue is full the response is `503` with `Retry-After: 30`. LibreOffice conversions have their own queue of 3, and a full queue also returns `503`. An archive that expands to more than 300 MB when unzipped is refused with `413`, however small the upload. `POST /api/import` is also rate limited (see §2.3).

#### `POST /api/import`
Access: `public`. Creates a new deck.
Multipart: `file` (required), `title` (optional).
Response `201`:

```json
{
  "token": "…", "editKey": "…", "pin": "…", "urls": { … },
  "slides": 12, "format": "pptx", "warnings": ["…"]
}
```

Also sets the `ss_key_<token>` cookie. `format` is the detected format, or `image` for a plain image upload.

#### `POST /api/decks/:token/import`
Access: `crew`. Imports into an existing deck.
Multipart: `file` (required), `mode` (`append` default, or `replace`).
`append` adds the imported slides to the end of the running order. `replace` swaps the running order for the imported slides. Temp slides are replaced only when the file contains some.
Response: `{ "ok": true, "mode", "added": 12, "firstSlideId", "version", "format", "warnings": [] }`.

#### `POST /api/decks/:token/import-images`
Access: `crew`. Creates one full-bleed slide per image. The browser uses this for PDF pages, which it renders with pdf.js at 1920 px wide. Plain images also use it.
Two forms:

- Multipart: fields `files` (or `files[]` or `file`), up to 1000 files. Optional `notes` (a JSON array aligned with the files), `mode`, and `background` (hex colour, default `#000000`).
- JSON: `{ "images": [{ "name", "dataUrl": "data:image/…;base64,…", "notes"? }], "mode"?, "background"? }`.

Response: `{ "ok": true, "mode", "added", "firstSlideId", "version" }`.

### 2.7 Export

#### `GET /api/decks/:token/export/:format`
Access: `crew`. Returns a file as an attachment. `Cache-Control: no-store`.

| `:format` | Output | Notes |
|---|---|---|
| `pptx` | `.pptx` | transitions and hidden slides are patched in afterwards |
| `odp` | `.odp` | built as `.pptx`, then converted by LibreOffice. `415` when LibreOffice is missing |
| `stagesync` | `.stagesync` (zip with `deck.json` and `media/`) | full backup, re-importable |
| `json` | `.json` | deck data, media stays as URLs |
| `html` | `-player.zip` | offline HTML player with media and fonts |
| `pdf` | — | `400`: PDF is produced in the browser (Export → PDF opens a print view) |

Any other value returns `400` listing the valid formats. When an export had non-fatal problems, the `X-Export-Warnings` header holds them, URI-encoded and joined with ` | `.

### 2.8 Share, download and user templates

#### `GET /api/decks/:token/share-kit`
Access: `crew`. Used by the editor's Share dialog. Sent with `Cache-Control: no-store`.
Query: `pin=1` (or `true`) puts the PIN in the presenter link. Without it the presenter link is bare.

Response `200`:

```json
{
  "token": "k7m2x9p4qa",
  "title": "Quarterly review",
  "pin": "048213",
  "includePin": false,
  "urls": {
    "live": ".../k7m2x9p4qa/live",
    "view": ".../k7m2x9p4qa/view",
    "presenter": ".../k7m2x9p4qa/presenter"
  },
  "qr": { "live": "data:image/png;base64,…", "view": "data:image/png;base64,…", "presenter": "data:image/png;base64,…" }
}
```

Each `qr` value is a 256 px PNG data URL. The response never contains the edit key or an editor link. The editor's Share dialog also offers Copy link, the native share sheet, and WhatsApp, Telegram, Messenger, X, Facebook, LinkedIn, Email and SMS links, all built from these URLs in the browser.

#### `GET /api/decks/:token/public/html`
Access: `public`. Returns one self-contained HTML file as an attachment named `<deck-title>.html`. This is the download offered to viewers on `/view` and `/live` (the ⋯ menu).

* Speaker notes, hidden slides, temp slides and the media library are left out.
* Media is embedded inside the file, up to a 60 MB budget. Larger files are skipped, and the skipped names are listed in the `X-Export-Warnings` header.
* The built file is cached per deck version (last 20 decks). Any save produces a new version and therefore a new build.
* `403 {"error":"Downloading this presentation is turned off."}` when `settings.publicDownload` is `false`. The editor sets this under Deck → Show → "Allow viewers to download this presentation".

#### `POST /api/decks/:token/templates`
Access: `crew`. Saves a copy of the deck as a user template. The stored copy is the deck as the server has it, with speaker notes. Media URLs keep pointing at this deck's `/media/<token>/` folder.
Body:

```json
{ "name": "Pitch deck", "category": "Business", "description": "…", "author": "…", "public": true }
```

* `name` is required, up to 80 characters. `description` is up to 300 and `author` up to 60 characters. Text is stripped of HTML.
* `category` is one of `Business`, `Education`, `Events`, `Marketing`, `Tech`, `Personal`, `Creative`, `Other`. Any other value is stored as `Other`.
* `public`: `true` lists the template in the community gallery. Omitted or `false` keeps it private-link (reachable only through its share link).

Response `201`:

```json
{
  "id": "f3c2…", "name": "Pitch deck", "category": "Business", "description": "…", "author": "…",
  "isPublic": true, "slides": 12, "createdAt": 1764460800000,
  "deleteKey": "…",
  "shareUrl": "/?template=f3c2…"
}
```

`deleteKey` is shown only in this response. Only its hash is stored. Errors:

| Status | Meaning |
|---|---|
| 400 | `name` missing |
| 403 | not crew |
| 413 | deck JSON larger than `MAX_TEMPLATE_KB` (default 2048 KB). Upload images as media instead |
| 429 | this deck already has `MAX_TEMPLATES_PER_DECK` templates (default 50), or this IP has used `RATE_LIMIT_TEMPLATES_PER_HOUR` saves (default 20) in the last hour |

#### `GET /api/decks/:token/templates`
Access: `crew`. Response: `{ "items": [ meta… ] }`, newest first. Includes private-link templates from this deck. Each item has `id`, `name`, `category`, `description`, `author`, `isPublic`, `slides`, `createdAt`.

#### `GET /api/templates/community`
Access: `public`. Sent with `Cache-Control: no-cache`. Lists public templates only, newest first.
Query: `q` (matches name, description or author), `category` (one of the categories above, or `all`), `page` (default 1), `limit` (default 24, max 60).

```json
{
  "items": [ { "id", "name", "category", "description", "author", "isPublic": true, "slides": 8, "createdAt", "preview": { "settings": {…}, "slide": {…} } } ],
  "total": 42, "page": 1, "limit": 24, "pages": 2
}
```

`preview.slide` is the first visible slide. It is `null` when the preview would be larger than 120 KB, and the gallery then shows a placeholder.

#### `GET /api/templates/user/:id`
Access: `public`. Works for public and private-link templates, so it needs only the id. `404 {"error":"Template not found"}` for an unknown id.
Response: the meta fields, `preview` (as above) and `deck` (the full deck JSON, notes included). The editor and the `/?template=<id>` landing page use it.

#### `DELETE /api/templates/user/:id`
Access: a delete key, or crew of the deck the template was saved from. Credentials:

* `x-delete-key` header or `deleteKey` in the body. This works without any deck access.
* Otherwise `x-edit-key` header or the `ss_key_<token>` cookie of the source deck.

Response `{ "ok": true }`. `403` when neither works. `404` for an unknown id. `429` when the source deck's key pair is locked (see §1, Lockout).

## 3. Page routes

These are HTML screens, not API calls. They are listed so the URL scheme is in one place.

| Route | Screen | Notes |
|---|---|---|
| `GET /` | landing | create, import, demos and themes. Accepts `?template=<id>` to preview a shared user template |
| `GET /help` | help | quick start, which screen am I, open a deck, shortcuts, FAQ |
| `GET /:token/editor` | editor and studio | needs the edit key |
| `GET /:token/presenter` | presenter console | needs the PIN or the edit key |
| `GET /:token/view` | crew monitor | public |
| `GET /:token/live` | projector / TV output | public |
| `GET /:token` | — | redirects to `/:token/live` |
| `GET /:token/<screen>?k=KEY` or `?pin=PIN` | — | sets the matching cookie and redirects to the clean URL |

Every HTML screen is sent with a `Content-Security-Policy` that allows scripts only from the app origin (`script-src 'self'`). Inline scripts and inline event handlers do not run. The full policy is `PAGE_CSP` in `routes/pages.js`.

An unknown token returns the `notfound` page with status 404.

Static assets: `/public/*` (client modules and CSS), `/assets/*` (templates, fonts, images), `/vendor/pdfjs/*` (pdf.js from `node_modules`), `/manifest.webmanifest`, `/sw.js` (with `Service-Worker-Allowed: /`).

## 4. Socket.IO events

Socket.IO runs on the default `/socket.io` path. Every client event takes `(payload, ack)` and the ack is `{ ok: true, ... }` or `{ ok: false, error }`. A client that has not joined gets `{ ok: false, error: "join first" }`. A client without the required access gets `{ ok: false, error: "not allowed" }`.

| Event | Who | Payload |
|---|---|---|
| `join` | all | `{ token, role: 'editor'|'presenter'|'view'|'live', key?, pin?, name? }` → ack `{ ok, access, role, deck, deckVersion, state, serverTime }` (`needKey` / `needPin` on refusal; `locked: true` and `retryAfter` in seconds while the PIN or key pair is locked out) |
| `nav:next` `nav:prev` `nav:first` `nav:last` | crew, presenter | `{}` |
| `nav:goto` | crew, presenter | `{ slideId, step?, temp? }` |
| `studio:preview` | crew | `{ slideId, step?, temp? }` |
| `studio:previewNext` `studio:previewPrev` | crew | `{}` |
| `studio:take` | crew | `{ transition? }` |
| `studio:temp` | crew | `{ slideId, transition? }`: put a temp slide straight on air |
| `studio:pushEdits` | crew | `{}`: push held edits of the on-air slide |
| `studio:set` | crew; presenter for `blackout`, `freeze`, `hold` only | `{ key: 'blackout'|'freeze'|'hold'|'followMode'|'holdEdits'|'onAir', value: bool }`. A presenter sending another key gets `{ ok: false, error: 'not allowed' }` |
| `studio:transition` | crew | `{ transition: Transition | null }` |
| `overlay:set` | crew | `{ name: 'lowerThird'|'ticker'|'clock'|'countdown'|'logo', data: {...} }` |
| `message:send` | crew | `{ text }` (empty clears). Crew to presenter, stored as `state.message` |
| `message:crew` | crew, presenter | `{ text }` (empty clears). Presenter to crew, stored as `state.crewMessage` (max 500 characters). `lastChange.kind` becomes `crew-message` |
| `timer` | crew, presenter | `{ action: 'start'|'pause'|'reset'|'target', target?: ms }`. `action: 'target'` sets the countdown target in ms (clamped to 24 h). `0` or `null` clears it |
| `deck:slide` | crew | `{ slide, temp? }`: upsert one slide (main editing path, debounced ~250 ms client side). `slide.id` is required. Ack `{ ok, version }` |
| `deck:replace` | crew | `{ deck, baseVersion? }`: whole deck (reorder, delete, settings). `deck.slides` must be an array. A `baseVersion` that is no longer current is refused with `{ ok: false, error: 'stale', version }`. A client-sent `media` is ignored: the server keeps its own list |
| `deck:settings` | crew | `{ settings?, title? }` |
| `metrics:pong` | all | echo of `metrics:ping` payload `{ t }` |

Guarded events answer `{ ok: false, error: 'Deck deleted' }` once the deck no longer exists. `nav:goto`, `studio:preview` and `studio:temp` answer `{ ok: false, error: 'slide not found' }` for an unknown slide id.

Server to client:

| Event | Payload | Who receives it |
|---|---|---|
| `state` | live state snapshot | everyone in the deck room. Crew and presenter get notes and messages. Others get the public view |
| `deck` | `{ deck, version, slideId, by }` | everyone in the deck room, with the same public or full split. Sent in full only for `deck:replace`, `deck:settings` and REST changes |
| `deck:slide` | `{ slideId, temp, slide, version, by }` | crew and presenter get the slide with notes. Public screens get it without notes, and only for temp slides or visible slides. When a visible slide becomes hidden, public screens get a full `deck` instead |
| `presence` | `[{ id, role, name, access, rtt, joinedAt }]` | crew and presenter only |
| `metrics:ping` | `{ t }` | everyone, every 5 seconds |

A `join` ack carries `state` and `deck` with the same public or full split, and `serverTime` for clock sync. Access on join comes from the `key` and `pin` in the payload, or from the httpOnly cookies on the handshake.

## 5. Deck schema and state

The deck, slide, element, animation, transition and live-state shapes are in `docs/ARCHITECTURE.md` §3 and §4.
