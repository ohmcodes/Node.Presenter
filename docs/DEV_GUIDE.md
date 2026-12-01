# StageSync copilot guide: the design and why

This guide is for the person changing the code. It explains the decisions behind the design, so you can change things without breaking what the decisions protect. Each section names the decision, the reason, the cost we accepted, and the checklist to run when you touch it. For the contracts (fields, events, endpoints) see `docs/ARCHITECTURE.md` and `docs/API.md`. For setup and recipes see `docs/DEVELOPER.md`.

## 0. The mental model in one paragraph

Several screens show the same show at the same time: an editor, a studio, a presenter console, a projector, and an optional monitor. One server process holds the truth. Clients send intents ("next", "take", "edit this slide"). The server applies each intent to the deck or the live engine, bumps a version number, and broadcasts the result. Every screen draws the state it received, with the same renderer. If you keep that loop intact, most features are small. If you put logic on a client that changes what the audience sees, you create a second source of truth, and that is where bugs come from.

## 1. The server is authoritative

**Decision.** `libs/socket.js` runs every navigation and studio intent through `LiveRoom` (`functions/liveState.js`). The server then sends the full `state` snapshot to the room. Clients never compute the next program position on their own, and they never assume an intent succeeded before the ack or the next `state` arrives.

**Why.** There are at least four writers (two or more crew members, a presenter with a clicker, and a timer). Each has a slightly different view of the network. If the client decided what is on air, two clicks in the same second would leave the projector and the studio disagreeing. A single engine with a monotonically increasing `version` gives one order of events. The client rule is simple: ignore a `state` whose `version` is older than the one it has (`public/js/core/sync.js`). The `version === 0` case is the initial state, which is always accepted.

**Cost.** Every intent is a round trip. The UI shows the result after the server answers, so a button can feel slow on a bad connection. We accept that, because the alternative is a projector that disagrees with the studio.

**Checklist when you add an intent.**
- Put the rule in `LiveRoom` (no sockets in it), and add a test in `test/liveState.test.js`.
- Add the socket handler with the right access check. Use `studio()`, `nav()` or `guard()` in `libs/socket.js`.
- Return a state that `broadcastState` sends to everyone. Never send state to only one client, because the other screens then drift.

## 2. Why `programSlide` is a frozen copy

**Decision.** `LiveRoom.programSlide` is a `structuredClone` of the on-air slide, taken when that slide goes on air (`refreshProgramSlide`). `/live` renders this copy, not the deck. The copy is sent as part of `state`.

**Why.** The projector must show what was taken, not what the editor currently contains. A crew member who is halfway through rewriting a slide must not change the projector. There is also a practical reason: `/live` does not need the deck. A public screen then receives only the slide it needs, and `publicState` strips speaker notes from that copy.

**How edits reach the projector.**
- A deck change to the on-air slide refreshes the copy (`deckChanged` → `refreshProgramSlide`).
- With **Hold edits** on, the refresh waits. `pendingEdits` becomes true, and the studio shows **Push edits**. Take, or Push, applies the held edits.
- Turning Hold edits off applies them at once.

**Cost.** The on-air slide is stored twice: once in the deck, once frozen in the live room. Keep both in sync through the functions above, and never mutate `programSlide` directly.

**Checklist when you change slide content.**
- Check `deckChanged` still runs for every deck write (REST `PUT`, `deck:slide`, `deck:replace`, imports, media changes).
- Check public output still strips notes (`publicState`, `stripNotes`).
- If the on-air slide is deleted, `ensureValid` falls back to the first slide. Test it.

## 3. Preview and program, and why `previewMode` is `next` or `manual`

**Decision.** The studio works like a broadcast switcher. **Preview** is what the crew is staging. **Program** is what is on air. **Take** copies preview to program with a transition. `state.previewMode` is either:
- `next`: preview always points at the position after program (`positionAfter`). Taking advances the show, and preview moves to the following position by itself.
- `manual`: a crew member picked the preview by hand. Preview stays where they put it until the next Take.

**Why.** Most of the time the crew wants "stage the next thing". When someone deliberately picks a slide, auto-advance must not overwrite that choice, so picking switches the mode to `manual`. Take switches back to `next`, because the pick has now been used. `ensureValid` rebuilds preview from program whenever the mode is `next`, so a slide insert or delete cannot leave preview pointing at nothing.

**Cost.** Two modes are easy to confuse in the UI. The studio shows "Auto: next position" or "Manual pick" next to the preview to make the mode visible.

**Checklist.**
- Any new code that moves program must also decide what preview does: call `setProgram`, which already re-derives preview in `next` mode.
- Auto-follow (`followMode`) is a shortcut: a preview pick goes straight to program. It is still a program change, so it goes through `setProgram`.

## 4. The temp-slide `returnTo` design

**Decision.** Temporary (interstitial) slides live in `deck.tempSlides`, outside the running order. Putting one on air stores `state.returnTo`, the deck slide that was on air. The rules:
- **Next** from a temp slide goes to `returnTo + 1`, or to `returnTo` when `settings.tempReturn === 'resume'`.
- **Prev** from a temp slide always goes to `returnTo`.
- Putting another temp slide on air while one is already on air keeps the original `returnTo`. Stacked temp slides therefore still return to the right place.

**Why each part.**
- *Separate list.* A break slide or a sponsor slide is not part of the talk. Keeping it out of `slides` means reordering the talk never moves it, and hiding or deleting talk slides never affects it.
- *`returnTo` stored in state, not derived.* The deck can change while the temp slide is on air. The crew may delete slide 5. If we derived "where to go back" from the current order, the answer would shift under them. A stored id is stable, and `ensureValid` falls back to the first slide only when the id has really disappeared.
- *Stacking keeps the first `returnTo`.* Otherwise a second interstitial would return to the first interstitial, which is not a slide in the talk.
- *`tempReturn` setting.* Some events want "the break is over, continue from the next slide", and others want "back where we were". Both are common, so it is a deck setting.

**Cost and duplication.** The rule is implemented twice: in `functions/liveState.js` (`leaveTempTarget`, `positionAfter`) and in `public/js/screens/common.js` (`nextSlideFrom`, used for the "next slide" monitors). They must agree. `test/liveState.test.js` covers the server copy. If you change the rule, change both, and check the presenter's "Next → N" label, which is computed on the client. Known mismatch: when `returnTo` is hidden, the client's `nextSlideFrom` falls back to the first visible slide, while the server goes to the next visible slide after `returnTo`. See §12.

## 5. Why `node:sqlite` with JSON documents, and why no bundler

**`node:sqlite`.** Node ships SQLite. A native dependency such as `better-sqlite3` needs a compiler or a matching prebuilt binary on each platform, which hurts Windows installs and slim Docker images. The database is small (one row per deck plus one live-state row), so SQLite's query power is not used much. What matters is that it is one file, it is transactional, and it needs no server.

**JSON documents, one row per deck.** The deck format changes often (every new element field, animation field or theme value). A JSON document per deck means a new field needs no migration. `normalizeDeck` fills in defaults when old decks load, so old data keeps working. Each row also holds `version`, so there is an optimistic version number without a schema.

**The cost, which is real.** Every save writes the whole deck JSON to SQLite. A single-slide edit (`deck:slide`) no longer copies the deck: `upsertSlide` changes the cached deck in place, and the other screens receive only that slide as a `deck:slide` patch. The SQLite row is still rewritten in full on each save. That is fine for a few hundred slides with images stored as files. A very large deck with heavy inline data would make saves slow. Media is stored as files, not inside the JSON, which keeps the row small. If decks grow, the next step is per-slide rows, not a bigger blob.

**Live state is persisted separately** (`live_state`, 500 ms debounce). After a restart the room restores the last program and preview, so the projector returns to the same slide.

**Why no bundler.** The front end is vanilla ES modules. The reasons:
- A change is saved and seen on the next refresh. No build step can be forgotten or go stale.
- The Electron and Android shells load the same files as the web server.
- The offline HTML export (`htmlPlayer.js`) embeds renderer sources as text and loads them through blob URLs. That works because the renderer is plain modules with no build-time rewriting.

**Cost.** No tree shaking, and import paths must be right. Browsers need the `/public/js/...` URLs to match the files exactly. We accept this because the app is a single-purpose tool, not a large SPA.

**Checklist.**
- A new deck field needs a default in `defaultSettings` or `newDeck`, and a fallback in `normalizeDeck`, so old decks load.
- A new table or column needs `CREATE TABLE IF NOT EXISTS` in `libs/db.js`. There is no migration runner, so an existing column change needs an explicit `ALTER` step, which does not exist yet.
- Do not add a dependency that needs a native compile.

## 6. One renderer for everything

**Decision.** `public/js/render/renderer.js` draws slides for the editor, the studio monitors, the presenter, the monitor, the projector, thumbnails, the PDF print view, and the offline HTML player. The stage is a fixed 1920 × 1080 box scaled to fit, so coordinates in the deck are stage pixels, not screen pixels.

**Why.** If the editor and the projector used different code, a slide would look right in the editor and wrong on the wall. Every bug report about "it looks different on the projector" would be hard to reproduce. With one renderer, preview, program and export are pixel-identical by construction, and a fix lands everywhere.

**Consequences.**
- A renderer change affects every screen. Check the editor, the studio, `/live` and an export before you merge.
- `loadRenderer()` in `screens/common.js` falls back to `stage-fallback.js` if the real renderer fails to load. The fallback draws text, shapes, images and the basic overlays. It is a safety net, not a second implementation to extend.
- Canvas (Prezi) mode is inside the same renderer. A canvas deck is one world with frames, not a separate renderer.

**Checklist when you change the renderer contract.** Update `docs/ARCHITECTURE.md` §7, `stage-fallback.js` if the change is visible there, the editor callers (`patchElement`, `placeElement`, `toStage`), and `htmlPlayer.js` if the player uses the changed function.

## 7. Access model: token, edit key, PIN, cookies, and stripped notes

**Three levels.** The token identifies a deck and is public. The **edit key** gives full control (`crew`). The **PIN** gives navigation, the timer, notes and messages (`presenter`). Anyone else is `public` and gets output only. The rules live in `libs/auth.js` (`can.*`), and every route and socket handler checks them.

**Why these choices.**
- *Token public, not secret.* It appears in every URL, including the projector's. Making it secret would mean the projector needs a secret too.
- *Edit key hashed.* `functions/tokens.js` stores a SHA-256 hash of the key. A leaked database does not reveal keys. Comparisons use `timingSafeEqual`, so the check does not leak through timing.
- *PIN is 6 digits and random.* It is short enough to type on a presenter's phone. It is only a navigation key, so guessing it cannot edit the deck. Wrong PINs and keys are counted per (deck, client IP): after 10 failures the pair is locked for 15 minutes (`libs/ratelimit.js`, `libs/auth.js`). That slows a brute force down but does not stop a botnet, so treat a leaked PIN as low-value. If it leaks, the crew rotates it with `deck:rotate` (§12 has the details). The PIN is kept in the deck row and checked on every join, so a new PIN takes effect at once.
- *httpOnly cookies.* The key and PIN live in cookies (`ss_key_<token>`, `ss_pin_<token>`). JavaScript on the page cannot read them, so a script injected into a slide cannot copy the key. The socket handshake sends the cookies, so `join` picks up access without the key in the page.
- *Secrets leave the address bar.* A link such as `/editor?k=KEY` sets the cookie and redirects to `/editor`, so the key does not stay in the history or the copied URL on screen (`routes/pages.js`). The API never reads `?k=`, so a key in a URL works only on the page routes. Share links are the exception: the presenter link carries `?pin=` until the first load moves it into a cookie.
- *Notes and messages are stripped for public.* `publicDeck`, `publicState` and `stripNotes` in `functions/roomHub.js` remove speaker notes and crew messages before anything reaches a public client. Presence is sent only to the notes room, so public clients do not see who is connected.

**Cost.** Two places keep the key in browser storage on purpose: `sessionStorage` (per tab, `ss_key_<token>` and `ss_pin_<token>` in `public/js/core/sync.js`) lets a page reconnect after a refresh when cookies are blocked. It is cleared when the tab closes. Do not use `localStorage` for secrets.

**Checklist when you add an endpoint or event.**
- Choose the lowest level that works, and use `requireAccess('crew')` or the `can.*` predicates. Do not check the key inline.
- If it returns deck or state data, check the public variant strips notes and messages.
- Add a test that a `public` or `presenter` caller is refused (see `test/api.test.js`).
- If the route or event checks a credential, go through `checkCreds` in `libs/auth.js`, which applies the lockout. Do not compare keys inline.

## 8. Why ids instead of indices

**Decision.** Slides are referenced by `id` everywhere: `state.program.slideId`, `state.preview.slideId`, `returnTo`, `studio:preview`, `nav:goto`, `slide_views`. Indices appear only for display ("slide 4 of 12").

**Why.** The running order changes constantly: drag and drop, hide, insert, delete, temp-to-deck copy. An index stored in live state would point at a different slide after any of those, and the projector would jump. An id moves with its slide, and `ensureValid` only has to handle the case where the id is really gone.

**Cost.** Every lookup is a search. A deck of a few hundred slides makes that negligible.

**Checklist.** Never store an index in state or in a stored row. Use `slideIndex` (or `visibleSlides`) only to show a number. Hidden slides are removed from `order()` in `liveState.js` and from `visibleSlides` on the client, so the displayed number skips them.

## 9. Debounced `deck:slide` vs `deck:replace`

**Decision.** Two write paths:
- `deck:slide` upserts one slide. The editor sends it about 250 ms after the last change to that slide (`persist.slide`). The server answers the other screens with a `deck:slide` patch carrying that one slide, not the whole deck.
- `deck:replace` sends the whole deck for structural changes: reorder, add, delete, settings-level changes. It is debounced about 200 ms, and it supersedes queued slide sends (`persist.replace` clears them). It carries `baseVersion`, so the server can refuse a stale write (`stale`) instead of overwriting newer edits.

**Why.** Two crew members editing different slides must not overwrite each other. A per-slide upsert only touches the slide you changed, so the other crew member's slide survives. A structural change (reordering) has to be consistent as a whole, so it sends the complete order. When a structural send is queued, sending each slide separately would only race with it, so the structural send carries the slide edits.

**Cost.** The rule "a stale whole-deck write can clobber a concurrent edit" is real for `deck:replace`. The client mitigates it: `persist.merge` keeps local slides that have unsent edits or are being typed into, and while a structural save is in flight it keeps the local structure. A REST `PUT /api/decks/:token` is a whole-deck overwrite with no merge. Use it only for admin tools.

**Checklist.** When you add a structural edit, send `persist.replace`. When you change one slide, send `persist.slide`. Test with two editor windows.

## 10. The media sandbox and CSP

**Decision.** Uploaded media is served from `/media/<token>/<file>` with `Content-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'; sandbox` and `X-Content-Type-Options: nosniff`. The HTML screens get their own script-only CSP (below). The JSON API sends no CSP: helmet's CSP is off in `libs/app.js`.

**Why.** An uploaded SVG or HTML file is script on its own origin if it is served from the app's origin. A malicious file could then read the edit key from the page. The sandbox header makes the media origin a non-script context, and `nosniff` stops a browser from guessing a different type. Upload types are checked too (`image/*`, `video/*`, `audio/*`, `application/pdf`, `font/*`).

**Why the screens' CSP only restricts scripts.** Slides embed iframes and media from anywhere (`embed` elements), so `routes/pages.js` (`PAGE_CSP`) allows any frame, image and media source. Scripts load only from our origin (`script-src 'self'`), with no inline scripts and no inline event handlers. Styles allow `'unsafe-inline'`, because the renderer positions elements with style attributes. Injected markup is handled by sanitising slide HTML: `public/js/render/sanitize.js` for text, and `notesHtml` for speaker notes, which allows a short list of tags and drops everything else.

**Checklist.**
- A new kind of uploaded file must be added to the `ALLOWED` pattern in `routes/media.js` on purpose, and you must check it renders in the sandbox.
- Any new place that renders user HTML must go through `sanitize.js` or `notesHtml`, never raw `innerHTML`.

## 11. The project-named volume and port 3018

**Decision.** Data lives in `stagesync-data/` locally and in the Docker volume `stagesync_data`, mounted at `/app/stagesync-data`. The port is always 3018.

**Why.** Many containers on one host use generic names such as `data`. A generic volume name can attach to someone else's data or be pruned with theirs. A project name is unique and easy to spot in `docker volume ls`. A fixed port means the Dockerfile, the compose files, the Caddy and nginx upstreams, Electron's local server and the Android launcher all point at the same address, and the docs can name it once.

**Checklist when you change the port or the volume.** Change all of these together: `Dockerfile` (`ENV PORT`, `EXPOSE`, health check URL), `docker-compose.yaml`, `deploy/docker-compose.prod.yaml`, `deploy/caddy/Caddyfile`, `deploy/nginx/stagesync.conf`, `deploy/electron` (`localPort`), `deploy/android` config, `.env.example`, and `deploy/README.md`. Search the repo for the old value before you merge.

## 12. Known gaps (be honest about these)

These are real limits in the current code. Each has a note so nobody assumes otherwise.

- **Whole-deck writes.** Every save rewrites the deck JSON in SQLite. Broadcasts are per slide, but the row is still written in full. Fine for normal decks, slow for very large ones.
- **Stats outlive manual deletes.** `slide_views` gets one row per slide change. `DELETE /api/decks/:token` does not remove a deck's rows. Only the `DECK_TTL_DAYS` cleanup does, so a long-lived busy deck keeps growing its rows.
- **Rotation is socket-only.** The crew can rotate the PIN or the edit key with `deck:rotate`, which is a socket event. There is no REST endpoint for it. A script cannot rotate without a live socket. The caller gets the new value in the ack and must open its editor link with the new key.
- **Blocks are in memory.** Crew blocks (`crew:kick` with `block`) are keyed on (deck, client IP) and reset on restart. A blocked client behind a shared NAT can block everyone on that address (§21).
- **Single process.** Live state is in memory, one room per deck. Run one process per data directory.
- **Duplicated temp-return rule.** `liveState.js` and `screens/common.js` both implement it. Keep them in sync (§4).
- **Client label differs for a hidden return point.** When `returnTo` is hidden, `nextSlideFrom` in `screens/common.js` falls back to the first visible slide, but `liveState.js` goes to the next visible slide after `returnTo`. The presenter's "Next → N" label can show a different slide from the one the server takes.
- **Limits live in memory.** The creation limit, the PIN and key lockouts, the crew blocks, the template and scripture rate limits, and the admin lockout are per process. They reset on restart and are not shared between processes.
- **Messages are kept in the room.** The message log lives in the `LiveRoom` and in `live_state`. It is not in a table of its own, so it is capped at the last 200 messages per deck (chapter 20).
- **Legacy formats need LibreOffice.** Without it, `.ppt .key .odp` import and `.odp` export return `415`.
- **Desktop and Android shells are not yet verified on real hardware.** Their status is 🧪 in `FEATURES.md`.

## 13. Pitfalls and "if you change X, also change Y"

| If you change | Also change |
|---|---|
| A slide or element field | `docs/ARCHITECTURE.md` §3, `functions/deckModel.js` (defaults and `normalize*`), importers and exporters that map it, `test/importexport.test.js` |
| A live-state field | `initialState` in `liveState.js`, `snapshot`, `publicState` if it is sensitive, `persistable` if it must not persist, `docs/ARCHITECTURE.md` §4, every screen that reads it (presenter, output, studio) |
| A socket event | `libs/socket.js` (guard and access), `docs/ARCHITECTURE.md` §5, `docs/API.md` §4, the client `sync.emit` caller, `test/api.test.js` |
| A REST route | `routes/*.js`, `libs/auth.js` if the access level changes, `docs/API.md` §2, `docs/ARCHITECTURE.md` §6, `test/api.test.js` |
| The renderer contract | `public/js/render/renderer.js`, `stage-fallback.js`, editor callers, `htmlPlayer.js`, `docs/ARCHITECTURE.md` §7 |
| An animation effect | `animate.js` (`entranceFrames` or `emphasisFrames`, and the exit reverse map), `public/js/editor/animpanel.js` (`EFFECTS`), the PPTX exporter mapping, `docs/ARCHITECTURE.md` §3, `docs/USER_GUIDE.md` |
| Temp-slide return rules | `liveState.js` (`positionAfter`, `leaveTempTarget`), `screens/common.js` (`nextSlideFrom`), `test/liveState.test.js`, `docs/USER_GUIDE.md` |
| Access rules or cookie names | `libs/auth.js`, `routes/pages.js`, `libs/socket.js` (cookie parse), `public/js/core/sync.js` (`sessionStorage` keys), `docs/API.md` §1 |
| Hotkey actions | `public/js/core/hotkeys.js` (`ACTIONS` and `DEFAULT_BINDINGS`), the handlers in the editor, studio, presenter and output screens, `public/js/studio/hotkey-settings.js`, `docs/USER_GUIDE.md` |
| Import formats | `functions/importers/index.js` (`SUPPORTED` and the dispatch), `public/js/io/io.js` (`ACCEPT`), `docs/API.md` §2.6, `docs/USER_GUIDE.md` |
| Export formats | `functions/exporters/index.js` (`FORMATS`), `public/js/io/io.js` (`FORMATS` list), `docs/API.md` §2.7, `docs/USER_GUIDE.md` |
| Metric names | `libs/metrics.js`, `docs/API.md` §2.1, any dashboard that reads them |
| Templates or fonts | the JSON catalogue, `assets/fonts` and `fonts.json`, `CREDITS.md` (fonts and graphics must be open-licensed) |
| The logo | `assets/icons/logo.svg` and `maskable.svg`, then `node deploy/scripts/make-icons.js` (the geometry is duplicated there) |
| Shipped client files | bump `VERSION` in `public/sw.js` on release. `/public/js/` and `/public/css/` are network-first, so a deploy reaches clients at once. The bump drops the old caches |
| A screen's HTML, or an inline script or handler | `routes/pages.js` (`PAGE_CSP`). Scripts load only from the app origin, so inline scripts and `onclick=` attributes do not run. Put the code in `public/js/` and bind it there |
| A credential check, a new limit or a create endpoint | `libs/auth.js` (`checkCreds`, `deckParam`), `libs/ratelimit.js` (`authFailed`, `limitCreate`), `docs/API.md` §1 and §2.3 |
| The `deck:slide` or `deck:replace` payload | `libs/socket.js` (validation, `baseVersion`, server-kept `media`), `public/js/core/sync.js` (patch handling), `docs/ARCHITECTURE.md` §5, `docs/API.md` §4 |
| Electron settings IPC | `deploy/electron/preload-settings.js` and the `fromSettingsWin` sender check in `deploy/electron/main.js`. Keep both: the preload is only the bridge, and the sender check is the control |
| The `DECK_TTL_DAYS` cleanup or the delete path | `functions/cleanup.js`, `functions/deckStore.js` (`deleteDeck`), `routes/decks.js` and `libs/socket.js` (disconnects), `docs/DEVELOPER.md` §3 |
| The port or volume | the list in §11 |
| The deck-level default `background` or `transition` | `defaultSettings` in `deckModel.js`, the themes in `themes.json`, and `functions/templates.js` when a theme is applied |
| A message field or recipient group | `functions/messages.js` (`makeMessage`, `canSee`, `isGroup`), `libs/socket.js` (`msg:send`, `msg:history`, the join ack), `public/js/screens/messages.js`, `public/js/studio/*` (the Messages tab), `docs/ARCHITECTURE.md` §5 and §4 |
| The overlay fields or positions | `functions/overlayModel.js` (`defaultOverlays`, `cleanOverlayPatch`, `POS9`), `public/js/render/overlays.js`, the studio's overlay pickers, `docs/ARCHITECTURE.md` §4, `test/liveRound2.test.js` |
| A step note or element flag | `functions/deckModel.js` (`normalizeStepNotes`, element `hidden` and `name`), `functions/roomHub.js` (`stripNotes` removes `stepNotes` too), `public/js/render/elements.js` (hidden elements), `public/js/editor/notes.js`, `public/js/editor/elementlist.js` |
| Scripture | `functions/bible.js` (`VERSIONS`, the cache), `routes/bible.js` (rate limit), `deploy/scripts/fetch-bible.js` (sources and licences), `public/js/studio/bible.js`, the scripture layouts in `assets/templates/temp-slides.json`, `docs/API.md` §2.9 |
| The admin surface | `functions/admin.js` (`checkAdmin`, lockout), `routes/admin.js`, `routes/pages.js` (the `/admin` route), `public/js/admin.js`, `docs/API.md` §2.10. Keep the 404 when `ADMIN_KEY` is empty |

## 14. Reading order for a new contributor

1. `docs/ARCHITECTURE.md`. The contract.
2. `functions/liveState.js` and its test. The engine, in pure logic.
3. `functions/deckStore.js` and `functions/roomHub.js`. Where decks and rooms live, and how changes are broadcast.
4. `libs/socket.js`. How intents become engine calls.
5. `public/js/render/renderer.js`. The one renderer.
6. `public/js/core/sync.js` and `public/js/screens/common.js`. How a screen follows the state.
7. `public/js/editor/persist.js`. How edits leave the browser.

Once you have read those seven, the rest of the code is detail that follows the same rules.

## 15. Why the presenter has three studio keys

**Decision.** `can.setKey` in `libs/auth.js` lets a presenter change only `blackout`, `freeze` and `hold` (`PRESENTER_SET_KEYS`). Every other `studio:set` key is refused with `{ ok: false, error: 'not allowed' }`. The client hides the other switches for a presenter, but the server is the check.

**Why.**
- *The PIN is shared more widely than the edit key.* It goes on a stage, to a presenter's phone, sometimes to a speaker's assistant. A key that opens the whole studio would be a key to the running order.
- *Those three are safe to undo.* Blackout, freeze and hold change what the projector shows right now, and one press puts it back. They do not change slides, the running order, overlays or the deck. A presenter who sees a mistake on the projector needs to stop it at once without asking the crew.
- *Everything else changes content or the audience's view in ways that need the crew.* `followMode` and `holdEdits` change how the crew works. `onAir` changes whether the show is live at all. These stay crew-only.

If you add a switch, decide first whether a presenter needs it during a talk. If the answer is yes, it must also be reversible in one step. Then add it to `PRESENTER_SET_KEYS` and add a test that a presenter can set it and that the other keys are refused.

## 16. Why crew messages are stripped for public

**Decision.** `state.crewMessage` (presenter → crew) is removed for `public` callers, the same way as `state.message` (crew → presenter) and speaker notes. `publicState` in `functions/roomHub.js` and `GET /api/decks/:token/state` build the public copy.

**Why.** The message is an internal instruction, such as *Skip to Q&A*, *Mic issue* or *Running late*. A projector, a viewer on `/view`, or a stranger who has the live link must not see it. Public screens also share the state object with the renderer, so a leaked field would reach the screen. Stripping on the way out, rather than hiding it in the client, means a new client cannot forget it.

**Rule for new fields.** Build the public copy from an explicit allow-list, or remove the crew-only fields from a copy. Never send the full state and expect the client to hide it. Add the field to the stripping function and to the test that checks a public join.

The message log (`msg`, `msg:history`, and the join ack) follows the same rule through `canSee` in `functions/messages.js`. A public socket is never a recipient, and `msg:history` answers only the caller's visible messages. Chapter 20 explains why the log is kept out of `state`.

## 17. Why user templates have hashed delete keys and their own rate limit

**Decision.** Saving a template (`functions/userTemplates.js`) returns a random `deleteKey` once. Only `hashKey(deleteKey)` is stored in `user_templates.delete_key_hash`. Deleting checks the hash with `safeEqual`. The crew of the source deck can also delete the template, through its edit key.

**Why hashed.** A database backup, a copied file or a SQL error log must not let someone delete other people's templates. This is the same reasoning as the edit key (§7). Shown once, the key is the owner's proof. It is not recoverable, and that is deliberate.

**Why a separate limit.** `RATE_LIMIT_TEMPLATES_PER_HOUR` (default 20 per IP) is not the deck-creation limit. A template save stores up to 2 MB, and the community gallery is public. Without its own limit, one address could fill the gallery with spam, and a crew member who saves templates would burn the quota for creating decks. The per-deck cap (`MAX_TEMPLATES_PER_DECK`, default 50) and the size cap (`MAX_TEMPLATE_KB`) bound the storage that one deck can use.

**Why the preview is small.** The community list returns a first-slide preview and never the whole deck. It is `null` above 120 KB. The full deck is fetched only by `GET /api/templates/user/:id`.

## 18. Why animated SVGs are inlined, scoped and paused in thumbnails

**Decision.** Animated backgrounds (`backgrounds.json` entries with `animated: true`) are fetched as text and inserted into the slide's own DOM by `paintTemplate` in `public/js/render/deckTheme.js`. Their ids are made unique by `uniquifySvgIds` in `public/js/render/sanitize.js`, which appends a per-instance suffix (`-s<n>`). Thumbnails and `prefers-reduced-motion` pause the motion.

**Why inline, not `<img>`.** An `<img>` SVG runs in its own document. Its CSS cannot be paused from outside, and its SMIL animations cannot be controlled by the page. Inline SVG follows the page's CSS and lets the renderer pause SMIL with `pauseAnimations()`. The gallery's thumbnails then stay still, and a 26-tile grid does not run 26 animations.

**Why prefix the ids.** Several inline SVGs live in one document. If two backgrounds both contain `id="grad"`, the second `url(#grad)` resolves to the first one's gradient. A per-instance suffix keeps each background self-contained. The rewrite covers `id="…"`, `url(#…)` and `href="#…"`. It does not rewrite SMIL `begin="<id>.end"` references. A background that uses them across elements needs `uniquifySvgIds` extended first, or its timing kept inside one element.

**Cost.** Inlined SVG is parsed on the main thread. Keep the animated files small (a few KB each) and avoid filters that are expensive to repaint over a full-screen slide. Check a deck with a full-bleed animated background on a projector-class laptop before you add more of them.

## 19. Why the public HTML download is cached per deck version

**Decision.** `GET /api/decks/:token/public/html` (`routes/export.js`) builds the single-file HTML with `buildPublicHtml` and keeps the result in a small in-memory map, keyed by token and checked against the deck's `version`. The map holds at most 20 decks, the oldest is dropped first.

**Why.** Building means reading every media file and inlining it, up to a 60 MB budget. A talk with an audience of 200 can all click *Download* in the first minute, and each click would otherwise repeat the whole build. Keying by `version` keeps the cache correct: every save bumps the version, so the next download rebuilds. There is no time-based expiry to get wrong.

**Limits.** The cache is per process, like the live rooms (`docs/DEVELOPER.md` §10, single process). A second process builds its own copy, which is correct but slower. The response is `Cache-Control: no-store`, so the browser never serves an old file. Warnings about skipped media are sent in `X-Export-Warnings`, not in the file, so the file stays clean.

**Access.** The route is `public`, because the viewers who download it have no key. The deck setting `settings.publicDownload` (default `true`) is the switch. The crew turns it off, and the route then answers `403` before it reads the cache.

## 20. Why messages are kept out of `state`

**Decision.** Messages between the crew and the presenter are a separate log (`LiveRoom.messages`, the last 200 per deck, in `functions/messages.js`). They travel as `msg` events to their recipients, and `msg:history` and the join ack return the caller's visible part. The log is saved with the live state, but it is never a field of `state`. The two banner fields, `state.message` and `state.crewMessage`, stay for the banners.

**Why.**
- *`state` goes to the whole room.* A `state` broadcast reaches every socket of the deck, and public sockets get a filtered copy. A message addressed to one crew member, or to the presenter only, would have to be filtered out of every broadcast. A per-recipient log is simpler and cannot leak through a missed filter.
- *`state` is a show snapshot.* Clients ignore a `state` whose `version` is older than theirs (§1). A chat message is not a change to the show. Putting it in `state` would bump the version on every note and make the screens redraw for nothing.
- *The size.* Two hundred messages in every snapshot would be sent on every navigation, timer tick and overlay change.
- *History after a reconnect.* The join ack returns the visible history, so a presenter who refreshes the console keeps the conversation. Messages addressed to one socket id are tied to that socket, so after a reconnect they are not in the history. That is the rule, not a bug.

**Cost.** Two delivery paths (`msg` and the banner fields) must agree. `msg:send` updates the banner field when crew sends to `presenter` or `all`, and when the presenter sends to `crew` or `all`. The older `message:send` and `message:crew` events still work, and they also log. The 20-messages-per-10-seconds limit is per socket and in memory.

**Checklist when you add a recipient or a message rule.**
- Change `canSee` and `isGroup` in `functions/messages.js`. The live `msg` event and `msg:history` both use it, so they cannot disagree.
- Public sockets are never recipients. Keep that when you change the rule.
- Add a test in `test/liveRound2.test.js` for the routing rule and the 200-message cap.

## 21. Why blocks never apply to edit-key holders

**Decision.** `crew:kick` with `block` refuses future joins from that client's (deck, IP) for `minutes`. The join check skips every socket with crew access (`libs/socket.js`, the `c.access !== 'crew'` test). A crew member can be removed and blocked, but a crew member who holds the edit key is never refused a join.

**Why.**
- *The key is the owner's proof.* Whoever holds the edit key owns the deck. A block that could lock out the owner would let one crew member lock out the others, or lock themselves out by mistake, in the middle of a show.
- *The IP is often shared.* Venue Wi-Fi, a phone hotspot and a corporate proxy put many people on one address. A block on one screen would then block every screen on that address, including the crew's own laptop. Crew access is never blocked, so this affects only presenter and viewer sockets.
- *A block is for a disruptive screen.* It is meant for a presenter or viewer link that is misbehaving or was shared by mistake. It should not be a tool for the crew to fight each other.

**Cost.** A removed crew member who still holds the edit key can come straight back. That is intended. If a device must lose access, the crew rotates the edit key with `deck:rotate`, which removes every other crew socket. The block is in memory, so a restart clears it.

**Checklist.** Keep the crew check first in the join path. If you change how blocks are keyed, check the shared-IP case above. Add a test that a crew socket with the key is not refused.

## 22. Why previewOverlays is crew only

**Decision.** `state.previewOverlays` is the overlay set the crew has staged but not yet put on air. The server removes it for presenter and public sockets (`presenterState` and `publicState` in `functions/roomHub.js`). Only the crew sees it. The crew moves it on air with `overlay:take`.

**Why.**
- *Public screens would show staged text.* `/view` and `/live` are public, so a lower third or ticker that the crew has written but not taken would appear on the public pages before it is on air.
- *The presenter does not need it.* The presenter console shows what is on air. The staged overlay is the crew's work, and the presenter sees the result when it goes to air.
- *The preview monitor is a crew tool.* Only the crew's Preview monitor draws it, the same as the slide preview.

**Cost.** Two overlay sets exist (`previewOverlays` and `overlays`). The sanitiser in `functions/overlayModel.js` runs on both. A new overlay field must be added to both.

**Checklist.** Any new overlay field goes through `cleanOverlayPatch`, `defaultOverlays` and `mergeOverlays`. Check that the public and presenter `state` omit `previewOverlays` in `test/liveRound2.test.js`.

## 23. Why the Bible is online first, with an opt-in offline download

**Decision.** A translation is served from `DATA_DIR/bible/<id>.json` when that file exists. Otherwise the passage comes from the public-domain online service, with a timeout and an in-memory cache. The offline files are not in the repository or the image. The operator downloads them with `npm run bible:fetch -- <ids>`. Keyword search works only on the offline files. Only public-domain translations are offered.

**Why.**
- *Nothing to set up.* A fresh install can look up a passage with no download, which is the common case.
- *The files are big.* Each translation is several megabytes. Shipping them in every install and image would bloat both, for users who never use scripture.
- *Venues without internet.* A church or conference room with no network on the day needs the offline files. So the download exists, but it is an explicit step taken before the event.
- *Licences.* Only public-domain translations are listed, so the repository needs no licence file beyond the sources named in `deploy/scripts/fetch-bible.js`.

**Cost.** Search needs the offline step, and the error message says so. The online path depends on a third-party service, which can be slow or down. The 8-second timeout and the rate limit (`RATE_LIMIT_BIBLE_PER_MIN`) protect that service and this server. `ylt` has no online copy, so it is offline only.

**Checklist.** Keep the offline file format (described at the top of `functions/bible.js`) and the converter in `deploy/scripts/fetch-bible.js` in step. Add a new public-domain translation to `VERSIONS` and to the fetch script's `SOURCES` together. Test with the fixture in `test/fixtures/bible`, and keep the online path stubbed in tests.

## 24. Why deck:deleted is sent before disconnecting

**Decision.** Deleting a deck (`DELETE /api/decks/:token`, or the admin page) first emits `deck:deleted { token }` to every socket of the deck, then disconnects them (`functions/roomHub.js`, `disconnectDeck`).

**Why.**
- *A reason on screen.* A disconnected screen would otherwise retry and show "connection lost" for ever. With the event first, it shows "This presentation was deleted" and a link home. It stops reconnecting, so no screen keeps asking the server for a deck that no longer exists.
- *The order matters.* The event must go before the disconnect, because a disconnected socket receives nothing.
- *Kicks work the same way.* A removed socket gets `kicked` before its disconnect, for the same reason.

**Cost.** The event is best effort. A screen that is already offline when the deck is deleted learns of it only when it reconnects, and then the join returns "Deck not found". That is correct, just less informative.

**Checklist.** Any new code path that removes a deck must go through `removeDeck` or `disconnectDeck`, so the event is sent. Test that a connected screen receives `deck:deleted`, as `test/liveRound2.test.js` does.

## 25. Why hidden elements still show faded in the editor

**Decision.** An element with `hidden: true` is skipped by every render except the editor's canvas (`public/js/render/elements.js`). In the editor it is drawn faded (`editor.css`), so it can still be selected, unhidden and found. The audience, the presenter, the monitors, the thumbnails and the exports never draw it.

**Why.**
- *A hidden element must stay findable.* If the editor skipped it too, the crew could hide an element and then lose it. The element list in the Design tab can select it, but a faded element on the canvas is the obvious way back.
- *Hidden is not secret.* Hidden elements are still in the deck JSON, and the public download may still contain them. Hidden means "not drawn", not "not sent". Do not put secrets in a hidden element.
- *One renderer.* The `el.hidden` check is one line in the shared renderer, so every screen gets the same rule without its own copy. The editor keeps drawing them faded through its own `edit` mode.

**Cost.** A hidden element is still in the data sent to clients. The fade is an editor style, so a change to it must be checked in the editor only.

**Checklist.** New render paths must skip `hidden` elements. The editor path must keep drawing them faded. Check the offline export (`functions/exporters/htmlPlayer.js`) too, since it embeds the renderer.
