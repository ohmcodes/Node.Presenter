// Unit tests for the live engine (functions/liveState.js) — no server needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveRoom } from '../functions/liveState.js';
import { newDeck, newSlide, newElement } from '../functions/deckModel.js';

function makeDeck(n = 4, opts = {}) {
  const slides = Array.from({ length: n }, (_, i) => newSlide({ id: `s${i + 1}`, title: `Slide ${i + 1}` }));
  const deck = newDeck({ title: 'T', slides, settings: opts.settings });
  deck.tempSlides = [newSlide({ id: 't1', title: 'Temp 1' }), newSlide({ id: 't2', title: 'Temp 2' })];
  return deck;
}

test('starts on first slide with preview = next', () => {
  const r = new LiveRoom(makeDeck());
  assert.equal(r.state.program.slideId, 's1');
  assert.equal(r.state.preview.slideId, 's2');
});

test('next / prev walk the running order and stop at the ends', () => {
  const r = new LiveRoom(makeDeck(3));
  r.next(); r.next(); r.next();
  assert.equal(r.state.program.slideId, 's3');
  r.prev(); assert.equal(r.state.program.slideId, 's2');
  r.prev(); r.prev(); assert.equal(r.state.program.slideId, 's1');
});

test('hidden slides are skipped', () => {
  const d = makeDeck(3); d.slides[1].hidden = true;
  const r = new LiveRoom(d);
  r.next();
  assert.equal(r.state.program.slideId, 's3');
});

test('click animations become steps before moving on', () => {
  const d = makeDeck(2);
  d.slides[0].elements = [newElement('text', { animations: [{ id: 'a', kind: 'entrance', effect: 'fade', trigger: 'click' }, { id: 'b', kind: 'entrance', effect: 'fade', trigger: 'click' }] })];
  const r = new LiveRoom(d);
  r.next(); assert.deepEqual([r.state.program.slideId, r.state.program.step], ['s1', 1]);
  r.next(); assert.deepEqual([r.state.program.slideId, r.state.program.step], ['s1', 2]);
  r.next(); assert.deepEqual([r.state.program.slideId, r.state.program.step], ['s2', 0]);
  r.prev(); assert.deepEqual([r.state.program.slideId, r.state.program.step], ['s1', 2], 'prev lands fully built');
});

test('temp slide: next returns to the slide after the one that was live', () => {
  const r = new LiveRoom(makeDeck(4));
  r.goto('s2');
  r.takeTemp('t1');
  assert.equal(r.state.program.temp, true);
  assert.equal(r.state.returnTo, 's2');
  r.next();
  assert.deepEqual(r.state.program, { slideId: 's3', step: 0, temp: false });
  assert.equal(r.state.returnTo, null);
});

test('temp slide: prev returns to the slide that was live', () => {
  const r = new LiveRoom(makeDeck(4));
  r.goto('s2');
  r.takeTemp('t1');
  r.prev();
  assert.equal(r.state.program.slideId, 's2');
  assert.equal(r.state.program.temp, false);
});

test('stacked temp slides keep the original returnTo', () => {
  const r = new LiveRoom(makeDeck(4));
  r.goto('s2');
  r.takeTemp('t1');
  r.takeTemp('t2');
  assert.equal(r.state.returnTo, 's2');
  r.next();
  assert.equal(r.state.program.slideId, 's3');
});

test('tempReturn=resume goes back to the same slide', () => {
  const r = new LiveRoom(makeDeck(4, { settings: { tempReturn: 'resume' } }));
  r.goto('s2');
  r.takeTemp('t1');
  r.next();
  assert.equal(r.state.program.slideId, 's2');
});

test('temp slide on the last slide returns to the last slide', () => {
  const r = new LiveRoom(makeDeck(3));
  r.last();
  r.takeTemp('t1');
  r.next();
  assert.equal(r.state.program.slideId, 's3');
});

test('preview/take studio flow, including temp slide via preview', () => {
  const r = new LiveRoom(makeDeck(4));
  r.setPreview('s4');
  assert.equal(r.state.previewMode, 'manual');
  assert.equal(r.state.program.slideId, 's1');
  r.take(null, { type: 'fade', duration: 300 });
  assert.equal(r.state.program.slideId, 's4');
  assert.equal(r.state.lastChange.transition.type, 'fade');
  assert.equal(r.state.previewMode, 'next');
  r.goto('s2');
  r.setPreview('t1', 0, null, { temp: true });
  r.take();
  assert.equal(r.state.program.temp, true);
  assert.equal(r.state.returnTo, 's2');
});

test('auto-follow sends preview selection straight to program', () => {
  const r = new LiveRoom(makeDeck(4));
  r.set('followMode', true);
  r.setPreview('s3');
  assert.equal(r.state.program.slideId, 's3');
});

test('freeze ignores navigation', () => {
  const r = new LiveRoom(makeDeck(3));
  r.set('freeze', true);
  r.next();
  assert.equal(r.state.program.slideId, 's1');
});

test('edits to the on-air slide update programSlide, or wait when holdEdits is on', () => {
  const d = makeDeck(3);
  const r = new LiveRoom(d);
  const d2 = structuredClone(d); d2.slides[0].title = 'Changed';
  assert.equal(r.deckChanged(d2, 's1').liveChanged, true);
  assert.equal(r.programSlide.title, 'Changed');
  r.set('holdEdits', true);
  const d3 = structuredClone(d2); d3.slides[0].title = 'Held';
  r.deckChanged(d3, 's1');
  assert.equal(r.programSlide.title, 'Changed');
  assert.equal(r.state.pendingEdits, true);
  r.pushEdits();
  assert.equal(r.programSlide.title, 'Held');
});

test('deleting the on-air slide falls back safely', () => {
  const d = makeDeck(3);
  const r = new LiveRoom(d);
  r.goto('s2');
  const d2 = structuredClone(d); d2.slides.splice(1, 1);
  r.deckChanged(d2);
  assert.ok(['s1', 's3'].includes(r.state.program.slideId));
});

test('overlays, message and timer', () => {
  const r = new LiveRoom(makeDeck(2));
  r.setOverlay('lowerThird', { visible: true, title: 'Jane' });
  assert.equal(r.state.overlays.lowerThird.title, 'Jane');
  r.setOverlay('nope', { visible: true });
  assert.equal(r.state.overlays.nope, undefined);
  r.sendMessage('Wrap up');
  assert.equal(r.state.message.text, 'Wrap up');
  r.timer('start'); assert.equal(r.state.timer.running, true);
  r.timer('pause'); assert.equal(r.state.timer.running, false);
  r.timer('reset'); assert.equal(r.state.timer.elapsed, 0);
});

test('loop wraps from last to first', () => {
  const r = new LiveRoom(makeDeck(2, { settings: { loop: true } }));
  r.next(); r.next();
  assert.equal(r.state.program.slideId, 's1');
});

// ---- unknown ids, persistence, programSince, temp-slide edge cases -------------------------------
test('unknown slide ids throw (socket ack ok:false)', () => {
  const r = new LiveRoom(makeDeck(3));
  assert.throws(() => r.goto('nope'), /slide not found/);
  assert.throws(() => r.setPreview('nope'), /slide not found/);
  assert.throws(() => r.takeTemp('s1'), /slide not found/, 'a deck slide is not a temp slide');
  assert.equal(r.state.program.slideId, 's1');
});

test('programSince moves only when the program slide changes', () => {
  const r = new LiveRoom(makeDeck(3));
  r.state.programSince = 1;
  r.set('blackout', true);
  assert.equal(r.state.programSince, 1);
  r.next();
  assert.ok(r.state.programSince > 1);
});

test('held edits survive a restart (persistable + constructor)', () => {
  const d = makeDeck(3);
  const r = new LiveRoom(d);
  r.set('holdEdits', true);
  const d2 = structuredClone(d); d2.slides[0].title = 'Held';
  r.deckChanged(d2, 's1');
  const saved = JSON.parse(JSON.stringify(r.persistable()));
  assert.equal(saved.heldProgramSlide.title, 'Slide 1');
  const r2 = new LiveRoom(d2, saved);
  assert.equal(r2.programSlide.title, 'Slide 1', 'projector keeps the frozen copy');
  assert.equal(r2.state.pendingEdits, true);
  assert.equal(r2.snapshot().heldProgramSlide, undefined, 'not leaked into state');
  r2.pushEdits();
  assert.equal(r2.programSlide.title, 'Held');
  assert.equal(r2.persistable().heldProgramSlide, undefined);
});

test('temp slide: hidden returnTo → next goes to the next visible slide, prev back to it', () => {
  const d = makeDeck(4); d.slides[1].hidden = true; // s2 hidden
  const r = new LiveRoom(d);
  r.goto('s2');                       // crew put the hidden slide on air
  r.takeTemp('t1');
  assert.equal(r.state.returnTo, 's2');
  r.next();
  assert.deepEqual(r.state.program, { slideId: 's3', step: 0, temp: false });
  r.goto('s2'); r.takeTemp('t1'); r.prev();
  assert.deepEqual(r.state.program, { slideId: 's2', step: 0, temp: false });
  r.next();
  assert.equal(r.state.program.slideId, 's3', 'next from a hidden slide skips to the next visible one');
});

test('temp slide: hidden returnTo with tempReturn=resume and as the last slide', () => {
  const d = makeDeck(3, { settings: { tempReturn: 'resume' } }); d.slides[2].hidden = true; // s3 hidden, last
  const r = new LiveRoom(d);
  r.goto('s3'); r.takeTemp('t1'); r.next();
  assert.equal(r.state.program.slideId, 's2', 'nothing visible after it: the nearest visible before');
});

test('temp slide: click steps play before leaving, forwards and backwards', () => {
  const d = makeDeck(3);
  d.tempSlides[0].elements = [newElement('text', { animations: [{ id: 'a', kind: 'entrance', effect: 'fade', trigger: 'click' }, { id: 'b', kind: 'entrance', effect: 'fade', trigger: 'click' }] })];
  const r = new LiveRoom(d);
  r.goto('s2'); r.takeTemp('t1');
  r.next(); assert.deepEqual(r.state.program, { slideId: 't1', step: 1, temp: true });
  r.next(); assert.deepEqual(r.state.program, { slideId: 't1', step: 2, temp: true });
  assert.equal(r.state.returnTo, 's2', 'stepping keeps returnTo');
  r.prev(); assert.deepEqual(r.state.program, { slideId: 't1', step: 1, temp: true });
  r.prev(); r.prev();
  assert.deepEqual(r.state.program, { slideId: 's2', step: 0, temp: false });
  r.takeTemp('t1'); r.next(); r.next(); r.next();
  assert.deepEqual(r.state.program, { slideId: 's3', step: 0, temp: false });
});

test('temp slide: deleting the on-air temp slide falls back to returnTo', () => {
  const d = makeDeck(4);
  const r = new LiveRoom(d);
  r.goto('s3'); r.takeTemp('t1');
  const d2 = structuredClone(d); d2.tempSlides = d2.tempSlides.filter((s) => s.id !== 't1');
  r.deckChanged(d2);
  assert.deepEqual(r.state.program, { slideId: 's3', step: 0, temp: false });
  assert.equal(r.state.returnTo, null);
  assert.equal(r.programSlide.id, 's3');
});

test('temp slide: previewNext / previewPrev move off a temp preview', () => {
  const r = new LiveRoom(makeDeck(4));
  r.goto('s2');
  r.setPreview('t1', 0, null, { temp: true });
  r.previewNext();
  assert.deepEqual(r.state.preview, { slideId: 's3', step: 0, temp: false }, 'next: the slide after program');
  r.setPreview('t1', 0, null, { temp: true });
  r.previewPrev();
  assert.deepEqual(r.state.preview, { slideId: 's2', step: 0, temp: false }, 'prev: the program slide');
  // with a temp slide on air, a temp preview leaves towards returnTo
  r.takeTemp('t2');
  r.setPreview('t1', 0, null, { temp: true });
  r.previewNext();
  assert.deepEqual(r.state.preview, { slideId: 's3', step: 0, temp: false });
});
