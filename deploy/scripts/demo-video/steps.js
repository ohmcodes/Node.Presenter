// The demo script: one entry per step, played in order by record.js.
//
// Each step:
//   id     short name (used in logs, steps.json and GIF_FROM_STEP)
//   tiles  which screens to highlight: 'editor' | 'presenter' | 'live' | 'view' (others are dimmed)
//   title  caption headline (HTML allowed; <i>…</i> = yellow highlight)
//   body   caption text (HTML allowed); d.say('…') replaces it mid-step
//   min    minimum length of the step in seconds (the step waits if its actions finish sooner)
//   run    async (d) => { … } using the director helpers:
//            d.click(tile, selectorOrFn, { dbl, required, optional })  point + glow + click; false when missing
//            d.point(tile, selectorOrFn)                       point + glow, no click
//            d.select(tile, selector, value, { prompt })       <select>; prompt answers a prompt() it opens
//            d.type(tile, selector, text)                      click, clear, type like a person
//            d.typeKeys(text) / d.press(tile, key)             keyboard into whatever has focus
//            d.say(html)  d.wait(ms)  d.load(tile, url)  d.exists(tile, sel)  d.warn(msg)  d.skip(msg)
//            d.emit(event, payload)                            socket.io as crew (for things with no button)
//            d.state()  d.serverNow()  d.timerElapsed()        live state seen by that socket
//          A selector can be a CSS string or a function (frameLocator) => Locator, e.g.
//            (f) => f.locator('button.qm-chip', { hasText: 'Mic issue' })
//          A missing element warns and the step goes on; d.skip() or { required: true } skips the rest of the step.
//
// Keep the pace readable: about 4–12 s per step. Change captions freely; record.js builds the .srt from them.

const ALL = ['editor', 'presenter', 'live', 'view'];
const studioTab = (name) => `.st-tab[data-tab="${name}"]`;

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
    <div class="foot" style="margin-top:70px;font-size:34px"><b>stagesync.ohmcodes.com</b></div>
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
    min: 12,
    async run(d) {
      const say = [
        ['editor', '<b>① Editor + Studio</b>: the back crew edits slides and runs the show.'],
        ['presenter', '<b>② Presenter</b>: the speaker\'s console, opened with a 6-digit PIN.'],
        ['live', '<b>③ Live</b>: the projector or TV. This is what the audience sees.'],
        ['view', '<b>④ View</b>: a monitor that follows the crew\'s Preview. Public, read-only.'],
      ];
      for (const [tile, text] of say) { await d.focus([tile]); await d.say(text); await d.wait(2700); }
      await d.focus(ALL);
    },
  },
  {
    id: 'edit',
    tiles: ['editor', 'live', 'presenter'],
    title: 'Edit a slide: <i>every screen updates</i>',
    body: 'Double-click the headline and type. It saves at once, and the slide that is on air redraws on Live and on the presenter\'s ON AIR monitor.',
    min: 11,
    async run(d) {
      await d.click('editor', '#tab-slides .slide-item', { after: 600 });
      const headline = (f) => f.locator('#canvas-host .ss-el', { hasText: 'Welcome' });
      const target = (await d.exists('editor', headline)) ? headline : (f) => f.locator('#canvas-host .ss-el').filter({ has: f.locator('.ss-text-body') });
      if (!(await d.click('editor', target, { dbl: true, required: true, after: 500 }))) return;
      const f = await d.frame('editor');
      await f.page().keyboard.press('Control+A');
      await d.typeKeys('Hello, Main Hall!', 110);
      await d.wait(900);
      await f.page().keyboard.press('Escape');
      await d.wait(2500);
    },
  },
  {
    id: 'studio',
    tiles: ['editor', 'view'],
    title: 'Studio: put the next slide in <i>Preview</i>',
    body: 'The crew opens the Studio tab and clicks a slide. It goes to Preview only: the View monitor shows it, the audience does not.',
    min: 9,
    async run(d) {
      await d.click('editor', '.mode-tabs button[data-mode="studio"]', { required: true, after: 1800 });
      await d.click('editor', '.st-strip .st-thumb >> nth=1', { after: 2500 });
    },
  },
  {
    id: 'take',
    tiles: ALL,
    title: '<i>TAKE</i>: Preview goes on air',
    body: 'One click on TAKE sends Preview to Program with a transition. Live, the presenter\'s ON AIR monitor and the studio switch together.',
    min: 8,
    async run(d) {
      await d.click('editor', '[data-act="take"]', { required: true, after: 3500 });
    },
  },
  {
    id: 'next',
    tiles: ['presenter', 'live', 'editor'],
    title: 'Presenter: <i>NEXT</i>, click by click',
    body: 'The speaker presses NEXT on a laptop, tablet or phone. Builds play one click at a time on every screen.',
    min: 10,
    async run(d) {
      await d.click('presenter', '#next', { required: true, after: 2600 });
      await d.say('Click 1: the speaker\'s name zooms in…');
      await d.click('presenter', '#next', { after: 2400 });
      await d.say('Click 2: the talk title flies up. The counter shows the slide and step.');
      await d.click('presenter', '#next', { after: 1800 });
      await d.point('presenter', '#counter');
      await d.wait(1200);
    },
  },
  {
    id: 'notes',
    tiles: ['presenter'],
    title: 'Speaker notes and the next slide',
    body: 'Only the presenter sees the notes and a preview of the slide that comes next. The audience never does.',
    min: 7,
    async run(d) {
      await d.point('presenter', '.pc-notes', { glowMs: 2500 });
      await d.wait(2200);
      await d.point('presenter', '.pc-next .mon', { glowMs: 2500 });
      await d.wait(2200);
    },
  },
  {
    id: 'layouts',
    tiles: ['presenter'],
    title: 'Presenter layouts',
    body: '<b>Notes focus</b> for scripted talks, <b>Live focus</b> to watch what the room sees. Each device remembers its choice.',
    min: 9,
    async run(d) {
      await d.select('presenter', '#layout', 'notes');
      await d.say('<b>Notes focus</b>: big notes for a scripted talk.');
      await d.wait(2800);
      await d.select('presenter', '#layout', 'live');
      await d.say('<b>Live focus</b>: a big ON AIR monitor, the same picture as the projector.');
      await d.wait(2800);
      await d.select('presenter', '#layout', 'balanced');
      await d.wait(1000);
    },
  },
  {
    id: 'timer',
    tiles: ['presenter', 'editor'],
    title: 'Countdown timer for the speaker',
    body: 'Set a talk length (1 minute here) and start it. The crew sees the same timer in the Studio\'s Presenter tab.',
    min: 8,
    async run(d) {
      await d.click('editor', studioTab('presenter'), { after: 500 });
      await d.select('presenter', '#tTarget', 'custom', { prompt: '1' });
      await d.wait(700);
      if (!d.state()?.timer?.target) await d.emit('timer', { action: 'target', target: 60000 }); // prompt didn't land
      await d.click('presenter', '#tStart', { after: 3000 });
      if (!d.state()?.timer?.running) await d.emit('timer', { action: 'start' });
      await d.point('editor', '[data-out="timer"]', { glowMs: 2000 });
      await d.wait(1500);
    },
  },
  {
    id: 'timer-end',
    tiles: ['presenter'],
    title: 'Running out of time',
    body: 'In the last stretch the timer turns red and pulses; past zero it counts overtime. (Fast-forwarded for the demo.)',
    min: 9,
    async run(d) {
      // Jump to 6 s before the end: the same "target" event the countdown menu sends.
      await d.emit('timer', { action: 'target', target: Math.round(d.timerElapsed() + 6000) });
      await d.point('presenter', '#timer', { glowMs: 1500 });
      await d.wait(7800);
      await d.say('Overtime shows as <b>+0:01, +0:02…</b> so the speaker knows to wrap up.');
      await d.wait(1500);
    },
  },
  {
    id: 'crew-msg',
    tiles: ['editor', 'presenter'],
    title: 'Crew → presenter message',
    body: 'From the Studio\'s Presenter tab the crew taps a quick message. It pops up on the presenter\'s screen as a pulsing banner, with a beep.',
    min: 8,
    async run(d) {
      // Calm the timer down first so the banner gets the attention.
      await d.emit('timer', { action: 'reset' });
      await d.emit('timer', { action: 'target', target: 0 });
      await d.click('editor', studioTab('presenter'), { after: 500 });
      await d.click('editor', (f) => f.locator('[data-out="canned"] button.qm-chip', { hasText: '5 min left' }), { required: true, after: 3800 });
    },
  },
  {
    id: 'presenter-msg',
    tiles: ['presenter', 'editor'],
    title: 'Presenter → crew message',
    body: 'The speaker taps ✉ Crew and picks a quick message. The studio gets a pulsing banner, so nobody misses it.',
    min: 9,
    async run(d) {
      await d.click('presenter', '#dismiss', { timeout: 1500, optional: true, after: 500 });
      await d.click('presenter', '#crewBtn', { required: true, after: 1100 });
      await d.click('presenter', (f) => f.locator('.pc-crew-modal button.qm-chip', { hasText: 'Mic issue' }), { required: true, after: 1200 });
      // The studio panel is taller than the tile: scroll back up so the banner at the top shows.
      const f = await d.frame('editor');
      await f?.evaluate(() => {
        const el = document.querySelector('[data-out="crewMsg"]');
        for (let p = el?.parentElement; p; p = p.parentElement) p.scrollTo?.({ top: 0, behavior: 'smooth' });
      }).catch(() => {});
      await d.wait(500);
      await d.point('editor', '[data-out="crewMsg"]', { glowMs: 2500 });
      await d.wait(2600);
    },
  },
  {
    id: 'overlays',
    tiles: ['editor', 'live', 'presenter'],
    title: 'Broadcast overlays',
    body: 'A lower third, a scrolling ticker, a countdown and a clock go over whatever is on air: on Live and on the presenter\'s ON AIR monitor.',
    min: 16,
    async run(d) {
      await d.click('editor', '[data-crew-dismiss]', { timeout: 1500, optional: true, after: 300 });
      await d.click('editor', studioTab('overlays'), { required: true, after: 600 });
      await d.type('editor', '[data-ov="lt-title"]', 'Dr. Ada Example', { delay: 45 });
      await d.type('editor', '[data-ov="lt-sub"]', 'Keynote · Building for the room', { delay: 35 });
      await d.click('editor', '[data-ovact="lt-show"]', { after: 2500 });
      await d.type('editor', '[data-ov="tk-text"]', 'Welcome to Future Stage Conf 2026 · Lunch at 12:30 in Hall B · Wi-Fi: FSC-Guest', { delay: 18 });
      await d.click('editor', '[data-ovact="tk-show"]', { after: 2500 });
      await d.type('editor', '[data-ov="cd-min"]', '5', { delay: 40 });
      await d.type('editor', '[data-ov="cd-label"]', 'Panel starts in', { delay: 35 });
      await d.click('editor', '[data-ovact="cd-start"]', { after: 1800 });
      await d.click('editor', '[data-ovtoggle="clock"]', { after: 3200 });
    },
  },
  {
    id: 'temp',
    tiles: ALL,
    title: 'Temp slides: <i>interrupt without losing your place</i>',
    body: '"Take now" puts a Break slide with a countdown on air. The running order is untouched.',
    min: 9,
    async run(d) {
      for (const name of ['lowerThird', 'ticker', 'clock', 'countdown']) await d.emit('overlay:set', { name, data: { visible: false } });
      await d.click('editor', studioTab('temp'), { required: true, after: 900 });
      const card = (f) => f.locator('.st-temp-card', { hasText: /break/i });
      if (!(await d.exists('editor', card))) d.skip('no Break temp slide in this deck');
      await d.point('editor', card, { glowMs: 1200 });
      await d.click('editor', (f) => f.locator('.st-temp-card', { hasText: /break/i }).getByRole('button', { name: /^Take now$/ }), { required: true, after: 4500 });
    },
  },
  {
    id: 'temp-return',
    tiles: ['presenter', 'live', 'editor'],
    title: '<i>NEXT</i> returns to the show',
    body: 'When the break is over, NEXT continues with the slide after the one that was on air before the break.',
    min: 7,
    async run(d) {
      await d.point('presenter', '#badges', { glowMs: 1500 });
      await d.wait(1200);
      await d.click('presenter', '#next', { required: true, after: 3500 });
    },
  },
  {
    id: 'screen',
    tiles: ['presenter', 'live'],
    title: 'Blackout, Freeze and Hold',
    body: 'The presenter can black out the projector, freeze it while moving on privately, or show a hold screen.',
    min: 18,
    async run(d) {
      await d.say('<b>Blackout</b>: the projector goes black.');
      await d.click('presenter', '[data-toggle="blackout"]', { required: true, after: 2600 });
      await d.click('presenter', '[data-toggle="blackout"]', { after: 1200 });
      await d.say('<b>Freeze</b>: Live stays on this picture while the presenter moves on…');
      await d.click('presenter', '[data-toggle="freeze"]', { after: 1300 });
      await d.click('presenter', '#next', { after: 2600 });
      await d.say('<b>Unfreeze</b>: Live catches up with the presenter.');
      await d.click('presenter', '[data-toggle="freeze"]', { after: 2400 });
      await d.say('<b>Hold</b>: a themed hold / logo screen between sessions.');
      await d.click('presenter', '[data-toggle="hold"]', { after: 2800 });
      await d.click('presenter', '[data-toggle="hold"]', { after: 1000 });
    },
  },
  {
    id: 'viewer-menu',
    tiles: ['view'],
    title: 'The audience\'s <i>⋯</i> menu',
    body: 'Anyone on a public link gets a ⋯ menu: download the slides, copy the link, or <b>Review</b> the deck at their own pace with autoplay.',
    min: 12,
    async run(d) {
      await d.click('view', '.vw-btn', { required: true, after: 1500 });
      await d.point('view', '.vw-pop', { glowMs: 1500 });
      await d.wait(600);
      await d.click('view', '.vw-item[data-vw="review"]', { required: true, after: 800 });
      await d.select('view', '[data-rv="secs"]', '3');
      await d.say('Review mode: every slide, fully built, advancing every 3 seconds. The live show is not affected.');
      await d.wait(7000);
      await d.click('view', '[data-rv="close"]', { after: 600 });
    },
  },
  {
    id: 'share',
    tiles: ['editor'],
    title: 'Share links and QR codes',
    body: 'Share shows the public links with QR codes: scan to open Live on a TV, View on a phone, or the presenter console. The editor link stays private.',
    min: 8,
    async run(d) {
      await d.click('editor', '#share-btn', { required: true, after: 5500 });
      const f = await d.frame('editor');
      await f.page().keyboard.press('Escape');
      await d.wait(300);
      // If Escape didn't close it, use its close button.
      await d.click('editor', '.modal-backdrop .modal-head button, .modal-backdrop [data-close]', { timeout: 800, optional: true, after: 300 });
    },
  },
  {
    id: 'help',
    tiles: ['editor'],
    title: 'Built-in help',
    body: 'Every screen has a <b>?</b> button that opens the help page: a full tutorial for the crew, the presenter and the audience.',
    min: 8,
    async run(d) {
      await d.point('editor', '#btn-help, .st-bar a[href="/help"]', { glowMs: 1200 });
      await d.wait(900);
      await d.load('editor', `${d.origin}/help`, 'body');
      await d.wait(2200);
      const f = await d.frame('editor');
      await f?.evaluate(() => window.scrollTo({ top: 700, behavior: 'smooth' })).catch(() => {});
      await d.wait(3000);
    },
  },
];
