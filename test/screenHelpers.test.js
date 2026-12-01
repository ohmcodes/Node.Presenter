// Pure client helpers for the live screens: touch gesture classification and settings, the message
// drawer helpers, and step notes. These modules have no DOM or socket imports, so Node loads them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGesture, tapZone, normalizeTouch, DEFAULT_TOUCH, GESTURES, TOUCH_ACTIONS } from '../public/js/core/hotkeys.js';
import { isMine, unreadCount, recipientOptions, toLabel, fromLabel, legacyMessage, sameAlert } from '../public/js/screens/messages.js';
import { stepNotesView, plainText } from '../public/js/screens/stepNotes.js';

test('classifyGesture: swipes, taps, two-finger taps', () => {
  assert.equal(classifyGesture({ dx: -120, dy: 10, dt: 200, moved: true }), 'swipeLeft');
  assert.equal(classifyGesture({ dx: 120, dy: -5, dt: 200, moved: true }), 'swipeRight');
  assert.equal(classifyGesture({ dx: 5, dy: 140, dt: 250, moved: true }), 'swipeDown');
  assert.equal(classifyGesture({ dx: 5, dy: -140, dt: 250, moved: true }), 'swipeUp');
  assert.equal(classifyGesture({ dx: 80, dy: 80, dt: 250, moved: true }), null, 'diagonal is ignored');
  assert.equal(classifyGesture({ dx: -120, dy: 0, dt: 1500, moved: true }), null, 'slow drag is not a swipe');
  assert.equal(classifyGesture({ dx: 3, dy: 2, dt: 120 }), 'tap');
  assert.equal(classifyGesture({ dx: 3, dy: 2, dt: 700 }), null, 'held too long for a tap');
  assert.equal(classifyGesture({ dt: 150, maxTouches: 2 }), 'twoFingerTap');
  assert.equal(classifyGesture({ dt: 150, maxTouches: 2, moved: true }), null, 'pinch is not a tap');
});

test('tapZone splits the surface into thirds', () => {
  const r = { left: 100, width: 300 };
  assert.equal(tapZone(120, r), 'tapLeft');
  assert.equal(tapZone(250, r), null);
  assert.equal(tapZone(390, r), 'tapRight');
  assert.equal(tapZone(10, null), null);
});

test('touch settings: defaults and normalisation', () => {
  assert.equal(DEFAULT_TOUCH.gestures.swipeLeft.action, 'next');
  assert.equal(DEFAULT_TOUCH.gestures.twoFingerTap.action, 'blackout');
  assert.equal(DEFAULT_TOUCH.gestures.longPress.action, 'hold');
  assert.equal(DEFAULT_TOUCH.gestures.swipeDown.action, 'freeze');
  assert.equal(DEFAULT_TOUCH.gestures.doubleTap.action, 'fullscreen');
  assert.equal(DEFAULT_TOUCH.gestures.tapRight.on, false, 'tap zones are optional (off)');
  for (const g of Object.keys(GESTURES)) assert.ok(DEFAULT_TOUCH.gestures[g], g);
  const n = normalizeTouch({ gestures: { swipeLeft: { on: false, action: 'prev' }, longPress: { action: 'take' }, bogus: { on: true } }, bar: 'on' });
  assert.deepEqual(n.gestures.swipeLeft, { on: false, action: 'prev' });
  assert.equal(n.gestures.longPress.action, 'hold', 'unknown action keeps the default');
  assert.equal(n.bar, 'on');
  assert.equal(normalizeTouch({ bar: 'sometimes' }).bar, 'auto');
  assert.equal(normalizeTouch(null).gestures.swipeRight.action, 'prev');
  assert.ok(!('take' in TOUCH_ACTIONS));
});

test('messages: mine, unread, labels', () => {
  const me = { socketId: 'S1', ids: new Set(['m2']) };
  const list = [
    { id: 'm1', text: 'hi', at: 100, from: { id: 'C1', role: 'crew', name: 'Ana' }, to: 'presenter' },
    { id: 'm2', text: 'ok', at: 200, from: { id: 'OLD', role: 'presenter', name: 'Presenter' }, to: 'crew' },
    { id: 'm3', text: 'yo', at: 300, from: { id: 'S1', role: 'presenter', name: 'Presenter' }, to: 'all' },
    { id: 'm4', text: 'go', at: 400, from: { id: 'C2', role: 'crew', name: '' }, to: 'all' },
  ];
  assert.equal(isMine(list[0], me), false);
  assert.equal(isMine(list[1], me), true);
  assert.equal(isMine(list[2], me), true);
  assert.equal(unreadCount(list, me, 0), 2);
  assert.equal(unreadCount(list, me, 100), 1);
  assert.equal(fromLabel(list[0], me), 'Ana (crew)');
  assert.equal(fromLabel(list[2], me), 'You');
  assert.equal(fromLabel(list[3], me), 'Crew');
  const presence = [{ id: 'C1', role: 'editor', access: 'crew', name: 'Ana' }];
  assert.equal(toLabel('all'), 'Everyone');
  assert.equal(toLabel('crew'), 'Crew');
  assert.equal(toLabel('C1', presence), 'Ana');
  assert.equal(toLabel('S1', presence, 'S1'), 'You');
  assert.equal(toLabel('ZZ', presence), 'Direct');
});

test('recipientOptions: everyone, crew, each crew member; skips self and screens', () => {
  const presence = [
    { id: 'S1', role: 'presenter', access: 'presenter', name: 'Presenter' },
    { id: 'C1', role: 'editor', access: 'crew', name: 'Ana' },
    { id: 'C2', role: 'editor', access: 'crew', name: 'Ana' },
    { id: 'P2', role: 'presenter', access: 'presenter', name: 'Presenter' },
    { id: 'L1', role: 'live', access: 'crew', name: 'Projector' },
    { id: 'V1', role: 'view', access: 'public', name: 'Crew monitor' },
  ];
  const o = recipientOptions(presence, 'S1');
  assert.deepEqual(o.map((x) => x.value), ['all', 'crew', 'C1', 'C2', 'P2']);
  assert.match(o[3].label, /Ana #2/);
  assert.deepEqual(recipientOptions(presence, 'S1', { addressed: false }).map((x) => x.value), ['crew']);
});

test('legacyMessage and sameAlert', () => {
  const m = legacyMessage({ text: 'Mic', at: 5, by: 'crew' }, 'crew');
  assert.deepEqual(m, { id: 's5', text: 'Mic', at: 5, from: { id: null, role: 'crew', name: 'Crew' }, to: 'presenter' });
  assert.equal(sameAlert({ text: 'a', at: 1000 }, 'a', 2000), true);
  assert.equal(sameAlert({ text: 'a', at: 1000 }, 'a', 9000), false);
  assert.equal(sameAlert({ text: 'a', at: 1000 }, 'b', 1100), false);
  assert.equal(sameAlert(null, 'a'), false);
});

test('stepNotesView: per-step notes with fallback', () => {
  const anim = { animations: [{ trigger: 'click' }] };
  const slide = { notes: 'Whole', notesMode: 'steps', stepNotes: ['Intro', '', 'Third'], elements: [anim, anim] };
  assert.deepEqual(stepNotesView(slide, 0), { steps: true, step: 0, total: 2, text: 'Intro', slideNotes: 'Whole', fallback: false });
  assert.equal(stepNotesView(slide, 1).text, 'Whole');
  assert.equal(stepNotesView(slide, 1).fallback, true);
  assert.equal(stepNotesView(slide, 2).text, 'Third');
  assert.equal(stepNotesView(slide, 9).step, 2, 'clamped to the last step');
  assert.equal(stepNotesView({ notes: 'N', notesMode: 'slide', stepNotes: ['x'] }, 0).steps, false);
  assert.equal(stepNotesView({ notes: 'N', notesMode: 'steps', stepNotes: null }, 0).text, 'N');
  assert.equal(plainText('<b>Hi</b><br>there &amp; you'), 'Hi there & you');
});

test('byName accepts a string or a sender object', async () => {
  const { byName } = await import('../public/js/screens/messages.js');
  assert.equal(byName('crew'), 'crew');
  assert.equal(byName({ id: 'x', role: 'crew', name: 'Ana' }), 'Ana');
  assert.equal(byName({ id: 'x', role: 'crew', name: '' }), 'crew');
  assert.equal(byName(null), 'crew');
});
