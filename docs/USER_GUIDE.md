# StageSync user guide

StageSync runs a live presentation with several people at once. One person builds the slides in the **editor**. A back-crew operator stages and fires slides in the **studio**. A presenter uses the **presenter console** to see notes and move on. The audience sees the **live output** on a projector or TV. An optional **monitor** shows the next slide to the crew. All of these stay in sync over the network.

This guide walks through each part in the order you normally use it.

---

## 1. Creating a deck

1. Open the StageSync home page.
2. Choose one of:
   - **Create presentation**. You get a deck with one title slide.
   - **Start from a demo or theme**. Demos are complete example decks (a canvas-mode demo, a StageSync tour and a live-event demo). Themes start a blank deck with that look. A theme also adds four temp slides (Announcement, Sponsor, Break, Be seated).
   - **Import a file**. Drop a PowerPoint, PDF, OpenDocument, Keynote or StageSync file on the drop area.
3. The editor opens. Keep its link: it contains your **edit key**, so anyone with it has full control of the deck.

Creating decks is limited to 30 an hour from one address by default. Wait and try again if you see *Too many new decks from this address*.

> **Keep the editor link private.** The editor link has the edit key. The presenter link has the PIN. The live link has neither, and it is safe to put on a public screen.

**Recent decks.** The home page lists decks you created on this device. To rejoin a deck as presenter, enter its code and PIN in the **Join as presenter** box.

---

## 2. The editor basics

The editor has two modes, switched by the **Edit | Studio** tabs in the top bar. **Edit** is for building slides. **Studio** is for running the show (section 6).

### Top bar
- **Deck title** (editable). Saves when you leave the field.
- **Undo** and **Redo** (Ctrl+Z, Ctrl+Y).
- **Insert**: text, heading, image upload, emoji and stickers.
- **Gallery**: backgrounds, layouts, themes, text styles and graphics (section 3).
- **Preview animations** (section 4).
- **File** menu:
  - Import into this deck. New slides are added after the last slide.
  - Export (section 10).
  - Template gallery.
  - Open the live output, the presenter console, or the preview monitor in a new window.
  - Your display name. It shows in the crew list.
  - New presentation.
- **Share**: the live, monitor and presenter links with QR codes, and the presenter PIN (section 7).
- **Presence**: how many people are connected to the deck.
- **Save status**: *Saving…*, *Saved* or *Not saved*. Edits are sent a fraction of a second after you stop typing. Leaving the page while a save is pending saves first.

### Slides panel (left)
- **Slides** lists the running order. Drag a thumbnail to reorder it. Each slide has an eye button, and a right-click menu with Show/Hide slide, Duplicate, Set section, Move up, Move down, Copy to temp bin, and Delete.
- **Temp bin** holds interruption slides (section 5).
- Hidden slides stay in the deck but are skipped when you present. Their numbers show as "–".

### Canvas (centre)
Select an element to see its handles. Drag to move it, drag a handle to resize it. Hold **Shift** to keep the aspect ratio, and hold **Alt** to switch off snapping. Double-click text to type. The context menu and the keyboard shortcuts are:

| Action | Shortcut |
|---|---|
| Cut, copy, paste | Ctrl+X, Ctrl+C, Ctrl+V |
| Duplicate | Ctrl+D |
| Group, ungroup | Ctrl+G, Ctrl+Shift+G |
| Delete | Del |
| Undo, redo | Ctrl+Z, Ctrl+Y |

Grouped elements move and rotate together. Group them to keep related pieces (a caption and its box) together.

### Inspector (side panel)
- **Design** tab. Edit the selected element: font, size, colour, alignment, effects, fill, stroke, shadow, and text case. Pick a text style preset from the list. The **Live** text options show a clock or a countdown (section 4).
- **Slide** and **Deck** panels appear when no element is selected:
  - **Slide**: title, section, background, transition in, auto-advance seconds, and the canvas frame (in canvas mode).
  - **Deck**: default background, default transition, theme, heading and body fonts, accent colour, mode (Slides or Canvas), and **After a temp slide, Next…** (section 5).
  - **Apply to all slides** copies a setting across the deck.
- **Animate** tab: animations (section 4).

### Notes
The bottom panel holds the **speaker notes** for the current slide. Only the presenter console and crew see them. The projector and the monitor never show notes.

### Phones
The editor needs a wide screen. On a phone it shows a notice, and you can continue anyway.

---

## 3. Templates, backgrounds, text styles and fonts

Open **Gallery** from the top bar. It has six tabs:

- **Backgrounds**. Twenty-nine built-in backgrounds, dark and light: neon grid, circuit, aurora, starfield, hex mesh, glass, waves, low poly, blueprint, and gradients. Each one is tagged with its category and tone. Pick one for the current slide, or for the whole deck from the **Deck** panel.
- **Layouts**. Ready slide layouts: title, title and content, two columns, comparison, image left and right, full image, quote, section, agenda, timeline, stats, team, video, Q&A and thank you.
- **Themes**. Seven complete looks. Each sets background, accent, heading and body fonts, and transition. The themes are *Neon Future*, *Corporate Clean*, *Minimal Light*, *Conference / Event*, *Pitch Deck*, *Worship / Lyrics* and *Classroom*.
- **Text styles**. Presets such as neon sign, retro arcade, elegant serif, hand-written, cinematic title, chrome, glitch, outline, extruded 3D, long shadow, gradient sunset and ocean, typewriter, highlighter, stencil, marquee lights, comic pop, curved badge, KPI number and script signature. Apply one to a text box. Its look can still be adjusted with the Inspector.
- **Graphics**. Callouts, arrows, chevrons, stars, badges, frames, dividers, HUD elements and icons.
- **Media**. The images, videos, audio files and PDFs uploaded to this deck.

**Fonts.** The deck has a heading font and a body font, chosen in the **Deck** panel. The built-in list has about 26 open-licence families, including Orbitron, Inter, Poppins, Bebas Neue, Playfair Display, Caveat and JetBrains Mono. StageSync serves the fonts itself, so every screen uses the same typefaces.

---

## 4. Animations and transitions

### Animations on elements
Select an element, then open the **Animate** tab in the Inspector. Add an animation and choose its kind:

- **Entrance**: how the element appears (fade, fly in, zoom, pop, spin, bounce, wipe, blur, typewriter).
- **Emphasis**: an effect while it is visible (shake, pulse, spin, bounce, zoom, fade, blur).
- **Exit**: how it leaves.
- **Motion**: move it along a path.

For each animation set:

- **Trigger**:
  - **On click** starts a new *step*. The presenter advances one step at a time.
  - **With previous** starts at the same time as the animation before it.
  - **After previous** starts when the animation before it ends.
- **Delay** and **Duration** in milliseconds.

Reorder animations in the list. The list is the play order. Steps are the number of *on click* animations on the slide. The presenter console shows the step count next to the slide number, for example `3 / 7 · 2/4`.

Fly effects are named by the direction of motion. *Fly up* comes up from the bottom of the stage. *Fly left* comes in from the right and leaves to the left.

Use **Preview animations** in the top bar to play the slide's animations in the editor.

### Transitions
A transition plays when the slide changes on air:

- **Deck default**: set in the Deck panel.
- **Per slide**: set in the Slide panel. It overrides the deck default.
- **Per take** (in the studio): the transition menu next to TAKE overrides both for the next Take only.

Available transitions for slides: cut, fade, slide left, slide up, zoom, flip, blur, wipe and morph. The studio's per-take picker offers the same list without morph.

### Canvas (Prezi) mode
Set **Mode** to **Canvas (zoom world)** in the Deck panel. Every slide becomes a frame on one large canvas. When a slide goes on air, the camera glides to its frame.

- Each slide has a **Canvas frame**: X, Y, scale and rotation. Set them in the Slide panel. Use **Reset to grid position** to put the frame back on the automatic grid.
- A slide with no frame position goes on an automatic grid, four across.
Back to slide mode: set Mode back to **Slides**.

---

## 5. The temp bin and temp slides

Temp slides are interruptions: a break screen, a sponsor, a Q&A prompt, a "technical difficulties" notice. They are not part of the talk. They sit in the **Temp bin**, outside the running order, so reordering the talk never moves them.

### Adding temp slides
- Open the **Temp bin** tab and choose **＋ Temp slide**. Pick a built-in template (announcements, sponsor, break, be seated, Q&A prompt, technical difficulties, lower third) or a blank temp slide.
- A theme you start a deck from also adds the first four built-in temp slides.
- To put a slide from the running order into the Temp bin, right-click it and choose **Copy to temp bin**. To move a temp slide into the running order, use **Copy into running order**.

### Putting a temp slide on air
- In the studio's **Temp bin** tab, press **Take now** on the slide. It goes on air at once.
- Or preview it first (**Preview**), then Take.

### What Next and Prev do from a temp slide

This is the exact rule, and it is the one the studio shows in its banner:

- **Next** goes to the slide **after the one that was on air** when the temp slide was taken. This is the default.
- If the deck is set to **resume**, Next goes back to **the same slide** that was on air. Change this in the Deck panel under **After a temp slide, Next…**.
- **Prev** always goes back to the slide that was on air when the temp slide was taken.
- If you take a second temp slide while one is already on air, the return point stays the same. Next and Prev still go back to the deck slide.
- Next and Prev work for any crew member and for the presenter. The first Next leaves the temp slide. Everyone sees the same result.
- A temp slide can have click steps. Next plays them before it leaves the temp slide.
- If the slide to return to has been hidden, Next goes to the next visible slide after it.
- If you delete the temp slide that is on air, the show returns to the slide it interrupted.
- In the preview, Next and Prev step through a temp slide's clicks, then leave it the same way.

The studio banner shows the target while a temp slide is on air: *Next returns to slide N* with *Back to* and *Continue* buttons.

---

## 6. The studio

The studio is the back-crew control room. Open it with the **Studio** tab in the editor. It is built like a broadcast switcher.

### Preview and Program
- **Preview** (left) shows what you have staged. It is for the crew only.
- **Program** (right) shows what the audience sees on the projector.
- **Take** (the big button, or **T**) moves preview on air with the chosen transition. **Cut** takes with no transition.
- Preview's arrows step through the running order without taking anything. Program's arrows move the live show, the same as the presenter's buttons.
- The **strip** under the monitors shows every slide. Click a thumbnail to stage it in preview. Double-click to stage and take in one step.
- Preview follows the show by default ("next position"). Once you pick a slide by hand it says *Manual pick*. The next Take brings it back to automatic.

### Toggles
| Toggle | What it does | Key |
|---|---|---|
| ON AIR | Marks the show as live. Time per slide is recorded only while ON AIR. | — |
| Auto-follow | Clicking a slide in preview puts it straight on air. | — |
| Hold edits | Edits to the on-air slide are held until you Take or press **Push edits**. The button shows *Push edits ●* when edits are waiting. | — |
| Blackout | Turns the projector to black. | **B** |
| Freeze | The projector keeps its current picture, and Next and Prev are ignored, until Freeze is turned off. Blackout and overlays still apply. | **Z** |
| Hold screen | Shows the StageSync hold screen with the deck title. | **H** |

### Overlays (Overlays tab)
Overlays sit above the slide on the projector:
- **Lower third**: a title and a subtitle. *Show* and *Hide*.
- **Ticker**: a scrolling line of text. *Show* and *Hide*.
- **Countdown**: a timer in minutes with a label. *Start* begins it. Everyone sees the same time, because the server counts it.
- **Clock and logo**: toggle the clock (the server's time) and the StageSync logo.

Each overlay shows *ON AIR* when it is showing.

### Messages to the presenter (Presenter tab)
Type a note and press **Send**, or use a canned message: *Wrap up*, *5 min left*, *Slow down*, *Speak up*, *Q&A next*. It appears as a banner on the presenter console until the presenter dismisses it. *Clear* removes it. Messages never reach the projector.

### Presenter timer (Presenter tab)
Start, pause and reset the presenter's timer. The presenter console shows the same timer.

### Crew (Crew tab)
Who is connected, their role, their access level and their latency. Latency shows green under 80 ms, amber up to 200 ms, and red above that.

### Stats (Stats tab)
Time on each slide, and how often each was shown. Temp slides are marked. **Refresh** reloads the figures, and **CSV** downloads them. Stats are recorded while the show is ON AIR.

### Hotkeys (Hotkeys tab)
Shows every action and its keys. Change them in section 9.

### Live window
The **⧉ Live window** button opens the projector output in a resizable window. Drag it to the projector, then press **F** to go fullscreen.

---

## 7. The presenter console and PIN

Open the presenter link from **Share** (or the editor's File menu). The console shows:

- The current slide with its counter (for example `4 / 12`) and the step (`· 2/3`).
- The **next** slide, so you can see what comes after.
- The **speaker notes** for the current slide. Use the **A−** and **A+** buttons to change the text size.
- Badges: *TEMP SLIDE ON AIR*, *BLACKOUT*, *FROZEN*, *HOLD*, *OFF AIR*.
- A clock and the presenter timer (**▶** start, **❚❚** pause, **↺** reset).
- **Prev** and **Next** buttons. Use the keyboard (section 9), a clicker, or swipe the slide area left (next) and right (prev).
- A **jump** button that opens a grid of every slide and temp slide. Click one to go there.
- Crew messages (section 6).

### The PIN
The presenter link asks for the **PIN** the first time. The PIN is six digits. Enter it once and the console remembers it for this browser (a cookie for 90 days). A presenter with the PIN can move the show, see notes and run the timer. A presenter cannot edit the deck, change the studio's toggles or overlays, or see the edit key.

If you enter a wrong PIN you see *Wrong PIN*. Check the PIN in **Share**. After ten wrong PINs or edit keys from one address, the deck refuses that address for 15 minutes, even with the right PIN. The console then shows *Too many wrong PIN / key attempts*. Wait a few minutes, then try again.

---

## 8. The projector setup

The projector or TV shows the **live output**. Its address is `/<code>/live`. It needs no PIN.

1. Open the **live** link on the machine connected to the projector. Use the Share dialog's **Open live window**, or open the link directly.
2. Drag the window to the projector and press **F** to fill the screen. You can also click the small *fullscreen* hint in the corner.
3. Keep the machine awake: StageSync asks the browser to keep the screen on. On Android the app does the same.
4. Leave it alone. The projector shows what the studio takes. If the connection drops, it keeps the last frame and reconnects by itself.

**The projector never shows notes or messages.** Only the program slide, its overlays, blackout and hold reach it.

### Desktop app (Windows)
The desktop app gives the most reliable projector setup:
- **Window > Open Live on display** lists every monitor. Choose the projector. StageSync opens a borderless window that covers it and keeps the screen awake. **Esc** leaves that mode, and **Ctrl+W** closes the window.
- **Window > New Presenter Window**, **New Editor Window** and so on open the other screens. Shortcuts are Ctrl+Shift+1 to 4.
- **F11** toggles fullscreen.

### Control from the projector window
A projector window normally only displays. Add `?control=1` to the live address to allow mouse clicks on it, which then move the show. A browser that holds the presenter PIN or the edit key cookie can also move the show with the keyboard.

---

## 9. Hotkeys and clickers

The default keys:

| Action | Keys |
|---|---|
| Next slide or step | → D Space Page Down Enter (mouse: left click, projector window with `?control=1`) |
| Previous slide or step | ← A Page Up (mouse: right click, projector window with `?control=1`) |
| First slide | Home |
| Last slide | End |
| Toggle blackout | B or . (period) |
| Toggle fullscreen | F |
| Take (studio) | T |
| Toggle hold screen | H |
| Toggle freeze | Z |

The mouse buttons only work on a projector window opened with `?control=1`.

**Presentation clickers** usually send Page Up and Page Down, so they work out of the box.

**Change the keys:** open the studio's **Hotkeys** tab. Click **+** on an action, then press a key or click a mouse button. Click **×** on a chip to remove one, or **Reset to defaults** to restore the defaults. Bindings are saved in your browser, and every StageSync screen on that browser uses them. Keys are ignored while you are typing in a text box.

---

## 10. Import and export

### Import
Use **File > Import into this deck** in the editor, or drop a file on the home page.

Accepted files:
- **PowerPoint**: `.pptx`, `.ppsx`, `.potx`, `.pptm`. Text, shapes, images, video, notes and transitions come across.
- **PowerPoint 97–2003 and Keynote**: `.ppt`, `.pps`, `.key`. These need LibreOffice on the server. Without it, save the file as `.pptx` and try again.
- **OpenDocument**: `.odp`. Also needs LibreOffice in the rare cases the native reader cannot read the file.
- **PDF**. Each page becomes a full-page slide, rendered in your browser so it looks like the PDF. The page's text is added to that slide's speaker notes. A PDF can have up to 500 pages.
- **Markdown and text**: `.md`, `.markdown`, `.txt`. A line `---` starts a new slide. A heading sets the title, and a line beginning `Note:` starts the speaker notes.
- **Images**: `.png`, `.jpg`, `.gif`, `.webp`, `.svg`. One full-page slide each.
- **StageSync**: `.stagesync` (a full backup, with media) and `.json` (deck data).

### Export
Open **File > Export** in the editor.

| Format | File | Notes |
|---|---|---|
| PowerPoint | `.pptx` | Opens in PowerPoint. Transitions and hidden slides are kept. Effects without a PowerPoint equivalent become plain styling |
| OpenDocument | `.odp` | Needs LibreOffice on the server |
| PDF | print dialog | Opens a print view: choose **Save as PDF**. Allow pop-ups for StageSync |
| Offline player | `.zip` | A standalone HTML player with media and fonts. Works from a USB stick, no internet needed |
| StageSync | `.stagesync` | Full backup with media. Import it into any StageSync |
| JSON | `.json` | Raw deck data. Media stays as links to the server |
| PNG of slide | `.png` | The slide you are on. Best effort: a slide with protected media may refuse, so use PDF then |

---

## 11. Stats, sharing and the monitor

### Sharing
**Share** opens a window with four things:
- **Live output**. The projector link. Public: anyone with it can watch, but cannot control the show.
- **Crew monitor**. Shows the preview. Add `?follow=program` to the link to follow the on-air slide instead. Use it on a laptop next to the studio.
- **Presenter console**. Includes the PIN. Share it only with the presenter. Anyone with it can move the show.
- **The PIN**, with a copy button.

Each link has a QR code for phones. The editor link is never shown in the Share window. Keep it to yourself.

### The monitor
The **crew monitor** (`/<code>/view`) is a second screen for the crew. It shows the current preview with a *PREVIEW* badge. It shows the on-air slide when you add `?follow=program`. It also shows the next slide and the same flags as the presenter (blackout, freeze, hold, temp on air, off air).

### Stats
Studio → **Stats**. See section 6.

---

## 12. Appearance: dark or light, and accent colour

The theme switcher sets how the editor, studio and screens look for you:
- **☀ / ☾** switches between dark and light.
- The colour dots, or the colour picker, choose the accent colour.

These choices are per browser and do not change the deck. The deck's own look is set in the Deck panel (theme and accent). It changes how slides look on the projector.

---

## 13. Troubleshooting

**"Edit key required" when I open the editor.** The link you opened lacks the key, or it is an old link. Paste the key from the creator's editor link, or open the full editor link you were given. A copy of the link without `?k=` will not work.

**"Can't open this deck" in the editor.** The deck code is wrong, or the deck was deleted. Check the link.

**"Wrong PIN" on the presenter console.** Check the PIN in **Share**. Enter all six digits, including any leading zeros.

**The projector shows the old slide.** It is showing the last frame it received, which means the connection dropped. It reconnects by itself within a few seconds. Reload the live page if it does not. Check the network, and make sure the machine is not asleep.

**Edits are not reaching the projector.** **Hold edits** may be on. Press **Push edits** in the studio, or turn Hold edits off.

**"Save failed" appears.** Your connection to the server dropped, or the server refused the change, so that edit is not stored. Check the connection (the dot in the top bar turns red while it is down), then make the change again. If it keeps failing, reload the editor and check that your edit key is still valid.

**Next goes to the wrong slide after a temp slide.** Check the Deck panel's **After a temp slide, Next…** setting. *Next continues* goes to the slide after the one that was on air. *Resume* goes back to that slide. See section 5.

**The export says "Pop-up blocked".** PDF export opens a print window. Allow pop-ups for the StageSync site, then try again.

**The PNG export says the browser blocked it.** The slide has media that the browser will not copy, such as a video from another site. Use PDF, or remove that media for the export.

**Import says LibreOffice is needed.** Legacy formats (`.ppt`, `.key`, `.odp` in some cases) need LibreOffice on the server. Save the file as `.pptx` from PowerPoint and import that instead. The server administrator can install LibreOffice or set `SOFFICE_PATH`.

**An image or video does not play on the projector.** Autoplay rules in some browsers block sound. Click once on the projector window, then press **F**, or use a browser that allows autoplay for the site.

**Hotkeys stopped working.** A text box may have focus. Click on the slide area, then try again. Check the Hotkeys tab in the studio if you changed the keys.

**The studio is blank.** Reload the editor. If the message *The studio module could not be loaded* stays, the browser may be blocking a script. Try another browser, or check that no extension is blocking the page.

**"Too many wrong PIN / key attempts."** Ten wrong PINs or keys from one address lock that deck for that address for 15 minutes. Wait, then try again with the correct PIN.

**"Deck deleted."** The deck was deleted. Its screens disconnect and cannot rejoin. A deleted deck cannot be restored, so ask the owner for a new one.

**"The server is busy importing other files."** Imports run a few at a time. Wait a minute and try again.

**"Too many new decks from this address."** The server limits how many decks one address can create in an hour. Wait and try again.

**"File too large."** Files imported from the home page are limited to 50 MB by default. A file that unpacks to more than 300 MB is refused too. Split the deck, or export a smaller backup.

**I can't find my deck again.** Open the home page. Decks you created on this device are listed under **Recent decks**. Keep the editor link somewhere safe, because it is the only way back in from another device.
