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

test('preview/take OBS flow, including temp slide via preview', () => {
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
