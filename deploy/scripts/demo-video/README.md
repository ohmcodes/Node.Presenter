# StageSync demo video

A scripted recorder that plays a short live show across all four StageSync screens side by side
(Editor + Studio, Presenter, Live, View) and saves it as a video with captions.

```bash
npm run demo:video
```

Output:

| File | What |
|---|---|
| `deploy/scripts/demo-video/out/stagesync-demo.mp4` | 1920×1080, 30 fps, H.264 (yuv420p, faststart), about 4 minutes, 24 steps |
| `deploy/scripts/demo-video/out/stagesync-demo.srt` | Subtitles, one cue per caption |
| `deploy/scripts/demo-video/out/steps.json` | Start time of each step, skipped steps and warnings |
| `docs/media/demo-preview.gif` | 15 s preview (960 px wide) for the README |

`out/` is git-ignored. Re-running overwrites everything.

## Requirements

- Google Chrome installed (`C:/Program Files/Google/Chrome/Application/chrome.exe`, or set `CHROME_PATH`).
  Playwright (`playwright-core`, a dev dependency) drives it. No Playwright browser download is needed.
- `ffmpeg` on `PATH`.
- Port 3019 free (set `DEMO_PORT` to change it).

## How it works

1. `record.js` starts its own server (`node server.js`, `PORT=3019`, `DATA_DIR` = a fresh temp folder),
   so it never touches real data or the dev server on 3018. The server is always killed at the end.
2. It creates a deck from a template (`DEMO_TEMPLATE`, default `demo:live-event-demo`) through
   `POST /api/decks`. If the deck has no click animations, it adds two builds to the third slide so
   the presenter's NEXT has something to show.
3. It opens `stage.html`, the "director" page, at 1920×1080. It holds a 2×2 grid of iframes with a
   label bar per screen, a caption bar at the bottom, a fake cursor and the title and outro cards.
   - Editor and Presenter load from `http://localhost:3019` (same origin as the director page), so the
     `?k=` / `?pin=` redirects store their cookies normally.
   - Live and View load from `http://127.0.0.1:3019`. That is another host with its own cookie jar,
     so they join as the **public** audience, like a real projector or phone. That is also why the
     viewer ⋯ menu appears on View. The recorder removes the frame-blocking headers for those two
     pages inside its own browser only. The app is not changed.
   - A full-frame scene (`d.full(url)`) can cover the grid for pages that are not one of the four
     screens: the home page (Continue presentation, categories, pagination) and the help page.
4. Before the show it sets per-step speaker notes on the build slide (`deck:slide`), so the presenter
   shows "Step n / N". The server runs with `TRUST_PROXY=1` so the hidden "Unknown laptop" socket
   (`d.stranger()`, joined with the PIN and a fake `X-Forwarded-For` address) can be blocked from the
   Crew tab without blocking the browser screens, which all share 127.0.0.1.
5. It plays the steps in `steps.js`. Most actions are real clicks in the real UI. Before each click
   the element glows yellow and a cursor moves to it. A socket.io connection with the edit key covers
   the few things that have no button (for example, fast-forwarding the countdown).
6. The page is captured with the Chrome DevTools screencast (JPEG frames with timestamps). ffmpeg
   turns the frames into a constant 30 fps H.264 file. The captions are drawn in the page and also
   written to the `.srt` file.

## Editing the script

Everything a viewer sees and reads is in **`steps.js`**:

- `INTRO_CARD` / `OUTRO_CARD`: HTML for the title and end cards.
- `STEPS`: one object per step:

```js
{
  id: 'take',                       // name in logs and steps.json
  tiles: ['editor', 'live'],        // screens to highlight; the others are dimmed
  title: '<i>TAKE</i>: Preview goes on air',   // caption headline (<i> = yellow)
  body: 'One click on TAKE …',      // caption text
  min: 8,                           // minimum seconds on screen
  async run(d) {                    // the actions
    await d.click('editor', '[data-act="take"]', { required: true, after: 3500 });
  },
}
```

The `d` helpers are listed at the top of `steps.js`. The main ones are `click`, `point` (glow without
a click), `select`, `type`, `say` (change the caption mid-step), `wait` and `emit` (socket event as crew).
Also: `swipe` (a real touch swipe with a drawn finger), `full` (full-frame scene), `stranger` (an extra hidden
socket) and `click(…, { confirm: true })` (accepts the `confirm()` the click opens).

- **Change a caption:** edit `title` / `body` or a `d.say(...)` text. The `.srt` file follows.
- **Change the pace:** change `min`, the `after:` delay of a click, or the `d.wait(ms)` calls.
- **Add a step:** add an object to `STEPS`. The step counter in the caption bar updates by itself.
- **UI changed:** prefer selectors by id, `data-*` attribute or visible text
  (`(f) => f.locator('button', { hasText: 'Take now' })`). If an element is missing, the recorder
  warns and goes on. With `{ required: true }` or `d.skip()` it skips the rest of that step. After a
  run, check `out/steps.json` → `skipped`.
- **GIF preview:** `GIF_FROM_STEP` and `GIF_SECONDS` in `steps.js`.

## Options

```bash
node deploy/scripts/demo-video/record.js --headed        # watch the browser while it records
node deploy/scripts/demo-video/record.js --keep-frames   # keep the temp folder (frames, server.log)
```

Environment: `DEMO_PORT` (3019), `DEMO_TEMPLATE` (`demo:live-event-demo`), `CHROME_PATH`.

The 📖 Scripture step needs network access (bible-api.com) unless an offline Bible is installed; without
it the step shows a note and is listed in `steps.json` → `skipped`.

Checking a frame of the finished video:

```bash
ffmpeg -ss 60 -i deploy/scripts/demo-video/out/stagesync-demo.mp4 -frames:v 1 frame-60s.png
```
