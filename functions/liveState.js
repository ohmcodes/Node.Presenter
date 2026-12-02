// Live engine: the authoritative "what is on screen" state for one deck.
// Pure logic, no sockets — libs/socket.js wires it to the network and tests drive it directly.
//
// Model (broadcast-style live studio):
//   preview  – what the crew is staging (shown on /view and the editor's Preview monitor)
//   program  – what is on air (shown on /live projector/TV)
//   Take     – copies preview → program with a transition.
//   previewMode 'next' keeps preview pinned to "the position after program" automatically;
//   picking a slide by hand switches to 'manual' until the next Take.
//
// Temporary (interstitial) slides live in deck.tempSlides. Taking one to program remembers
// returnTo = the deck slide that was on air. The next Next from anyone leaves the temp slide and
// goes to returnTo+1 (settings.tempReturn = 'next') or back to returnTo ('resume'). Prev from a temp
// slide always goes back to returnTo. Taking another temp slide while one is on air keeps the
// original returnTo, so stacked temp slides still return to the right place.
// Click-step animations on a temp slide play first; only Next/Prev past them leaves the temp slide.
// A hidden returnTo is skipped by Next (the next visible slide after it); Prev may go back to it.
// Deleting the on-air temp slide falls back to returnTo.
import { slideSteps } from './deckModel.js';
import { defaultOverlays, mergeOverlays, cleanOverlayPatch, OVERLAY_NAMES } from './overlayModel.js';
import { MessageLog } from './messages.js';

export function initialState() {
  return {
    version: 0,
    onAir: false,
    preview: { slideId: null, step: 0, temp: false },
    previewMode: 'next',
    program: { slideId: null, step: 0, temp: false },
    programSince: null,        // server ms when the program slide went on air (synced live countdowns)
    returnTo: null,
    transition: null,          // override for the next Take; null → slide/deck transition
    followMode: false,         // Auto-follow: selecting a preview (or stepping it) takes it to program immediately
    holdEdits: false,          // true → edits to the on-air slide wait for Take / "Push edits"
    pendingEdits: false,
    blackout: false,
    freeze: false,
    hold: false,               // hold / logo screen
    overlays: defaultOverlays(),        // on air (program, /live, presenter ON AIR)
    annotation: null,          // { key, items, at } presenter drawing shared to the projector (functions/annotations.js); key = slide+step it belongs to
    previewOverlays: defaultOverlays(), // staged by the crew; crew-only (roomHub strips it for others)
    message: null,             // { text, at, by } crew → presenter (notes room only)
    crewMessage: null,         // { text, at, by } presenter → crew (notes room only)
    // Presenter timer. target (ms) > 0 turns the presenter display into a countdown of that length
    // (remaining = target - elapsed, negative = overtime); null = plain elapsed timer.
    timer: { running: false, startedAt: null, elapsed: 0, target: null },
    lastChange: null,          // { kind, by, at, transition }
  };
}

const order = (deck) => deck.slides.filter((s) => !s.hidden).map((s) => s.id);
const findSlide = (deck, id, temp) => (temp ? deck.tempSlides : deck.slides).find((s) => s.id === id) || null;
const notFound = () => Object.assign(new Error('slide not found'), { status: 404 });

// Nearest visible deck slide after / before `id` in the running order. Works when `id` itself is
// hidden. null when there is none.
function visibleAfter(deck, id) {
  const i = deck.slides.findIndex((s) => s.id === id);
  return i < 0 ? null : deck.slides.slice(i + 1).find((s) => !s.hidden) || null;
}
function visibleBefore(deck, id) {
  const i = deck.slides.findIndex((s) => s.id === id);
  return i < 0 ? null : deck.slides.slice(0, i).reverse().find((s) => !s.hidden) || null;
}
const fullyBuilt = (s) => ({ slideId: s.id, step: slideSteps(s), temp: false });

export class LiveRoom {
  constructor(deck, saved) {
    this.deck = deck;
    const base = initialState();
    const { heldProgramSlide, messages, ...rest } = saved || {};
    this.state = { ...base, ...rest };
    this.state.overlays = mergeOverlays(saved?.overlays);
    this.state.previewOverlays = mergeOverlays(saved?.previewOverlays || saved?.overlays);
    this.messages = new MessageLog(messages); // never part of state (functions/messages.js)
    this.state.timer = { ...base.timer, ...(saved?.timer || {}) };
    this.programSlide = null;          // frozen copy shown on /live
    this.programSlideStartedAt = Date.now();
    this.onSlideChange = null;         // (prevPos, ms) – stats hook
    this.ensureValid();
    this.refreshProgramSlide();
    // Held edits survive a restart: keep the frozen copy on air until Take / Push edits.
    if (rest.pendingEdits && heldProgramSlide?.id && heldProgramSlide.id === this.state.program.slideId) {
      this.programSlide = heldProgramSlide;
      this.state.pendingEdits = true;
    }
    if (!this.state.programSince) this.state.programSince = Date.now();
  }

  // ---- helpers ----------------------------------------------------------------------------
  bump(kind, by, extra = {}) {
    this.state.version += 1;
    this.state.lastChange = { kind, by: by || null, at: Date.now(), ...extra };
    return this.snapshot();
  }

  snapshot() { return { ...this.state, programSlide: this.programSlide }; }

  slide(pos) { return pos?.slideId ? findSlide(this.deck, pos.slideId, pos.temp) : null; }

  ensureValid() {
    const ids = order(this.deck);
    const first = ids[0] || this.deck.slides[0]?.id || null;
    if (this.state.returnTo && !findSlide(this.deck, this.state.returnTo, false)) this.state.returnTo = first;
    const fix = (pos) => {
      if (!pos.slideId || !findSlide(this.deck, pos.slideId, pos.temp)) {
        // A deleted temp slide falls back to the deck slide it interrupted, not to slide 1.
        const back = pos.temp && this.state.returnTo ? findSlide(this.deck, this.state.returnTo, false) : null;
        if (back) Object.assign(pos, fullyBuilt(back)); else Object.assign(pos, { slideId: first, step: 0, temp: false });
      }
      const s = findSlide(this.deck, pos.slideId, pos.temp);
      pos.step = Math.max(0, Math.min(pos.step || 0, slideSteps(s)));
    };
    fix(this.state.program);
    if (!this.state.program.temp) this.state.returnTo = null;
    if (this.state.previewMode === 'next') this.state.preview = this.positionAfter(this.state.program);
    else fix(this.state.preview);
  }

  refreshProgramSlide() {
    const s = this.slide(this.state.program);
    this.programSlide = s ? structuredClone(s) : null;
    this.state.pendingEdits = false;
  }

  // Position helpers work on {slideId, step, temp}
  positionAfter(pos) {
    const ids = order(this.deck);
    const s = this.slide(pos);
    // Click steps play first, on deck and temp slides alike.
    if (s && pos.step < slideSteps(s)) return { slideId: pos.slideId, step: pos.step + 1, temp: !!pos.temp };
    if (pos.temp) return this.leaveTempTarget('next');
    const i = ids.indexOf(pos.slideId);
    if (i >= 0 && i < ids.length - 1) return { slideId: ids[i + 1], step: 0, temp: false };
    if (i < 0) { const n = visibleAfter(this.deck, pos.slideId); if (n) return { slideId: n.id, step: 0, temp: false }; } // on a hidden slide
    if (this.deck.settings?.loop && ids.length) return { slideId: ids[0], step: 0, temp: false };
    return { ...pos };
  }

  positionBefore(pos) {
    const ids = order(this.deck);
    if (pos.step > 0) return { slideId: pos.slideId, step: pos.step - 1, temp: !!pos.temp };
    if (pos.temp) return this.leaveTempTarget('prev');
    const i = ids.indexOf(pos.slideId);
    if (i > 0) return fullyBuilt(findSlide(this.deck, ids[i - 1], false));
    if (i < 0) { const b = visibleBefore(this.deck, pos.slideId); if (b) return fullyBuilt(b); } // on a hidden slide
    if (this.deck.settings?.loop && ids.length > 1) return fullyBuilt(findSlide(this.deck, ids.at(-1), false));
    return { ...pos };
  }

  // The deck slide a temp slide interrupts: returnTo while a temp slide is on air, otherwise the
  // current program slide (stepping a temp slide in preview).
  tempAnchor() { return this.state.program.temp ? this.state.returnTo : this.state.program.slideId; }

  // Where leaving a temp slide lands. prev → the anchor itself, fully built (even when hidden: it was
  // on air). next → the next visible slide after the anchor, or the anchor itself with tempReturn
  // 'resume' (or when nothing visible follows it).
  leaveTempTarget(dir) {
    const ids = order(this.deck);
    const anchor = findSlide(this.deck, this.tempAnchor(), false);
    if (!anchor) {
      const first = findSlide(this.deck, ids[0] || this.deck.slides[0]?.id, false);
      return { slideId: first?.id || null, step: 0, temp: false };
    }
    if (dir === 'prev') return fullyBuilt(anchor);
    if (this.deck.settings?.tempReturn === 'resume' && !anchor.hidden) return fullyBuilt(anchor);
    const after = visibleAfter(this.deck, anchor.id);
    if (after) return { slideId: after.id, step: 0, temp: false };
    if (!anchor.hidden) return fullyBuilt(anchor);                    // returnTo was the last slide
    const before = visibleBefore(this.deck, anchor.id);
    return fullyBuilt(before || anchor);
  }

  setProgram(pos, kind, by, transition) {
    const prev = { ...this.state.program };
    const changedSlide = prev.slideId !== pos.slideId || prev.temp !== !!pos.temp;
    if (pos.temp && !prev.temp) this.state.returnTo = prev.slideId;     // entering temp from a deck slide
    if (!pos.temp) this.state.returnTo = null;                            // back on the deck
    this.state.program = { slideId: pos.slideId, step: pos.step || 0, temp: !!pos.temp };
    this.state.annotation = null; // a shared drawing belongs to one slide step; the presenter console re-sends it if needed
    if (changedSlide) {
      this.state.programSince = Date.now();
      const ms = Date.now() - this.programSlideStartedAt;
      if (this.onSlideChange && prev.slideId && this.state.onAir) this.onSlideChange(prev, ms);
      this.programSlideStartedAt = Date.now();
      this.state.blackout = false;
    }
    this.refreshProgramSlide();
    if (this.state.previewMode === 'next') this.state.preview = this.positionAfter(this.state.program);
    const tr = transition || this.state.transition || this.programSlide?.transition || this.deck.settings?.transition || { type: 'cut', duration: 0 };
    this.state.transition = null;
    return this.bump(kind, by, { transition: changedSlide ? tr : null, changedSlide });
  }

  // ---- navigation (program) --------------------------------------------------------------
  next(by) { if (this.state.freeze) return this.snapshot(); return this.setProgram(this.positionAfter(this.state.program), 'next', by); }
  prev(by) { if (this.state.freeze) return this.snapshot(); return this.setProgram(this.positionBefore(this.state.program), 'prev', by); }
  first(by) { const id = order(this.deck)[0]; return id ? this.setProgram({ slideId: id, step: 0 }, 'first', by) : this.snapshot(); }
  last(by) { const id = order(this.deck).at(-1); return id ? this.setProgram({ slideId: id, step: 0 }, 'last', by) : this.snapshot(); }
  // Unknown slide ids throw, so the socket ack is { ok: false, error: 'slide not found' }.
  goto(slideId, step = 0, by, { temp = false } = {}) {
    if (!findSlide(this.deck, slideId, temp)) throw notFound();
    return this.setProgram({ slideId, step, temp }, 'goto', by);
  }

  // ---- studio (preview / take) -----------------------------------------------------------
  setPreview(slideId, step = 0, by, { temp = false } = {}) {
    if (!findSlide(this.deck, slideId, temp)) throw notFound();
    if (this.state.followMode) return this.follow({ slideId, step, temp }, by);
    this.state.preview = { slideId, step, temp: !!temp };
    this.state.previewMode = 'manual';
    return this.bump('preview', by);
  }
  // Auto-follow: the picked position goes straight to program, and preview goes back to showing
  // what comes next.
  follow(pos, by) {
    this.state.onAir = true;
    this.state.previewMode = 'next';
    return this.setProgram(pos, 'follow', by);
  }
  // On a temp preview these step through its animations, then move off it the way Next/Prev would.
  // With auto-follow they step program itself (click steps included), so animations play live.
  previewNext(by) {
    if (this.state.followMode) return this.follow(this.positionAfter(this.state.program), by);
    this.state.preview = this.positionAfter(this.state.preview);
    this.state.previewMode = 'manual';
    return this.bump('preview', by);
  }
  previewPrev(by) {
    if (this.state.followMode) return this.follow(this.positionBefore(this.state.program), by);
    this.state.preview = this.positionBefore(this.state.preview);
    this.state.previewMode = 'manual';
    return this.bump('preview', by);
  }

  take(by, transition) {
    this.state.onAir = true;
    this.state.previewMode = 'next';
    this.state.hold = false;
    return this.setProgram({ ...this.state.preview }, 'take', by, transition);
  }

  // Put a temp slide straight on air (crew shortcut). Next/Prev afterwards leaves it.
  takeTemp(slideId, by, transition) {
    if (!findSlide(this.deck, slideId, true)) throw notFound();
    this.state.onAir = true;
    this.state.previewMode = 'next';
    return this.setProgram({ slideId, step: 0, temp: true }, 'temp', by, transition);
  }

  pushEdits(by) { this.refreshProgramSlide(); return this.bump('push-edits', by); }

  // ---- toggles / overlays ----------------------------------------------------------------
  set(key, value, by) {
    const allowed = ['blackout', 'freeze', 'hold', 'followMode', 'holdEdits', 'onAir'];
    if (!allowed.includes(key)) return this.snapshot();
    this.state[key] = !!value;
    if (key === 'holdEdits' && !value) this.refreshProgramSlide();
    return this.bump(key, by);
  }
  // Presenter drawing shared to the projector. `a` is sanitized { key, items } or null (hide).
  setAnnotation(a, by) {
    this.state.annotation = a ? { ...a, at: Date.now() } : null;
    return this.bump('annotation', by);
  }
  setTransition(tr, by) {
    this.state.transition = tr ? { type: String(tr.type || 'fade'), duration: Math.max(0, Math.min(5000, Number(tr.duration) || 0)) } : null;
    return this.bump('transition', by);
  }
  // target 'program' (on air) or 'preview' (crew-only staging, shown in the studio's Preview monitor).
  setOverlay(name, data, by, target = 'program') {
    if (!OVERLAY_NAMES.includes(name)) return this.snapshot();
    const key = target === 'preview' ? 'previewOverlays' : 'overlays';
    const cur = this.state[key][name];
    this.state[key][name] = { ...cur, ...cleanOverlayPatch(name, data, cur) };
    return this.bump(target === 'preview' ? 'preview-overlay' : 'overlay', by);
  }
  // Copy staged overlay(s) to program: one by name, or all of them.
  takeOverlays(name, by) {
    if (name != null && !OVERLAY_NAMES.includes(name)) throw new Error('unknown overlay');
    for (const n of name ? [name] : OVERLAY_NAMES) this.state.overlays[n] = structuredClone(this.state.previewOverlays[n]);
    return this.bump('overlay', by);
  }
  sendMessage(text, by) {
    this.state.message = text ? { text: String(text).slice(0, 500), at: Date.now(), by: by || null } : null;
    return this.bump('message', by);
  }
  sendCrewMessage(text, by) {
    this.state.crewMessage = text ? { text: String(text).slice(0, 500), at: Date.now(), by: by || null } : null;
    return this.bump('crew-message', by);
  }
  // action: 'start' | 'pause' | 'reset' | 'target' ({ target: ms }; 0 / null = no countdown, max 24 h).
  timer(action, by, { target } = {}) {
    const t = this.state.timer;
    if (action === 'start' && !t.running) { t.running = true; t.startedAt = Date.now(); }
    else if (action === 'pause' && t.running) { t.elapsed += Date.now() - t.startedAt; t.running = false; t.startedAt = null; }
    else if (action === 'reset') { t.running = false; t.startedAt = null; t.elapsed = 0; }
    else if (action === 'target') {
      const ms = Math.round(Number(target));
      t.target = Number.isFinite(ms) && ms > 0 ? Math.min(ms, 24 * 3600e3) : null;
    }
    return this.bump('timer', by);
  }

  // ---- deck changes ----------------------------------------------------------------------
  // Called after the deck was saved. Returns { liveChanged, changed }: liveChanged → /live needs the
  // new program slide; changed=false → live state untouched (an edit to a slide that is neither on
  // air nor affects preview), so callers can skip the state broadcast.
  deckChanged(deck, changedSlideId) {
    this.deck = deck;
    const sig = () => JSON.stringify([this.state.program, this.state.preview, this.state.returnTo, this.state.pendingEdits]);
    const before = sig();
    const { slideId: beforeId, temp: beforeTemp } = this.state.program;
    this.ensureValid();
    const moved = beforeId !== this.state.program.slideId || beforeTemp !== this.state.program.temp;
    if (moved) this.state.programSince = Date.now();
    const programTouched = moved || !changedSlideId || changedSlideId === this.state.program.slideId;
    if (programTouched) {
      if (this.state.holdEdits && !moved) this.state.pendingEdits = true;
      else this.refreshProgramSlide();
    }
    const changed = programTouched || sig() !== before;
    if (changed) this.bump('deck', null);
    return { liveChanged: programTouched && !this.state.pendingEdits, changed };
  }

  // What is saved to SQLite and restored by the constructor. While edits are held, the frozen
  // programSlide is kept too, so a restart doesn't push held edits to the projector.
  persistable() {
    const { lastChange, annotation, ...rest } = this.state;
    const out = { ...rest, messages: this.messages.toJSON() };
    return this.state.pendingEdits && this.programSlide ? { ...out, heldProgramSlide: this.programSlide } : out;
  }
}
