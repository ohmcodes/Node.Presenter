// Live engine: the authoritative "what is on screen" state for one deck.
// Pure logic, no sockets — libs/socket.js wires it to the network and tests drive it directly.
//
// Model (OBS-style):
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
import { slideSteps } from './deckModel.js';

export function initialState() {
  return {
    version: 0,
    onAir: false,
    preview: { slideId: null, step: 0, temp: false },
    previewMode: 'next',
    program: { slideId: null, step: 0, temp: false },
    returnTo: null,
    transition: null,          // override for the next Take; null → slide/deck transition
    followMode: false,         // Auto-follow: selecting a preview takes it to program immediately
    holdEdits: false,          // true → edits to the on-air slide wait for Take / "Push edits"
    pendingEdits: false,
    blackout: false,
    freeze: false,
    hold: false,               // hold / logo screen
    overlays: {
      lowerThird: { visible: false, title: '', subtitle: '' },
      ticker: { visible: false, text: '' },
      clock: { visible: false },
      countdown: { visible: false, endsAt: null, label: '' },
      logo: { visible: false },
    },
    message: null,             // { text, at } – presenter console only
    timer: { running: false, startedAt: null, elapsed: 0 },
    lastChange: null,          // { kind, by, at, transition }
  };
}

const order = (deck) => deck.slides.filter((s) => !s.hidden).map((s) => s.id);
const findSlide = (deck, id, temp) => (temp ? deck.tempSlides : deck.slides).find((s) => s.id === id) || null;

export class LiveRoom {
  constructor(deck, saved) {
    this.deck = deck;
    const base = initialState();
    this.state = { ...base, ...(saved || {}) };
    this.state.overlays = { ...base.overlays, ...(saved?.overlays || {}) };
    this.programSlide = null;          // frozen copy shown on /live
    this.programSlideStartedAt = Date.now();
    this.onSlideChange = null;         // (prevPos, ms) – stats hook
    this.ensureValid();
    this.refreshProgramSlide();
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
    const fix = (pos) => {
      if (!pos.slideId || !findSlide(this.deck, pos.slideId, pos.temp)) { pos.slideId = first; pos.temp = false; pos.step = 0; }
      const s = findSlide(this.deck, pos.slideId, pos.temp);
      pos.step = Math.max(0, Math.min(pos.step || 0, slideSteps(s)));
    };
    fix(this.state.program);
    if (this.state.returnTo && !findSlide(this.deck, this.state.returnTo, false)) this.state.returnTo = first;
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
    if (pos.temp) return this.leaveTempTarget('next');
    const s = this.slide(pos);
    if (s && pos.step < slideSteps(s)) return { slideId: pos.slideId, step: pos.step + 1, temp: false };
    const i = ids.indexOf(pos.slideId);
    if (i >= 0 && i < ids.length - 1) return { slideId: ids[i + 1], step: 0, temp: false };
    if (this.deck.settings?.loop && ids.length) return { slideId: ids[0], step: 0, temp: false };
    return { ...pos };
  }

  positionBefore(pos) {
    const ids = order(this.deck);
    if (pos.temp) return this.leaveTempTarget('prev');
    if (pos.step > 0) return { slideId: pos.slideId, step: pos.step - 1, temp: false };
    const i = ids.indexOf(pos.slideId);
    if (i > 0) { const prev = findSlide(this.deck, ids[i - 1], false); return { slideId: prev.id, step: slideSteps(prev), temp: false }; }
    if (this.deck.settings?.loop && ids.length > 1) { const last = findSlide(this.deck, ids.at(-1), false); return { slideId: last.id, step: slideSteps(last), temp: false }; }
    return { ...pos };
  }

  leaveTempTarget(dir) {
    const ids = order(this.deck);
    const back = this.state.returnTo && ids.includes(this.state.returnTo) ? this.state.returnTo : ids[0];
    const backSlide = findSlide(this.deck, back, false);
    if (dir === 'prev' || this.deck.settings?.tempReturn === 'resume') return { slideId: back, step: slideSteps(backSlide), temp: false };
    const i = ids.indexOf(back);
    if (i >= 0 && i < ids.length - 1) return { slideId: ids[i + 1], step: 0, temp: false };
    return { slideId: back, step: slideSteps(backSlide), temp: false }; // returnTo was the last slide
  }

  setProgram(pos, kind, by, transition) {
    const prev = { ...this.state.program };
    const changedSlide = prev.slideId !== pos.slideId || prev.temp !== !!pos.temp;
    if (pos.temp && !prev.temp) this.state.returnTo = prev.slideId;     // entering temp from a deck slide
    if (!pos.temp) this.state.returnTo = null;                            // back on the deck
    this.state.program = { slideId: pos.slideId, step: pos.step || 0, temp: !!pos.temp };
    if (changedSlide) {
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
  goto(slideId, step = 0, by, { temp = false } = {}) {
    if (!findSlide(this.deck, slideId, temp)) return this.snapshot();
    return this.setProgram({ slideId, step, temp }, 'goto', by);
  }

  // ---- studio (preview / take) -----------------------------------------------------------
  setPreview(slideId, step = 0, by, { temp = false } = {}) {
    if (!findSlide(this.deck, slideId, temp)) return this.snapshot();
    if (this.state.followMode) { this.state.onAir = true; return this.setProgram({ slideId, step, temp }, 'follow', by); }
    this.state.preview = { slideId, step, temp: !!temp };
    this.state.previewMode = 'manual';
    return this.bump('preview', by);
  }
  previewNext(by) {
    this.state.preview = this.state.preview.temp ? { ...this.state.preview } : this.positionAfter(this.state.preview);
    this.state.previewMode = 'manual';
    return this.bump('preview', by);
  }
  previewPrev(by) {
    this.state.preview = this.state.preview.temp ? { ...this.state.preview } : this.positionBefore(this.state.preview);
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
    if (!findSlide(this.deck, slideId, true)) return this.snapshot();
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
  setTransition(tr, by) {
    this.state.transition = tr ? { type: String(tr.type || 'fade'), duration: Math.max(0, Math.min(5000, Number(tr.duration) || 0)) } : null;
    return this.bump('transition', by);
  }
  setOverlay(name, data, by) {
    if (!Object.hasOwn(this.state.overlays, name)) return this.snapshot();
    this.state.overlays[name] = { ...this.state.overlays[name], ...(data || {}) };
    return this.bump('overlay', by);
  }
  sendMessage(text, by) {
    this.state.message = text ? { text: String(text).slice(0, 500), at: Date.now(), by: by || null } : null;
    return this.bump('message', by);
  }
  timer(action, by) {
    const t = this.state.timer;
    if (action === 'start' && !t.running) { t.running = true; t.startedAt = Date.now(); }
    else if (action === 'pause' && t.running) { t.elapsed += Date.now() - t.startedAt; t.running = false; t.startedAt = null; }
    else if (action === 'reset') { t.running = false; t.startedAt = null; t.elapsed = 0; }
    return this.bump('timer', by);
  }

  // ---- deck changes ----------------------------------------------------------------------
  // Called after the deck was saved. Returns { liveChanged } so the socket layer knows whether
  // /live needs the new program slide.
  deckChanged(deck, changedSlideId) {
    this.deck = deck;
    const beforeId = this.state.program.slideId;
    this.ensureValid();
    const moved = beforeId !== this.state.program.slideId;
    const programTouched = moved || !changedSlideId || changedSlideId === this.state.program.slideId;
    if (programTouched) {
      if (this.state.holdEdits && !moved) this.state.pendingEdits = true;
      else this.refreshProgramSlide();
    }
    this.bump('deck', null);
    return { liveChanged: programTouched && !this.state.pendingEdits };
  }

  persistable() { const { lastChange, ...rest } = this.state; return rest; }
}
