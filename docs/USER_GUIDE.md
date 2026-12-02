# StageSync user guide

StageSync runs a live presentation with several people at once. One person builds the slides in the **editor**. A back-crew operator stages and fires slides in the **studio**. A presenter uses the **presenter console** to see notes and move on. The audience sees the **live output** on a projector or TV. An optional **monitor** shows the next slide to the crew. All of these stay in sync over the network.

This guide walks through each part in the order you normally use it.

---

## 1. Creating a deck

1. Open the StageSync home page.
2. Choose one of:
   - **Create presentation**. You get a deck with one title slide.
   - **Blank presentation**. One empty slide, neutral look. It is the first choice in the gallery.
   - **Start from a demo, a community template or a theme**. There are 42 demo decks, each with a short description and a category (Business, Education, Events, Marketing, Tech, Personal, Creative or Worship). Community templates are decks other people shared publicly (section 3). Themes start a blank deck with that look. A theme also adds four temp slides (Announcement, Sponsor, Break, Be seated).
   - **Open a deck**. Paste a deck code or a link into the *Open a deck* box. It takes you to that deck's editor, studio, crew monitor, presenter console or live output.
   - **Import a file**. Drop a PowerPoint, PDF, OpenDocument, Keynote or StageSync file on the drop area.
3. The editor opens. Keep its link: it contains your **edit key**, so anyone with it has full control of the deck.

Creating decks is limited to 30 an hour from one address by default. Wait and try again if you see *Too many new decks from this address*.

> **Keep the editor link private.** The editor link has the edit key. The presenter link has the PIN. The live link has neither, and it is safe to put on a public screen.

**Continue presentation.** When you have worked on a deck on this device, the home page shows a **Continue presentation** card for the most recent one. It has a thumbnail of its first slide and buttons for the **Editor**, the **Studio**, the **Presenter** console and the **Live** output. Every editor and presenter visit updates it.

**Recent decks.** The home page lists the decks you opened on this device. To rejoin a deck as presenter, enter its code and PIN in the **Join as presenter** box.

**Deleting a deck.** The 🗑 button appears on a recent deck when this device holds its edit key. Deleting removes the deck, its media and its live state for good, and every open screen shows "This presentation was deleted". This cannot be undone.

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
  - Save as template (section 3).
- **?** opens the help page (`/help`) with the quick start, shortcuts and FAQ.
- **Share**: the live, crew monitor and presenter links with QR codes, copy and social share buttons, and the presenter PIN (section 11).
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
  - With nothing selected, the Design tab shows the quick-insert buttons. It no longer repeats the Slide tab.
  - **Element list** (always shown in the Design tab). It lists every element in stacking order. Click to select, Shift or Ctrl+click to select several. Each row has show/hide, lock, bring forward, send back, duplicate and delete buttons. Drag a row to reorder it, and double-click a name to rename it. A hidden element is faded on the canvas and skipped on every other screen (see *Hidden elements* below).
- **Slide** and **Deck** panels appear when no element is selected:
  - **Slide**: title, section, background, transition in, auto-advance seconds, and the canvas frame (in canvas mode).
  - **Deck**: default background, default transition, theme, heading and body fonts, accent colour, mode (Slides or Canvas), and **After a temp slide, Next…** (section 5).
  - **Apply to all slides** copies a setting across the deck.
- **Animate** tab: animations (section 4). Each step's rows can be collapsed. **Collapse all** and **Expand all** are at the top.

**Hidden elements.** Hide an element with its eye button in the element list. On the canvas it stays visible but faded, so you can still select and unhide it. The audience, the presenter, the monitors and every export skip it.

### Notes
The bottom panel holds the **speaker notes** for the current slide. Only the presenter console and crew see them. The projector and the monitor never show notes.

**Notes per click step.** Above the notes box, choose **Whole slide** (one notes box for the slide) or **Per click step**. In *Per click step* mode you get one box for each step: step 0 is what the presenter sees before the first click, then one box for each click. On the presenter console the step note shows on its own, and the whole-slide notes sit collapsed underneath. A step with no text falls back to the whole-slide notes.

### Phones
The editor needs a wide screen. On a phone it shows a notice, and you can continue anyway.

---

## 3. Templates, backgrounds, text styles and fonts

Open **Gallery** from the top bar. It has seven tabs:

- **Presentations**. The blank presentation, the 42 demos and the community templates. Filter by category (including Worship) or search by name. Open one as a new deck, or add its slides to this deck. Pages hold 10, 20, 30, 50 or 100 templates. Use the **Items per page** list to choose, and the page buttons to move between pages. Your choice is remembered on this device, and the home page gallery and the editor's Presentations tab both use it.
- **Backgrounds**. Built-in backgrounds, dark and light: neon grid, circuit, aurora, starfield, hex mesh, glass, waves, low poly, blueprint, and gradients. Each one is tagged with its category and tone. Pick one for the current slide, or for the whole deck from the **Deck** panel.
  - **Animated backgrounds** (category *animated*, marked with ▶) move. Ten are included: aurora flow, warp starfield, synthwave grid, bokeh float, lava blobs, data rain, waves flow, pastel mesh, light rays and confetti. Choose **Try on** to see one on the slide, then **Apply** to keep it or **Cancel** to drop it.
- **Layouts**. Ready slide layouts: title, title and content, two columns, comparison, image left and right, full image, quote, section, agenda, timeline, stats, team, video, Q&A and thank you.
- **Themes**. Complete looks, grouped by category. Each sets background, accent, heading and body fonts, and transition. The original set is *Neon Future*, *Corporate Clean*, *Minimal Light*, *Conference / Event*, *Pitch Deck*, *Worship / Lyrics* and *Classroom*. Ten animated themes were added. Try a theme on the slide before you apply it, the same way as an animated background.
- **Text styles**. Presets such as neon sign, retro arcade, elegant serif, hand-written, cinematic title, chrome, glitch, outline, extruded 3D, long shadow, gradient sunset and ocean, typewriter, highlighter, stencil, marquee lights, comic pop, curved badge, KPI number and script signature. Apply one to a text box. Its look can still be adjusted with the Inspector.
- **Graphics**. Callouts, arrows, chevrons, stars, badges, frames, dividers, HUD elements and icons.
- **Media**. The images, videos, audio files and PDFs uploaded to this deck.

**Fonts.** The deck has a heading font and a body font, chosen in the **Deck** panel. The built-in list has about 26 open-licence families, including Orbitron, Inter, Poppins, Bebas Neue, Playfair Display, Caveat and JetBrains Mono. StageSync serves the fonts itself, so every screen uses the same typefaces.

**Text effects.** Text styles and the Inspector's text effect list include four new looks: *rainbow*, *shimmer* (the base colour with a moving sheen in the second colour), *neon flicker* and *glow pulse*.

### Save and share a template
Use **File → Save as template…** to keep the current deck as a template. Give it a name and, optionally, a category, description and author. Then choose:

- **Private link** (the default). Only people with the template's share link (`/?template=<id>`) can open it.
- **Public**. The template is listed in the community gallery (Presentations tab, Community templates) for everyone.

StageSync shows a **delete key** once, when the template is saved. Copy it somewhere safe. Anyone with that key can delete the template, and so can the crew of the deck it came from. The key cannot be shown again. A deck can keep up to 50 templates, and each address can save 20 an hour. A template must fit in 2 MB, so upload pictures as media rather than pasting them.

---

## 4. Animations and transitions

### Animations on elements
Select an element, then open the **Animate** tab in the Inspector. Add an animation and choose its kind:

- **Entrance**: how the element appears (fade, fly in, zoom, pop, spin, bounce, wipe, blur, typewriter). Also: *slide with blur*, *rise*, *drop*, *flip in*, *swing*, *rotate in*, *letter by letter* and *wave*.
- **Emphasis**: an effect while it is visible (shake, pulse, spin, bounce, zoom, fade, blur). Also: *glow pulse*, *heartbeat*, *float*, *rubber band*, *swing* and *wave*.
- **Exit**: how it leaves.
- **Motion**: move it along a path.

For each animation set:

- **Trigger**:
  - **On click** starts a new *step*. The presenter advances one step at a time.
  - **With previous** starts at the same time as the animation before it.
  - **After previous** starts when the animation before it ends.
- **Delay** and **Duration** in milliseconds.

The Animate tab groups the rows by click step. Each group can be collapsed to keep a long slide readable, and **Collapse all** or **Expand all** works on the whole slide. Collapsing hides rows only; it does not change the animations.

Reorder animations in the list. The list is the play order. Steps are the number of *on click* animations on the slide. The presenter console shows the step count next to the slide number, for example `3 / 7 · 2/4`.

Fly effects are named by the direction of motion. *Fly up* comes up from the bottom of the stage. *Fly left* comes in from the right and leaves to the left.

Use **Preview animations** in the top bar to play the slide's animations in the editor.

### Transitions
A transition plays when the slide changes on air:

- **Deck default**: set in the Deck panel.
- **Per slide**: set in the Slide panel. It overrides the deck default.
- **Per take** (in the studio): the transition menu next to TAKE overrides both for the next Take only.

Available transitions for slides: cut, fade, slide left, slide up, zoom, flip, blur, wipe and morph. The studio's per-take picker offers the same list without morph.

**Previewing a transition.** Press **▶ Preview transition** in the Slide or Deck panel to watch it play in the editor before it goes on air.

### Canvas (Prezi) mode
Set **Mode** to **Canvas (zoom world)** in the Deck panel. Every slide becomes a frame on one large canvas. When a slide goes on air, the camera glides to its frame.

- Each slide has a **Canvas frame**: X, Y, scale and rotation. Set them in the Slide panel. Use **Reset to grid position** to put the frame back on the automatic grid.
- A slide with no frame position goes on an automatic grid, four across.
Back to slide mode: set Mode back to **Slides**.

---

## 5. The temp bin and temp slides

Temp slides are interruptions: a break screen, a sponsor, a Q&A prompt, a "technical difficulties" notice. They are not part of the talk. They sit in the **Temp bin**, outside the running order, so reordering the talk never moves them.

### Adding temp slides
- Open the **Temp bin** tab and choose **＋ Temp slide**. Pick a built-in template or a blank temp slide. The built-in temp slides are grouped as Breaks, Info, Sponsor and Closing. They include *Starting soon*, *Lunch break*, *Welcome back*, *Thank you*, *Poll / scan QR*, and the earlier announcement, break, Q&A and technical-difficulties slides.
- **Editing temp slides.** Each card in the studio's Temp bin has an **Edit** button that opens that slide in the editor. You can also change its main text inline on the card. A countdown slide has a minutes setting (1, 5, 10 or 15), which sets the length of the countdown overlay it starts.
- A theme you start a deck from also adds the first four built-in temp slides.
- To put a slide from the running order into the Temp bin, right-click it and choose **Copy to temp bin**.
- **📖 Scripture** in the Temp bin adds Bible passages as temp slides (section 5a).
- Temp bin cards are laid out so they no longer overlap, even with many slides.

### Insert into the running order
To make a temp slide part of the talk, use **↳ Insert** on its card in the studio's **Temp bin**. By default StageSync copies the slide into the running order right after the slide that is on air. To place it elsewhere, type a slide number in the **after slide** box first (0 puts it at the very start). The copy gets its own id, so the temp original stays in the bin. A countdown on the copy starts when the copy goes on air.

### Putting a temp slide on air
- In the studio's **Temp bin** tab, press **Take now** on the slide. It goes on air at once.
- Or preview it first (**Preview**), then Take.
- **Preview warning.** While **Auto-follow** is on (section 6), **Preview** on a temp slide puts it straight on air, and the Temp bin says so. This is expected behaviour, not a fault. Turn Auto-follow off if you want Preview to stage it only.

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

## 5a. Scripture in temp slides

Use scripture for readings, prayers and talks. In the studio's **Temp bin**, press **📖 Scripture**. The picker builds temp slides from a passage. Nothing goes on air until you choose to.

The **presenter console** has the same picker (the 📖 button next to ▦). The presenter can add a passage to the Temp bin, or **Add & take now** to show it, without asking the editor. Versions with a licence (such as NIV) show their copyright line at the bottom of the slide, as the publisher requires.

1. **Version.** Pick a translation. Only public-domain translations are offered: King James (KJV), World English Bible (WEB), American Standard (ASV), Bible in Basic English (BBE), Young's Literal (YLT), Darby, WEB British Edition and Berean Standard (BSB). A version marked as downloaded is read from the server, so it works without internet. Other versions are fetched online when you look them up.
2. **Passage.** Choose **Book**, **Chapter** and verse, or type a reference in the box, such as `John 3:16-18`, `1 Cor 13:4-7` or `Psalm 23`. Press **Look up** to see the text in the preview.
3. **Keyword search.** Type words in **Search** to find verses that contain all of them. Search needs a downloaded version. A version without a download says so.
4. **Slides.** Choose a **Style** (the layout of the slide), and **Verses per slide** for a long passage. A long passage is split across several slides, and **Verse numbers** can be turned on or off.
5. Press **Add to temp bin**, or **Add & take now** to add the slides and put the first one on air.

**NIV and other licensed versions.** The NIV (and ESV, NLT and similar) are copyrighted, so they are not built in. Add the verses you need to your **scripture bank**: press **➕ Add verse** in the picker, or in the editor use **Insert → Scripture…**. Choose the version, book, chapter and verse and type or paste the message. You can paste a whole quote such as `"For God so loved the world…" John 3:16 NIV` and the fields fill themselves. Pasting a scripture that names its version into any slide text box also saves it. Saved verses show up in the picker under that version, with keyword search, for every deck on this server. Use only text your licence allows.

Scripture slides are ordinary temp slides afterwards. You can edit them, insert them into the running order, or take them like any other.

**For the server operator.** Online lookup works with no setup. To read and search without internet access, download the translations on the server once: `npm run bible:fetch -- kjv web`. Run `npm run bible:fetch -- --list` to see what is available. The files are stored in the data folder and used without a restart. The rate limit for lookups is `RATE_LIMIT_BIBLE_PER_MIN`.

## 6. The studio

The studio is the back-crew control room. Open it with the **Studio** tab in the editor. It is built like a broadcast switcher.

### Preview and Program
- **Preview** (left) shows what you have staged. It is for the crew only.
- **Program** (right) shows what the audience sees on the projector.
- **Take** (the big button, or **T**) moves preview on air with the chosen transition, so the audience sees the transition. **Cut** does the same instantly, with no transition. The transition picker next to TAKE sets the transition for that Take only (*Auto* uses the slide's own transition, then the deck's).
- **? How it works** (in the studio) explains Preview → Program in a short panel.
- Preview's arrows step through the running order without taking anything. Program's arrows move the live show, the same as the presenter's buttons.
- The **strip** under the monitors shows every slide. Click a thumbnail to stage it in preview. Double-click to stage and take in one step.
- Preview follows the show by default ("next position"). Once you pick a slide by hand it says *Manual pick*. The next Take brings it back to automatic.

### Toggles
| Toggle | What it does | Key |
|---|---|---|
| ON AIR | Marks the show as live. Time per slide is recorded only while ON AIR. | — |
| Auto-follow | Picking a slide in preview puts it straight on air, and so does each click step you step through. Program moves with preview. **Warning:** while it is on, Preview goes straight to air. A temp slide previewed with it goes on air at once. | — |
| Hold edits | Edits to the on-air slide are held until you Take or press **Push edits**. The button shows *Push edits ●* when edits are waiting. | — |
| Blackout | Turns the projector to black. | **B** |
| Freeze | The projector keeps its current picture, and Next and Prev are ignored, until Freeze is turned off. Blackout and overlays still apply. | **Z** |
| Hold screen | Shows the StageSync hold screen with the deck title. | **H** |

### Overlays (Overlays tab)
Overlays sit above the slide on the projector. There are five: lower third, ticker, clock, countdown and logo.

**Preview first, then take.** Every overlay has three buttons: **Preview**, **Live** and **Hide**.
- **Preview** stages the overlay for the crew only. The studio's Preview monitor shows it, and the audience does not see it.
- **Live** puts it on air at once.
- **Take all overlays to live** copies every staged overlay to air in one press.

**Positions.** Each overlay has a 3 × 3 position picker (top left to bottom right, plus the middle):
- **Lower third** sits bottom left by default. It can take a picture (a logo or a headshot) from the media library or a web address.
- **Ticker** runs along the top, the middle or the bottom. A ticker on the top or bottom edge pushes the other overlays on that edge out of the way. Its label (LIVE by default) can be hidden, or replaced with the logo.
- **Clock** sits top right by default.
- **Countdown** sits in the centre by default. A clock and a countdown in the same place stack instead of overlapping.
- **Logo** sits top left by default. It takes a picture from the media library or a web address.

- **Countdown**: a timer in minutes with a label. *Start* begins it. Everyone sees the same time, because the server counts it. A temp countdown slide has **Take + countdown overlay**, which takes the slide and starts the countdown with that slide's minutes in one step.

Each overlay shows *ON AIR* when it is showing on air. Staged overlays are never on the projector, the presenter's on-air view or any public page.

### Messages to the presenter (Presenter tab)
Type a note and press **Send**, or use a canned message: *Wrap up*, *5 min left*, *Slow down*, *Speak up*, *Q&A next*. The canned list is editable per deck: add, edit or remove entries, or reset them to the defaults. It appears as a banner on the presenter console until the presenter dismisses it. *Clear* removes it. Messages never reach the projector.

**Messages from the presenter.** The presenter can send the crew a message from the console (section 7). It shows as a pulsing banner in the studio, and the **Presenter** tab is highlighted until someone reads it.

### Messages (Messages tab)
The **Messages** tab is a chat between everyone who runs the show. It keeps the last 200 messages for the deck, so a crew member who joins late can read the conversation.
- **Recipient.** Choose **Everyone**, **Crew (all)**, or one person. The person list shows every other connected crew member (👤) and presenter (🎤) by name. You are never in your own list. A screen that only shows output is not listed.
- **Send.** Type and press **Send**. A message can have up to 500 characters. You can send up to 20 messages every 10 seconds.
- **Alerts.** A message from the presenter flashes the tab and plays a short beep. The mute control turns the beep off.
- **History.** The tab shows the messages you are allowed to see. A message sent to one person is visible only to you and that person. It is not in the history after that person reconnects.
- Messages never reach the projector, the monitors or any public page.

### Presenter timer (Presenter tab)
Start, pause and reset the presenter's timer. The presenter console shows the same timer. Set a **countdown target** (the time the talk should end) and the timer counts down to it. The Presenter tab shows the target too. Past zero, the timer shows overtime as +m:ss.

### Crew (Crew tab)
Who is connected, their role, their access level and their latency. Latency shows green under 80 ms, amber up to 200 ms, and red above that.

**Kick a screen.** Press **Kick** beside a connected screen and confirm. That screen is disconnected at once and shows "You were removed by the crew". It can rejoin with the same link, unless you also block it. Each row also has a ✉ button to message that one person (section 6, Messages).

**Block a screen.** Choose **15 min**, **1 hour** or **24 hours** beside the screen and press **Block**. The screen is disconnected, and its network address cannot join this deck until the time is up. Use blocks for a presenter or viewer link that is misbehaving. Blocks apply to the network address, so a shared Wi-Fi can be affected. A block never applies to crew who have the edit key, so the crew cannot lock itself out. To stop a crew member, rotate the edit key (below). **Blocked** lists the current blocks with the time they end. **Unblock** ends one early.

**Change the PIN or the edit key.** Under **Access**, **↻ New presenter PIN** gives the deck a new presenter PIN. Every presenter who joined with the old PIN is removed and must use the new one. **↻ New edit key** gives the deck a new edit key. Every other crew screen is removed, and your own screen stays connected. Your editor link changes too, so the studio shows the new editor link to copy. Save it, and send it only to the crew who should keep control.

Changes made here take effect at once. The screen that was removed or blocked shows a notice and stops reconnecting.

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
- A clock and the presenter timer (start, pause, reset). Pick a countdown from the presets (5 to 60 minutes) or type a custom length. The last 10 percent of the countdown (30 seconds to 2 minutes) turns red and pulses. Overtime shows as +m:ss.
- **Blackout**, **Freeze** and **Hold** buttons, with the hotkeys **B**, **Z** and **H** (section 9).
- **Prev** and **Next** buttons. Use the keyboard (section 9), a clicker, or swipe the slide area left (next) and right (prev).
- A **jump** button that opens a grid of every slide and temp slide. Click one to go there.
- **Layouts** for the console, saved on this device: *Balanced*, *Notes focus*, *Live focus*, *Next focus* and *Notes only* (a teleprompter view).
- Crew messages (section 6). A new message pulses its banner and can play a short beep. The bell button mutes the beep.
- **✉ Crew**. Send the crew one of the editable quick messages (*Running late*, *Mic issue*, *Need water*, *Skip to Q&A*, *Slide is wrong*, *Ready*) or your own text. The studio shows it as a banner.
- **Message drawer (M key)**. The full conversation with the crew, the same as the studio's Messages tab. Pick a recipient (everyone, the crew, or one person), read the history, and reply. A badge counts the messages you have not read. Reading state is kept on this device.
- **✎ Annotate (D key).** Draw on the ON AIR slide with a stylus, a finger or a mouse. The toolbar has a pen, a highlighter, line, arrow, rectangle and ellipse, and an eraser that removes whole marks. Pick a colour from the swatches or the colour picker, and set the size with the slider. Undo (Ctrl+Z), redo (Ctrl+Y), clear and done (Esc) are in the toolbar. Keys **1** to **7** switch tools. Hold **Shift** while dragging a shape to snap a line to 45° or make a rectangle square. A pen's pressure changes the line width, and the pen's eraser end erases. While you write with a pen, resting your palm on the screen is ignored. Each slide and click step keeps its own drawing, and it comes back when you return to that step. Drawings stay on your console until you press the **📺** button in the top bar. While it is on, your drawing for the current slide step is shown on the projector (`/live`) and on a crew monitor that follows the program, as it is drawn. Press **📺** again to hide it; your drawing is kept. A drawing is hidden on screen during blackout and hold, and when the slide or step changes (it returns when you go back to that step while sharing is on). Sharing is off each time you open the console. While drawing, touch swipes on the slide do not change slides. Use Prev and Next.
- **Step notes.** When the slide uses per-step notes (section 2), the console shows the note for the current step as **Step n/N** with that note. The whole-slide notes sit collapsed beneath it.

### Touch gestures
On a touch screen, the presenter console and `/live` and `/view` (when the screen may navigate) respond to gestures on the slide area. Each gesture can be turned on or off and given a different action in the studio's **Hotkeys** tab, in the **Touch** section, and in the presenter's 👆 button. Settings are kept on this device, and the reset button in the same section restores the defaults.

| Gesture | Default action | Default |
|---|---|---|
| Swipe left | Next slide or step | On |
| Swipe right | Previous slide or step | On |
| Swipe down | Freeze | On |
| Swipe up | (nothing) | Off |
| Two-finger tap | Blackout | On |
| Long press (about 0.6 s) | Hold | On |
| Double tap | Fullscreen | On |
| Tap the right third | Next | Off |
| Tap the left third | Previous | Off |

A swipe needs about 50 px of movement. The actions available for a gesture are next, previous, first, last, blackout, freeze, hold, fullscreen, or nothing.

A floating **touch bar** with the main controls can appear on `/live` for presenter or crew access. Its setting, *auto*, *on* or *off*, is also in the Touch section. In *auto* it shows on touch screens.

### The PIN
The presenter link asks for the **PIN** the first time. The PIN is six digits. Enter it once and the console remembers it for this browser (a cookie for 90 days). A presenter with the PIN can move the show, see notes, run the timer and message the crew. A presenter can also switch **Blackout**, **Freeze** and **Hold** on and off, and nothing else in the studio. A presenter cannot edit the deck, change overlays or other toggles, or see the edit key.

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

The mouse buttons only work on a projector window opened with `?control=1`. Touch gestures (swipes, taps, long press) are listed in section 7, and they are set in the **Touch** section of the same Hotkeys tab.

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
**Share** opens a window with:
- **Live output**. The projector link. Public: anyone with it can watch, but cannot control the show.
- **Crew monitor**. Shows the preview. Add `?follow=program` to the link to follow the on-air slide instead. Use it on a laptop next to the studio.
- **Presenter console**. Share it only with the presenter. Tick **include PIN** to put the PIN in the link, so the presenter does not have to type it. Anyone with that link can move the show.
- **The PIN**, with a copy button.

Each link has a QR code for phones. Use **Copy link**, the device's share sheet, or one of the buttons for WhatsApp, Telegram, Messenger, X, Facebook, LinkedIn, Email or SMS. The editor link is never shown in the Share window. Keep it to yourself.

### Viewers: download and review
Anyone who opens `/view` or `/live` finds the **⋯** menu:
- **Download** saves the presentation as one self-contained HTML file that opens offline. It has no speaker notes, hidden slides, temp slides or media library. The crew can switch downloads off under **Deck → Show → "Allow viewers to download this presentation"**. Then the menu hides the option.
- **Review** plays the slides yourself, one after another. Pick an autoplay time from 3 to 60 seconds, then use play and pause, previous and next, or the arrow keys, Space and Esc. On `/live` the menu hides until the mouse moves.
- **Copy link** copies the page address.

### The monitor
The **crew monitor** (`/<code>/view`) is a second screen for the crew. It shows the current preview with a *PREVIEW* badge. It shows the on-air slide when you add `?follow=program`. It also shows the next slide and the same flags as the presenter (blackout, freeze, hold, temp on air, off air).

### Stats
Studio → **Stats**. See section 6.

---

## 12. Appearance: dark or light, and accent colour

The theme switcher sets how the editor, studio and screens look for you:
- **☀ / ☾** switches between dark and light.
- The accent dropdown offers presets (Cyan, Magenta, Lime, Amber, Violet, Red, Blue, Teal, Orange) and **Custom…** for any colour. It is on every screen.

These choices are per browser and do not change the deck. The deck's own look is set in the Deck panel (theme and accent). It changes how slides look on the projector.

---

## 13. Help and shortcuts

Open **/help** (or the **?** button in any screen's top bar). It holds a five-step quick start, a *which screen am I on?* guide, a box to open a deck by code or link, the keyboard shortcuts, the FAQ and the donate links.

## 14. Troubleshooting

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

**"This presentation was deleted."** The deck was deleted. Its screens disconnect and cannot rejoin. A deleted deck cannot be restored, so ask the owner for a new one. The home link on that screen takes you back to StageSync.

**"You were removed by the crew."** A crew member disconnected your screen. You can rejoin with the same link, unless the crew also blocked it.

**"Blocked by the crew."** The crew has blocked your network from this deck for a set time. Wait until the block ends, or ask the crew to unblock you. Crew members with the edit key are never blocked.

**The preview went straight to air.** **Auto-follow** is on in the studio (section 6). With it on, Preview puts a slide, including a temp slide, on air at once. Turn Auto-follow off in the Toggles to stage slides in Preview only.

**The presenter console asks for a new PIN.** The crew changed the presenter PIN (section 6, Crew). Ask the crew for the new PIN, or the new presenter link.

**"The server is busy importing other files."** Imports run a few at a time. Wait a minute and try again.

**"Too many new decks from this address."** The server limits how many decks one address can create in an hour. Wait and try again.

**"File too large."** Files imported from the home page are limited to 50 MB by default. A file that unpacks to more than 300 MB is refused too. Split the deck, or export a smaller backup.

**I can't find my deck again.** Open the home page. Decks you opened on this device are listed under **Recent decks**, and the latest one is the **Continue presentation** card. Keep the editor link somewhere safe, because it is the only way back in from another device.

## 15. Site administration (server operators)

The `/admin` page is for whoever runs a StageSync server. It exists only when the server has an `ADMIN_KEY` set. Without one, the address shows the normal "not found" page.

1. Open `/admin` and enter the admin key. Ten wrong keys from one address lock that address out for 15 minutes.
2. The header shows the totals: decks, user templates and public templates.
3. **Presentations** lists every deck. Search by title or code, sort by last updated, created, title or largest, and page through the results. Each row shows the slide count, the number of screens connected now, and the size.
4. **Delete** on a deck removes it for good: its slides, media and live state. Connected screens show "This presentation was deleted". This cannot be undone, so check the title first.
5. **Community templates** lists saved templates. Filter by **All templates**, **Public (community)** or **Private link**, search, and delete any template.
6. **Log out** ends the session on this browser.

The admin key is never shown on the page. Keep it secret, and use a long random value.
