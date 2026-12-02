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
| `admin` | site operator | `ADMIN_KEY` (header `x-admin-key`, or the `ss_admin` cookie from `POST /api/admin/login`). Not a deck credential |

A route marked `crew` answers `403 {"error":"Not allowed — open the editor link with its key, or enter the PIN."}` when the credential is missing or wrong.

**Credentials.** The server accepts these, in this order:

| Credential | Edit key | PIN |
|---|---|---|
| Header | `x-edit-key` | `x-pin` |
| Query string | not read (page routes only, §3) | `?pin=` |
| Body | — | `pin` (only on `POST /pin`) |
| httpOnly cookie | `ss_key_<token>` | `ss_pin_<token>` |

Cookies are `SameSite=Lax`, last 90 days, and are `Secure` when `PUBLIC_URL` starts with `https`. The API reads a key from the header or the cookie, and a PIN from the header, query string, body or cookie. A `?k=` on an API call is ignored. The page routes accept `?k=` and `?pin=` once, move them into the cookie and redirect (§3).

**Lockout.** Wrong PINs and keys are counted per (deck token, client IP). After 10 wrong attempts within 15 minutes the pair is locked for 15 minutes. While it is locked, a request that carries a credential gets `429` with `Retry-After` (seconds), even when the credential is right. Socket joins are refused with `locked: true` and `retryAfter`. A socket that fails five joins is disconnected. The counters are in memory and reset on restart. Admin key failures count towards the same lockout, keyed by client IP.

**Crew blocks.** A crew member can block a screen's client IP from joining one deck (`crew:kick` with `block: true`). A blocked join gets `{ ok: false, blocked: true, error: 'Blocked by the crew', retryAfter, minutes }` on the socket. Edit-key holders are never blocked. Blocks are in memory and reset on restart.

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

**Public versus crew data.** A `public` caller never receives speaker notes (`slide.notes`, `slide.stepNotes`), crew messages (`state.message`, `state.crewMessage`, the `msg` event and `msg:history`), or staged overlays (`state.previewOverlays`). A presenter caller receives notes and messages but not `previewOverlays`. Crew receives everything. Public decks also leave out hidden slides.

## 2. REST endpoints

### 2.1 Health, metrics, config

#### `GET /healthz`
Access: `public`.
Response `200`: `{ "ok": true, "uptime": 1234, "version": "0.3.0" }`. The Dockerfile health check calls this.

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
Response: `{ "publicUrl": "https://…", "version": "0.3.0" }`.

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

`blank` is the empty one-slide deck that the gallery offers first. `animated: true` marks the ten animated SVG backgrounds (`category: "animated"`). Demo `category` is one of Business, Education, Events, Marketing, Tech, Personal, Creative or Worship. Temp slides use Breaks, Info, Sponsor, Closing, Worship or Interactive.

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
Response: `{ "deck": Deck, "version": 12, "access": "public" | "presenter" | "crew" }`. For `public`, every slide's `notes` and `stepNotes` are removed (including temp slides) and hidden slides are left out of `deck.slides`.

#### `PUT /api/decks/:token`
Access: `crew`.
Body: `{ "deck": Deck }`. The whole deck is replaced and broadcast to every screen.
Response: `{ "version": 13 }`. `400` when `deck` is missing.

#### `DELETE /api/decks/:token`
Access: `crew`.
Deletes the deck row, its live state, its media folder and its in-memory room, and clears the key cookie. Every open screen of the deck first receives `deck:deleted { token }` (its screen shows "This presentation was deleted"), then is disconnected. Its `slide_views` stats rows are kept until the `DECK_TTL_DAYS` cleanup removes them.
Response: `{ "ok": true }`.

#### `GET /api/decks/:token/state`
Access: `any`.
Response: the live state snapshot (`docs/ARCHITECTURE.md` §4). For `public`, `message`, `crewMessage` and `previewOverlays` are removed and `programSlide` has no notes or step notes. For `presenter`, `previewOverlays` is removed. The route never loads a room: it reads the loaded room if there is one, or builds a snapshot from the saved state.

#### `GET /api/decks/:token/summary`
Access: `any`. A light read for the landing page's **Continue presentation** card and the recent-decks list. Sent with `Cache-Control: no-store`.

```json
{
  "token": "k7m2x9p4qa",
  "title": "Quarterly review",
  "access": "public" | "presenter" | "crew",
  "slides": 12,
  "updatedAt": 1764460800000,
  "preview": { "settings": { … }, "slide": { … } | null }
}
```

`slides` is the running-order count. `preview.slide` is the first visible slide with its `notes` and `stepNotes` removed. It is `null` when that slide would be larger than 300 KB. Unknown tokens answer `404`.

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
* `category` is one of `Business`, `Education`, `Events`, `Marketing`, `Tech`, `Personal`, `Creative`, `Worship`, `Other`. Any other value is stored as `Other`.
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
Query: `q` (matches name, description or author), `category` (one of the categories above, or `all`), `page` (default 1), `limit` (default 24, max 100).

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

### 2.9 Scripture (public, read-only)

Logic is in `functions/bible.js`, routes in `routes/bible.js`. Only public-domain translations are listed.

A version is **offline** when `DATA_DIR/bible/<id>.json` exists (see `npm run bible:fetch -- kjv web`). Otherwise passages come from the online public-domain services: YouVersion Platform first when `YOUVERSION_APP_KEY` is set (every Bible the key is licensed for, e.g. NIV, NASB, AMP; versions are listed from `GET /v1/bibles`, languages from `YOUVERSION_LANGUAGES`; one request per chapter; passages carry `version.copyright`), then bible-api.com ( 8 s timeout, cached in memory). Keyword search needs an offline copy, a scripture-bank version, or a YouVersion version (then at most 25 hits, `total` = hits returned). Passages are read from the offline file when there is one, so a downloaded version never needs the network.

Available versions: `kjv`, `web`, `asv`, `bbe`, `ylt` (offline only), `darby`, `webbe`, `bsb`, and `niv` (licensed: bank only), plus any other tag present in the scripture bank (the list marks them `licensed: true`, with `bank` = verse count).

**Scripture bank.** `functions/scriptureBank.js` stores verses typed or pasted by the crew in `DATA_DIR/bible/bank.json` (`{ version, verses: { <id>: { <USFM book>: { <chapter>: { <verse>: text } } } } }`). Banked verses win when they cover the requested verses; bank-only versions return what is banked, or `404` with a hint.

#### `POST /api/decks/:token/scripture`
Access: `crew`. Body: `{ "text": "…", "version"?: "niv", "ref"?: "John 3:16", "save"?: true }`. The text may contain the reference and a version tag (`… John 3:16 (NIV)`); `ref` and `version` override them. For several verses, number each one (`28 … 29 …`). One chapter at a time. Response `201` (or `200` with `save:false`): `{ version, book, reference, verses: [{ chapter, verse, text }], saved: { added, updated } | null }`. `400` when it cannot be read or no version is known. Shares the `RATE_LIMIT_BIBLE_PER_MIN` limit. The `version` parameter defaults to `kjv`.

Per-IP limit: `RATE_LIMIT_BIBLE_PER_MIN` lookups per minute on `passage` and `search` (default 60; `0` turns it off). Over the limit the response is `429` with `Retry-After`. The list routes are not limited.

#### `GET /api/bible/versions`
Access: `public`. Response: an array, one entry per version.

```json
[ { "id": "kjv", "name": "King James Version", "language": "English", "offline": true, "online": true } ]
```

`offline` is true when the file is downloaded. `online` is true when the online service carries the translation (`ylt` is offline only).

#### `GET /api/bible/books`
Access: `public`. Cached for an hour. Response: the 66 books in canon order.

```json
[ { "id": "GEN", "name": "Genesis", "chapters": 50, "abbr": ["gn", "ge"] } ]
```

`id` is the USFM book code. `abbr` lists the accepted short names.

#### `GET /api/bible/passage?version=&ref=`
Access: `public`. Cached for an hour. `ref` is a reference such as `John 3:16`, `John 3:16-18`, `1 Cor 13:4-7` or `Psalm 23`. Up to 200 verses. Longer passages answer `400`, so split them.

```json
{
  "reference": "John 3:16-18",
  "version": { "id": "kjv", "name": "King James Version", "offline": true },
  "verses": [ { "book": "John", "chapter": 3, "verse": 16, "text": "For God so loved the world…" } ]
}
```

| Status | Meaning |
|---|---|
| 400 | `ref` is missing, too long (over 80 characters) or does not parse (`Unknown book`), or the passage is over 200 verses |
| 404 | the book, chapter or verse is not in this version, or the version is offline only and not downloaded |
| 429 | per-IP limit reached (`Retry-After`) |

#### `GET /api/bible/search?version=&q=&limit=`
Access: `public`. Offline versions only. Every word of `q` must appear (case-insensitive). Words under two letters are ignored, and only the first eight words are used. `limit` defaults to 50 and is capped at 200.

```json
{
  "version": { "id": "kjv", "name": "King James Version" },
  "query": "light",
  "total": 143,
  "results": [ { "reference": "Genesis 1:3", "book": "Genesis", "chapter": 1, "verse": 3, "text": "And God said, Let there be light…" } ]
}
```

`total` counts every match. `results` holds up to `limit` of them. A version without a download answers `400` with the `npm run bible:fetch` hint.

### 2.10 Admin (site operator)

Disabled unless the `ADMIN_KEY` environment variable is set. When it is unset, every route below and the `/admin` page answer `404 {"error":"Not found"}`. Logic is in `functions/admin.js`, routes in `routes/admin.js`. Responses to authenticated calls carry `Cache-Control: no-store`.

**Auth.** Send `x-admin-key: <ADMIN_KEY>` on each call, or log in once with `POST /api/admin/login` to get the httpOnly `ss_admin` cookie (SameSite strict, 12 hours, `Secure` on https). The cookie holds a hash of the key, not the key. No credential answers `401 {"error":"Admin key required"}`, and a wrong one answers `403 {"error":"Wrong admin key"}`. Wrong keys count towards the lockout for the client IP, the same as PINs: `429` with `Retry-After` after too many.

#### `POST /api/admin/login`
Body: `{ "key": "<ADMIN_KEY>" }`. Sets the `ss_admin` cookie. Response: `{ "ok": true }`.

#### `POST /api/admin/logout`
Clears the `ss_admin` cookie. Response: `{ "ok": true }`.

#### `GET /api/admin/me`
Response: `{ "ok": true, "stats": { "decks": 120, "templates": 14, "publicTemplates": 9 } }`. Use it to check a login.

#### `GET /api/admin/decks?q=&page=&limit=&sort=`
Lists decks, newest first by default.

| Query | Meaning |
|---|---|
| `q` | matches the title or the token (up to 100 characters) |
| `page` | from 1 |
| `limit` | 1 to 100, default 20 |
| `sort` | `updated` (default), `created`, `title` or `size` |

```json
{
  "items": [
    { "token": "k7m2x9p4qa", "title": "Quarterly review", "createdAt": 1764000000000, "updatedAt": 1764460800000,
      "version": 12, "slides": 12, "tempSlides": 3, "size": 48213, "viewers": 2 }
  ],
  "total": 120, "page": 1, "limit": 20, "pages": 6
}
```

`size` is the length of the stored deck JSON (characters, not media). `viewers` is the number of screens connected now.

#### `DELETE /api/admin/decks/:token`
Permanently deletes the deck: its row, live state, stats, media and any open screens (which receive `deck:deleted`). This cannot be undone. Response: `{ "ok": true }`, or `404 {"error":"Deck not found"}`.

#### `GET /api/admin/templates?q=&visibility=&page=&limit=`
Lists every user template, public or private.

| Query | Meaning |
|---|---|
| `q` | matches name, description, author or the owner's deck token (up to 80 characters) |
| `visibility` | `all` (default), `public` or `private` |
| `page`, `limit` | as above (`limit` up to 100, default 20) |

```json
{
  "items": [
    { "id": "f3c2…", "name": "Pitch deck", "category": "Business", "description": "…", "author": "…",
      "isPublic": true, "slides": 12, "createdAt": 1764460800000, "ownerToken": "k7m2x9p4qa", "size": 96001 }
  ],
  "total": 14, "page": 1, "limit": 20, "pages": 1
}
```

#### `DELETE /api/admin/templates/:id`
Deletes a user template, public or private, without its delete key. Response: `{ "ok": true }`, or `404 {"error":"Template not found"}`.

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
| `GET /admin` | site admin | only when `ADMIN_KEY` is set (otherwise `404`). The page calls §2.10 |
| `GET /:token/<screen>?k=KEY` or `?pin=PIN` | — | sets the matching cookie and redirects to the clean URL |

Every HTML screen is sent with a `Content-Security-Policy` that allows scripts only from the app origin (`script-src 'self'`). Inline scripts and inline event handlers do not run. The full policy is `PAGE_CSP` in `routes/pages.js`.

An unknown token returns the `notfound` page with status 404.

Static assets: `/public/*` (client modules and CSS), `/assets/*` (templates, fonts, images), `/vendor/pdfjs/*` (pdf.js from `node_modules`), `/manifest.webmanifest`, `/sw.js` (with `Service-Worker-Allowed: /`).

## 4. Socket.IO events

Socket.IO runs on the default `/socket.io` path. Every client event takes `(payload, ack)` and the ack is `{ ok: true, ... }` or `{ ok: false, error }`. A client that has not joined gets `{ ok: false, error: "join first" }`. A client without the required access gets `{ ok: false, error: "not allowed" }`.

| Event | Who | Payload |
|---|---|---|
| `join` | all | `{ token, role: 'editor'|'presenter'|'view'|'live', key?, pin?, name? }` → ack `{ ok, access, role, deck, deckVersion, state, serverTime, messages? }`. `messages` (last 200, visible to the caller) is sent to crew and presenter only. A refusal carries `needKey` / `needPin`. `locked: true` and `retryAfter` (seconds) show a PIN or key lockout. `blocked: true`, `error: 'Blocked by the crew'`, `retryAfter` and `minutes` show a crew block |
| `nav:next` `nav:prev` `nav:first` `nav:last` | crew, presenter | `{}` |
| `nav:goto` | crew, presenter | `{ slideId, step?, temp? }` |
| `studio:preview` | crew | `{ slideId, step?, temp? }` |
| `studio:previewNext` `studio:previewPrev` | crew | `{}` |
| `studio:take` | crew | `{ transition? }` |
| `studio:temp` | crew | `{ slideId, transition? }`: put a temp slide straight on air |
| `studio:pushEdits` | crew | `{}`: push held edits of the on-air slide |
| `studio:set` | crew; presenter for `blackout`, `freeze`, `hold` only | `{ key: 'blackout'|'freeze'|'hold'|'followMode'|'holdEdits'|'onAir', value: bool }`. A presenter sending another key gets `{ ok: false, error: 'not allowed' }` |
| `studio:transition` | crew | `{ transition: Transition | null }` |
| `overlay:set` | crew | `{ name: 'lowerThird'|'ticker'|'clock'|'countdown'|'logo', data: {...}, target?: 'program'|'preview' }`. `target` defaults to `program`. `'preview'` stages the overlay in `state.previewOverlays`, which only crew receives. Positions and images are sanitised (`docs/ARCHITECTURE.md` §4) |
| `overlay:take` | crew | `{ name? }`. Copies the staged overlay `name` (or all five overlays when `name` is omitted) to program. Ack `{ ok: true }`; the new state arrives in a `state` event |
| `msg:send` | crew, presenter | `{ text, to? }`. `to` is `all` (default), `crew`, `presenter` or a socket id from `presence`. Text is trimmed and max 500 characters. Ack `{ ok, message }`. Errors: `empty message`, `message too long (max 500)`, `recipient not found` (unknown id or a public socket), `Too many messages: slow down` (more than 20 in 10 s per socket). Fills `state.message` when crew sends to `presenter` or `all`, and `state.crewMessage` when the presenter sends to `crew` or `all` |
| `msg:history` | crew, presenter | `{}`. Ack `{ ok, messages }`: the last 200 messages visible to the caller |
| `message:send` | crew | `{ text }` (empty clears the banner). Crew to presenter, logged as `to: 'presenter'` and stored as `state.message`. Kept for older clients |
| `message:crew` | crew, presenter | `{ text }` (empty clears the banner). Presenter to crew, logged as `to: 'crew'` and stored as `state.crewMessage` (max 500 characters). `lastChange.kind` becomes `crew-message`. Kept for older clients |
| `crew:kick` | crew | `{ id, block?: bool, minutes?: number }`. `minutes` defaults to 60 and is clamped to 1 minute to 7 days. Removes the socket `id` (it receives `kicked`), and with `block` refuses that client's joins for `minutes`. Ack `{ ok, blocked, block? }`. Errors: `You cannot remove yourself`, `Not connected` |
| `crew:blocks` | crew | `{}`. Ack `{ ok, blocks: [{ id, name, role, until }] }`. `id` is an opaque hash used by `crew:unblock`. `until` is epoch ms |
| `crew:unblock` | crew | `{ id }`. Ack `{ ok, blocks }`. Error `Not blocked` for an unknown id |
| `deck:rotate` | crew | `{ what: 'pin' | 'editKey' }`. Ack `{ ok, pin }` or `{ ok, editKey }`. A new PIN removes every presenter-access socket. A new edit key removes every other crew socket. The caller stays connected and should open its editor link with the new key. Error `what must be 'pin' or 'editKey'` |
| `timer` | crew, presenter | `{ action: 'start'|'pause'|'reset'|'target', target?: ms }`. `action: 'target'` sets the countdown target in ms (clamped to 24 h). `0` or `null` clears it |
| `deck:slide` | crew | `{ slide, temp? }`: upsert one slide (main editing path, debounced ~250 ms client side). `slide.id` is required. Ack `{ ok, version }` |
| `deck:replace` | crew | `{ deck, baseVersion? }`: whole deck (reorder, delete, settings). `deck.slides` must be an array. A `baseVersion` that is no longer current is refused with `{ ok: false, error: 'stale', version }`. A client-sent `media` is ignored: the server keeps its own list |
| `deck:settings` | crew | `{ settings?, title? }` |
| `metrics:pong` | all | echo of `metrics:ping` payload `{ t }` |

Guarded events answer `{ ok: false, error: 'Deck deleted' }` once the deck no longer exists. `nav:goto`, `studio:preview` and `studio:temp` answer `{ ok: false, error: 'slide not found' }` for an unknown slide id.

Server to client:

| Event | Payload | Who receives it |
|---|---|---|
| `state` | live state snapshot | everyone in the deck room. Crew and presenter get notes and messages. Presenter access gets no `previewOverlays`. Public screens get the public view (no messages, no `previewOverlays`, no step notes) |
| `deck` | `{ deck, version, slideId, by }` | everyone in the deck room, with the same public or full split. Sent in full only for `deck:replace`, `deck:settings` and REST changes |
| `deck:slide` | `{ slideId, temp, slide, version, by }` | crew and presenter get the slide with notes. Public screens get it without notes, and only for temp slides or visible slides. When a visible slide becomes hidden, public screens get a full `deck` instead |
| `presence` | `[{ id, role, name, access, rtt, joinedAt }]` | crew and presenter only |
| `metrics:ping` | `{ t }` | everyone, every 5 seconds |
| `msg` | `{ id, text, at, from: { id, role, name }, to }`. `from.role` is `crew` or `presenter`. `to` is `all`, `crew`, `presenter` or a socket id | only the sockets the message is addressed to. The sender always gets its own copy. Public sockets never receive it |
| `kicked` | `{ blocked, minutes, reason }`. `reason` is `kicked`, `pin-rotated` or `key-rotated`. `minutes` is 0 unless `blocked` | the removed socket, just before it is disconnected. The client shows "You were removed" and does not reconnect |
| `deck:deleted` | `{ token }` | every socket of the deck, before it is disconnected. The client shows "This presentation was deleted" |

A `join` ack carries `state` and `deck` with the same public or full split, and `serverTime` for clock sync. Access on join comes from the `key` and `pin` in the payload, or from the httpOnly cookies on the handshake.

## 5. Deck schema and state

The deck, slide, element, animation, transition and live-state shapes are in `docs/ARCHITECTURE.md` §3 and §4.
