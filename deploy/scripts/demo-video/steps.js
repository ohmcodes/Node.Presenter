// The demo script: one entry per step, played in order by record.js.
//
// Each step:
//   id     short name (used in logs, steps.json and GIF_FROM_STEP)
//   tiles  which screens to highlight: 'editor' | 'presenter' | 'live' | 'view' (others are dimmed);
//          [] = none (used with the full-frame scene)
//   title  caption headline (HTML allowed; <i>…</i> = yellow highlight)
//   body   caption text (HTML allowed); d.say('…') replaces it mid-step
//   min    minimum length of the step in seconds (the step waits if its actions finish sooner)
//   run    async (d) => { … } using the director helpers:
//            d.click(tile, selectorOrFn, { dbl, required, optional, confirm })  point + glow + click; false when missing
//                                                              (confirm: true accepts the confirm() the click opens)
//            d.point(tile, selectorOrFn)                       point + glow, no click
//            d.select(tile, selector, value, { prompt })       <select>; prompt answers a prompt() it opens
//            d.type(tile, selector, text)                      click, clear, type like a person
//            d.typeKeys(text) / d.press(tile, key)             keyboard into whatever has focus
//            d.swipe(tile, selector, 'left'|'right'|'up'|'down')  a real touch swipe, with a finger drawn on top
//            d.full(url, { readySel, label }) / d.full(null)   full-frame scene over the grid (tile name 'full')
//            d.stranger({ role, name })                        an extra hidden socket (someone else's laptop)
//            d.say(html)  d.wait(ms)  d.load(tile, url)  d.exists(tile, sel)  d.warn(msg)  d.skip(msg)
//            d.emit(event, payload)                            socket.io as crew (for things with no button)
//            d.state()  d.serverNow()  d.timerElapsed()        live state seen by that socket
//          A selector can be a CSS string or a function (frameLocator) => Locator, e.g.
//            (f) => f.locator('button.qm-chip', { hasText: 'Mic issue' })
//          A missing element warns and the step goes on; d.skip() or { required: true } skips the rest of the step.
//
// Keep the pace readable: about 6–14 s per step, and every caption on screen for at least ~4 s.
// Change captions freely; record.js builds the .srt from them.

const ALL = ['editor', 'presenter', 'live', 'view'];
const studioTab = (name) => `.st-tab[data-tab="${name}"]`;
const thumb = (n) => `.st-strip .st-thumb >> nth=${n}`;

// Scroll the studio so an element sits at the top of the editor tile (the studio is taller than the tile).
async function scrollStudio(d, sel, block = 'start') {
  const f = await d.frame('editor');
  await f?.evaluate(([s, b]) => document.querySelector(s)?.scrollIntoView({ block: b, behavior: 'smooth' }), [sel, block]).catch(() => {});
  await d.wait(500);
}

export const INTRO_CARD = `
  <div>
    <div class="logo">STAGE<span>SYNC</span></div>
    <div class="tag">One live show. Four screens. Always in sync.</div>
    <div class="four">
      <div><b>① EDITOR + STUDIO</b><span>The crew builds slides and runs the show: Preview → TAKE → Program</span></div>
      <div><b>② PRESENTER</b><span>The speaker's console: NEXT, notes, next slide, timer, messages</span></div>
      <div><b>③ LIVE</b><span>The projector or TV: exactly what the audience sees</span></div>
      <div><b>④ VIEW</b><span>A crew or audience monitor, on any phone or screen</span></div>
    </div>
    <div class="foot">Every screen is just a browser link · <b>stagesync.ohmcodes.com</b></div>
  </div>`;

export const OUTRO_CARD = `
  <div>
    <div class="logo">STAGE<span>SYNC</span></div>
    <div class="tag">Editor · Studio · Presenter · Live · View: in sync over the network</div>
    <div class="foot" style="margin-top:40px;font-size:24px;line-height:1.7">Preview → TAKE / CUT · overlays · temp slides · scripture · messages<br>step notes · touch gestures · crew safety · works on any browser</div>
    <div class="foot" style="margin-top:46px;font-size:34px"><b>stagesync.ohmcodes.com</b></div>
    <div class="foot" style="margin-top:18px">© 2026 ohmcodes.com</div>
  </div>`;

// The GIF preview (docs/media/demo-preview.gif) starts at this step and lasts GIF_SECONDS.
export const GIF_FROM_STEP = 'take';
export const GIF_SECONDS = 15;

export const STEPS = [
  {
    id: 'intro',
    tiles: ALL,
    title: 'Four screens, one live show',
    body: 'Each screen is a browser link on a different device. The server keeps all of them in sync.',
    min: 8.5,
    async run(d) {
      const say = [
        ['editor', '<b>① Editor + Studio</b>: the back crew edits slides and runs the show.'],
        ['presenter', '<b>② Presenter</b>: the speaker\'s console, opened with a 6-digit PIN.'],
        ['live', '<b>③ Live</b>: the projector or TV. This is what the audience sees.'],
        ['view', '<b>④ View</b>: a monitor that follows the crew\'s Preview. Public, read-only.'],
      ];
      for (const [tile, text] of say) { await d.focus([tile]); await d.say(text); await d.wait(2000); }
      await d.focus(ALL);
    },
  },
  {
    id: 'edit',
    tiles: ['editor', 'live', 'presenter'],
    title: 'Edit a slide: <i>every screen updates</i>',
    body: 'Double-click the headline and type. It saves at once, and the slide on air redraws on Live and on the presenter\'s ON AIR monitor.',
    min: 8,
    async run(d) {
      await d.click('editor', '#tab-slides .slide-item', { after: 400 });
      const headline = (f) => f.locator('#canvas-host .ss-el', { hasText: 'Welcome' });
      const target = (await d.exists('editor', headline)) ? headline : (f) => f.locator('#canvas-host .ss-el').filter({ has: f.locator('.ss-text-body') });
      if (!(await d.click('editor', target, { dbl: true, required: true, after: 400 }))) return;
      const f = await d.frame('editor');
      await f.page().keyboard.press('Control+A');
      await d.typeKeys('Hello, Main Hall!', 75);
      await d.wait(600);
      await f.page().keyboard.press('Escape');
      await d.wait(1800);
    },
  },
  {
    id: 'studio',
    tiles: ['editor', 'view'],
    title: 'Studio: put the next slide in <i>Preview</i>',
    body: 'The crew opens the Studio and clicks a slide. It goes to Preview only: the View monitor shows it, the audience does not.',
    min: 7,
    async run(d) {
      await d.click('editor', '.mode-tabs button[data-mode="studio"]', { required: true, after: 1300 });
      await d.click('editor', thumb(1), { after: 2000 });
    },
  },
  {
    id: 'take',
    tiles: ALL,
    title: '<i>TAKE</i>: Preview goes on air with a transition',
    body: 'TAKE plays the transition picked above it (Zoom here). Live, the presenter\'s ON AIR monitor and Program switch together.',
    min: 8,
    async run(d) {
      await d.select('editor', '[data-in="trType"]', 'zoom');
      await d.wait(500);
      await d.click('editor', '[data-act="take"]', { required: true, after: 3200 });
    },
  },
  {
    id: 'cut',
    tiles: ['editor', 'live'],
    title: '<i>CUT</i>: on air instantly, no transition',
    body: 'Pick the next slide in Preview, then CUT: it replaces Program in one frame. "? How it works" explains both in the studio.',
    min: 7.5,
    async run(d) {
      await d.click('editor', thumb(2), { after: 1200 });
      await d.click('editor', '[data-act="cut"]', { required: true, after: 1000 });
      await d.click('editor', '[data-act="howto"]', { optional: true, after: 2300 });
      await d.click('editor', '[data-act="howto"]', { optional: true, after: 200 });
    },
  },
  {
    id: 'next',
    tiles: ['presenter', 'live'],
    title: 'Presenter: <i>NEXT</i>, click by click, with <i>step notes</i>',
    body: 'Builds play one click at a time on every screen. The notes follow the click: "Step n / N" shows what to say right now.',
    min: 11,
    async run(d) {
      await d.point('presenter', '.pc-notes', { glowMs: 1800 });
      await d.wait(1400);
      await d.say('Click 1: the speaker\'s name zooms in, and the notes move to <b>Step 1 / 2</b>.');
      await d.click('presenter', '#next', { required: true, after: 2600 });
      await d.say('Click 2: the talk title flies up. <b>Step 2 / 2</b>: the note for this exact moment.');
      await d.click('presenter', '#next', { after: 2300 });
      await d.point('presenter', '.pc-step-label', { glowMs: 1400, optional: true });
      await d.wait(700);
    },
  },
  {
    id: 'follow',
    tiles: ['editor', 'live'],
    title: '<i>Auto-follow</i>: what you pick goes straight to air',
    body: 'With Auto-follow on there is no TAKE: picking a slide, and every click step, puts it on Live at once.',
    min: 9.5,
    async run(d) {
      await scrollStudio(d, '.st-bar, .st-monitors');
      await d.click('editor', '[data-toggle="followMode"]', { required: true, after: 900 });
      await d.click('editor', thumb(3), { after: 1900 });
      await d.say('Stepping with ▶ plays the next click build on air: the bullets fly in on Live.');
      await d.click('editor', '[data-emit="studio:previewNext"]', { after: 2500 });
      await d.click('editor', '[data-toggle="followMode"]', { after: 300 });
    },
  },
  {
    id: 'layouts',
    tiles: ['presenter'],
    title: 'Presenter layouts',
    body: 'Only the presenter sees the notes and the next slide. <b>Notes focus</b> for scripted talks, <b>Live focus</b> to watch the room.',
    min: 8,
    async run(d) {
      await d.select('presenter', '#layout', 'notes');
      await d.say('<b>Notes focus</b>: big notes for a scripted talk. Each device remembers its choice.');
      await d.wait(2500);
      await d.select('presenter', '#layout', 'live');
      await d.say('<b>Live focus</b>: a big ON AIR monitor, the same picture as the projector.');
      await d.wait(2500);
      await d.select('presenter', '#layout', 'balanced');
      await d.wait(200);
    },
  },
  {
    id: 'timer',
    tiles: ['presenter', 'editor'],
    title: 'Countdown timer for the speaker',
    body: 'Set a talk length and start it; the crew sees the same timer. Near the end it turns red and pulses (fast-forwarded here).',
    min: 11,
    async run(d) {
      await d.click('editor', studioTab('presenter'), { after: 400 });
      await d.select('presenter', '#tTarget', 'custom', { prompt: '1' });
      await d.wait(500);
      if (!d.state()?.timer?.target) await d.emit('timer', { action: 'target', target: 60000 }); // prompt didn't land
      await d.click('presenter', '#tStart', { after: 1000 });
      if (!d.state()?.timer?.running) await d.emit('timer', { action: 'start' });
      // Jump to 5 s before the end: the same "target" event the countdown menu sends.
      await d.emit('timer', { action: 'target', target: Math.round(d.timerElapsed() + 4000) });
      await d.point('presenter', '#timer', { glowMs: 1500 });
      await d.wait(4400);
      await d.say('Past zero it counts overtime: <b>+0:01, +0:02…</b> so the speaker knows to wrap up.');
      await d.wait(2300);
    },
  },
  {
    id: 'crew-msg',
    tiles: ['editor', 'presenter'],
    title: 'Crew → presenter: one tap',
    body: 'The crew taps a quick message. It pops up on the presenter\'s screen as a pulsing banner, with a beep.',
    min: 7,
    async run(d) {
      await d.emit('timer', { action: 'reset' });
      await d.emit('timer', { action: 'target', target: 0 });
      await d.click('editor', studioTab('presenter'), { after: 400 });
      await d.click('editor', (f) => f.locator('[data-out="canned"] button.qm-chip', { hasText: '5 min left' }), { required: true, after: 3000 });
    },
  },
  {
    id: 'messages',
    tiles: ['presenter', 'editor'],
    title: '<i>Messages</i>: the presenter writes back',
    body: '✉ Messages opens the history. The speaker picks who gets it (Everyone, the whole crew or one person) and sends.',
    min: 12,
    async run(d) {
      await d.click('presenter', '#dismiss', { timeout: 1500, optional: true, after: 300 });
      await d.click('presenter', '#msgBtn', { required: true, after: 700 });
      await d.select('presenter', '#msgTo', 'crew');
      await d.wait(400);
      await d.type('presenter', '#msgText', 'Mic 2 is crackling, can you swap it?', { delay: 32 });
      await d.click('presenter', '#msgSend', { required: true, after: 500 });
      await d.say('The studio flashes and beeps, and the <b>Messages</b> tab keeps the whole conversation.');
      await scrollStudio(d, '[data-out="crewMsg"]', 'center');
      await d.point('editor', '[data-out="crewMsg"]', { glowMs: 1800 });
      await d.wait(1800);
      await d.click('presenter', '#msgClose', { optional: true, after: 100 });
      // "Open" on the banner jumps to the Messages tab; Dismiss clears the banner (and the flashing tab).
      await d.click('editor', '[data-out="crewMsg"] [data-tab="messages"]', { timeout: 2000, after: 600 });
      await d.point('editor', '[data-out="msgLog"]', { glowMs: 2000 });
      await d.wait(1800);
      await d.click('editor', '[data-out="crewMsg"] [data-crew-dismiss]', { timeout: 2000, after: 300 });
      // Workaround (app bug, studio.js drawAlerts): q('[data-tab=messages]') finds the hidden banner's
      // "Open" button before the real tab once a banner was shown, so the tab's flashing never clears.
      // Emptying the dismissed (hidden) banner lets the next tab switch clear it, as intended.
      const ef = await d.frame('editor');
      await ef?.evaluate(() => { const b = document.querySelector('[data-out="crewMsg"]'); if (b?.classList.contains('hidden')) b.innerHTML = ''; }).catch(() => {});
    },
  },
  {
    id: 'overlays',
    tiles: ['editor', 'live', 'presenter'],
    title: 'Overlays: stage in <i>Preview</i>, then <i>Live</i>',
    body: 'The crew builds a lower third on the Preview monitor first: nothing reaches the audience yet.',
    min: 14,
    async run(d) {
      await d.click('editor', studioTab('overlays'), { required: true, after: 400 });
      const f = await d.frame('editor');
      const stuck = await f?.evaluate(() => document.querySelector('[data-tab=messages]')?.classList.contains('alert')).catch(() => false);
      if (stuck) d.warn('Messages tab still flashing after the banner was dismissed');
      await d.click('editor', '[data-ovpv="lowerThird"]', { required: true, after: 300 });
      await d.type('editor', '[data-ov="lt-title"]', 'Dr. Ada Example', { delay: 35 });
      await d.type('editor', '[data-ov="lt-sub"]', 'Keynote · Building for the room', { delay: 25 });
      await d.say('Move it with the 3×3 position picker: the Preview monitor follows, Live does not.');
      await d.click('editor', '[data-pos-for="lowerThird"] [data-pos="bottom-right"]', { after: 400 });
      await scrollStudio(d, '.st-monitors', 'start');
      await d.point('editor', '.st-pv .st-screen', { glowMs: 2000 });
      await d.wait(1800);
      await d.say('<b>Live</b> puts it on air: it appears on Live and on the presenter\'s ON AIR monitor.');
      await d.click('editor', '[data-ovlive="lowerThird"]', { required: true, after: 600 });
      await scrollStudio(d, '.st-monitors', 'start');
      await d.point('editor', '.st-pg .st-screen', { glowMs: 1800 });
      await d.wait(1600);
    },
  },
  {
    id: 'ticker',
    tiles: ['editor', 'live'],
    title: 'A <i>ticker</i> with your own label',
    body: 'A scrolling ticker with a custom label ("NEWS"), at the top, bottom or middle. A clock can join it.',
    min: 10,
    async run(d) {
      await d.type('editor', '[data-ov="tk-text"]', 'Lunch at 12:30 in Hall B · Wi-Fi: FSC-Guest · Panel Q&A after the keynote', { delay: 10 });
      await d.type('editor', '[data-ov="tk-label"]', 'NEWS', { delay: 50 });
      await d.click('editor', '[data-tkpos="top"]', { after: 300 });
      await d.click('editor', '[data-ovlive="ticker"]', { required: true, after: 2200 });
      await d.click('editor', '[data-ovlive="clock"]', { after: 2400 });
    },
  },
  {
    id: 'temp',
    tiles: ALL,
    title: 'Temp slides: <i>interrupt without losing your place</i>',
    body: '"Take now" puts a Break slide with a countdown on air. The running order is untouched.',
    min: 7,
    async run(d) {
      for (const name of ['lowerThird', 'ticker', 'clock', 'countdown']) {
        await d.emit('overlay:set', { name, data: { visible: false } });
        await d.emit('overlay:set', { name, data: { visible: false }, target: 'preview' });
      }
      await d.click('editor', studioTab('temp'), { required: true, after: 700 });
      const card = (f) => f.locator('.st-temp-card', { hasText: /break/i });
      if (!(await d.exists('editor', card))) d.skip('no Break temp slide in this deck');
      await d.point('editor', card, { glowMs: 1000 });
      await d.click('editor', (f) => f.locator('.st-temp-card', { hasText: /break/i }).locator('[data-temp-take]'), { required: true, after: 3300 });
    },
  },
  {
    id: 'temp-return',
    tiles: ['presenter', 'live'],
    title: '<i>NEXT</i> returns to the show',
    body: 'When the break is over, NEXT continues with the slide after the one that was on air before the break.',
    min: 6.5,
    async run(d) {
      await d.point('presenter', '#badges', { glowMs: 1300 });
      await d.wait(800);
      await d.click('presenter', '#next', { required: true, after: 2800 });
    },
  },
  {
    id: 'insert',
    tiles: ['editor', 'presenter', 'live'],
    title: '<i>Insert into running order</i>',
    body: '↳ Insert copies a temp slide into the show itself, right after the slide on air, so the next NEXT reaches it.',
    min: 11,
    async run(d) {
      const card = (f) => f.locator('.st-temp-card', { hasText: /break/i });
      await d.click('editor', (f) => card(f).locator('[data-temp-insert]'), { required: true, after: 1800 });
      await d.point('editor', '.st-strip .st-thumb >> nth=-1', { glowMs: 1600 });
      await d.wait(1200);
      await d.say('The presenter presses NEXT: the Break is now part of the show, and its countdown starts on air.');
      await d.click('presenter', '#next', { required: true, after: 2600 });
      await d.point('presenter', '#counter', { glowMs: 1500 });
      await d.wait(1400);
    },
  },
  {
    id: 'screen',
    tiles: ['presenter', 'live'],
    title: 'Blackout, Freeze and Hold',
    body: 'The presenter can black out the projector, freeze it while moving around privately, or show a hold screen.',
    min: 13,
    async run(d) {
      await d.say('<b>Blackout</b>: the projector goes black.');
      await d.click('presenter', '[data-toggle="blackout"]', { required: true, after: 1900 });
      await d.click('presenter', '[data-toggle="blackout"]', { after: 500 });
      await d.say('<b>Freeze</b>: Live keeps this picture while the presenter goes back a slide…');
      await d.click('presenter', '[data-toggle="freeze"]', { after: 700 });
      await d.click('presenter', '#prev', { after: 2000 });
      await d.say('<b>Unfreeze</b>: Live catches up with the presenter.');
      await d.click('presenter', '[data-toggle="freeze"]', { after: 1700 });
      await d.say('<b>Hold</b>: a themed hold / logo screen between sessions.');
      await d.click('presenter', '[data-toggle="hold"]', { after: 2100 });
      await d.click('presenter', '[data-toggle="hold"]', { after: 300 });
    },
  },
  {
    id: 'touch',
    tiles: ['presenter', 'live'],
    title: '<i>Touch gestures</i> on phones and tablets',
    body: 'Swipe left = next, swipe right = back. Swipe down freezes, two-finger tap blacks out, long press holds. Set them under 👆.',
    min: 9.5,
    async run(d) {
      await d.swipe('presenter', '.pc-cur', 'left');
      await d.wait(2300);
      await d.swipe('presenter', '.pc-cur', 'right');
      await d.wait(2000);
      await d.point('presenter', '#touchCfg', { glowMs: 1600 });
      await d.wait(1200);
    },
  },
  {
    id: 'scripture',
    tiles: ['editor', 'live'],
    title: '📖 <i>Scripture</i> in seconds',
    body: 'Type a reference, pick a style, and "Add & take now": the verse becomes temp slides and goes on air.',
    min: 11,
    async run(d) {
      await d.click('editor', studioTab('temp'), { after: 400 });
      await scrollStudio(d, '.st-panel', 'start');
      await d.click('editor', '[data-act="scripture"]', { required: true, after: 900 });
      if (!(await d.exists('editor', '.bb-modal [data-f="ref"]', 8000))) d.skip('scripture picker did not open');
      await d.type('editor', '.bb-modal [data-f="ref"]', 'John 3:16', { delay: 75 });
      await d.press('editor', 'Enter');
      const ready = await d.exists('editor', '.bb-modal [data-act="take"]:not([disabled])', 10000);
      if (!ready) {
        await d.say('(No network for the online Bible lookup here, so this part is skipped. Offline versions work without one.)');
        await d.wait(2500);
        await d.click('editor', '.bb-modal [data-close]', { optional: true });
        d.skip('scripture lookup failed (offline?)');
      }
      await d.point('editor', '.bb-modal [data-out="preview"]', { glowMs: 1500 });
      await d.wait(1400);
      await d.click('editor', '.bb-modal [data-act="take"]', { required: true, after: 3200 });
    },
  },
  {
    id: 'viewer-menu',
    tiles: ['view'],
    title: 'The audience\'s <i>⋯</i> menu',
    body: 'Anyone on a public link gets a ⋯ menu: download the slides, copy the link, or <b>Review</b> the deck at their own pace.',
    min: 9,
    async run(d) {
      await d.click('view', '.vw-btn', { required: true, after: 1000 });
      await d.point('view', '.vw-pop', { glowMs: 1200 });
      await d.wait(200);
      await d.click('view', '.vw-item[data-vw="review"]', { required: true, after: 400 });
      await d.select('view', '[data-rv="secs"]', '2');
      await d.say('Review mode: every slide, fully built, advancing on its own. The live show is not affected.');
      await d.wait(4200);
      await d.click('view', '[data-rv="close"]', { after: 300 });
    },
  },
  {
    id: 'block',
    tiles: ['editor'],
    title: 'Crew safety: <i>kick or block</i>',
    body: 'Someone unknown joined with the presenter PIN. The Crew tab lists every connected screen…',
    min: 12,
    async run(d) {
      const x = await d.stranger({ role: 'presenter', name: 'Unknown laptop' });
      if (!x) d.skip('stranger socket could not join');
      await d.click('editor', studioTab('crew'), { required: true, after: 1200 });
      const row = (f) => f.locator('[data-out="presence"] tr', { hasText: 'Unknown laptop' });
      await d.point('editor', row, { glowMs: 1800, required: true });
      await d.wait(1500);
      await d.say('…so the crew blocks it for an hour: it is disconnected and its network can\'t rejoin.');
      await d.click('editor', `[data-block="${x.id}"]`, { required: true, confirm: true, after: 1400 });
      await d.point('editor', '[data-out="blocks"]', { glowMs: 2000 });
      const again = await x.rejoin();
      await d.say(again?.blocked
        ? `It tries to rejoin: <b>"${again.error}"</b>. Lost the PIN? <b>↻ New presenter PIN</b> makes a new one.`
        : 'Lost the PIN? <b>↻ New presenter PIN</b> makes a new one and disconnects the old.');
      if (!again?.blocked) d.warn(`rejoin was not refused: ${JSON.stringify(again)}`);
      await d.point('editor', '[data-act="rotatePin"]', { glowMs: 2000 });
      await d.wait(2400);
    },
  },
  {
    id: 'share',
    tiles: ['editor'],
    title: 'Share links and QR codes',
    body: 'Scan to open Live on a TV, View on a phone, or the presenter console. The editor link stays private.',
    min: 7,
    async run(d) {
      await d.click('editor', '#share-btn, [data-act="share"]', { required: true, after: 3900 });
      const f = await d.frame('editor');
      await f.page().keyboard.press('Escape');
      await d.wait(300);
      await d.click('editor', '.modal-backdrop .modal-head button, .modal-backdrop [data-close]', { timeout: 800, optional: true, after: 300 });
    },
  },
  {
    id: 'landing',
    tiles: [],
    title: 'Home page: <i>Continue presentation</i>',
    body: 'The last deck you opened waits at the top: jump straight back into the Editor, Studio, Presenter or Live.',
    min: 13,
    async run(d) {
      await d.full(`${d.origin}/`, { readySel: '#continue:not(.hidden)', label: 'HOME PAGE' });
      await d.wait(600);
      await d.point('full', '#continue', { glowMs: 2600 });
      await d.wait(2600);
      await d.say('Dozens of ready-made decks and themes: filter by <b>category</b>, search, and page through 10 to 100 at a time.');
      const f = await d.frame('full');
      await f?.evaluate(() => document.querySelector('#gallery')?.scrollIntoView({ block: 'start', behavior: 'smooth' })).catch(() => {});
      await d.wait(700);
      await d.click('full', (fl) => fl.locator('#tpl-chips .chip', { hasText: 'Worship' }), { after: 1800 });
      await d.click('full', (fl) => fl.locator('#tpl-chips .chip', { hasText: 'All' }), { after: 500 });
      await d.select('full', '#tpl-pager .pager-size', '10');
      await d.wait(700);
      await d.click('full', (fl) => fl.locator('#tpl-pager .pager-btn', { hasText: /^2$/ }), { after: 300 });
      await f?.evaluate(() => document.querySelector('#gallery')?.scrollIntoView({ block: 'start', behavior: 'smooth' })).catch(() => {});
      await d.wait(1300);
    },
  },
  {
    id: 'help',
    tiles: [],
    title: 'Built-in help',
    body: 'Every screen has a <b>?</b> button that opens the help page: a full tutorial for the crew, the presenter and the audience.',
    min: 6,
    async run(d) {
      await d.full(`${d.origin}/help`, { readySel: 'h1, h2', label: 'HELP' });
      await d.wait(1800);
      const f = await d.frame('full');
      await f?.evaluate(() => window.scrollTo({ top: 900, behavior: 'smooth' })).catch(() => {});
      await d.wait(2200);
    },
  },
];
