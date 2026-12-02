import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toNorm, constrainEnd, hitItem, eraseAt, createStore, clampSize, arrowHead, segDist } from '../public/js/screens/annotate.js';

const box = { w: 1000, h: 500 };

test('toNorm clamps into the box', () => {
  assert.deepEqual(toNorm(150, 60, { left: 100, top: 10, width: 100, height: 100 }), [0.5, 0.5]);
  assert.deepEqual(toNorm(0, 999, { left: 100, top: 10, width: 100, height: 100 }), [0, 1]);
});

test('constrainEnd snaps lines to 45° and shapes to squares in pixel space', () => {
  const e = constrainEnd('line', [0.1, 0.1], [0.5, 0.15], box);
  assert.ok(Math.abs(e[1] - 0.1) < 1e-9, 'near-horizontal snaps flat');
  const sq = constrainEnd('rect', [0.1, 0.1], [0.4, 0.2], box); // 300px x 50px -> 300 x 300
  assert.ok(Math.abs((sq[0] - 0.1) * box.w - (sq[1] - 0.1) * box.h) < 1e-6);
});

test('hit testing and erasing', () => {
  const pen = { tool: 'pen', color: '#fff', size: 4, pts: [[0.1, 0.1, 0.5], [0.5, 0.1, 0.5]] };
  const rect = { tool: 'rect', color: '#fff', size: 4, a: [0.6, 0.6], b: [0.9, 0.9] };
  assert.equal(hitItem(pen, [0.3, 0.1], 6, box), true);
  assert.equal(hitItem(pen, [0.3, 0.5], 6, box), false);
  assert.equal(hitItem(rect, [0.75, 0.75], 6, box), false, 'inside a rectangle is not on its outline');
  assert.equal(hitItem(rect, [0.6, 0.75], 6, box), true);
  const items = [pen, rect];
  assert.equal(eraseAt(items, [0.3, 0.9], 6, box), items, 'no hit keeps the same array');
  assert.deepEqual(eraseAt(items, [0.3, 0.1], 6, box), [rect]);
});

test('store: per-key pages, undo, redo, clear', () => {
  const s = createStore();
  s.setKey('a'); s.add({ n: 1 }); s.add({ n: 2 });
  s.setKey('b'); assert.equal(s.items.length, 0);
  s.setKey('a'); assert.equal(s.items.length, 2);
  assert.ok(s.undo()); assert.equal(s.items.length, 1); assert.ok(s.canRedo());
  assert.ok(s.redo()); assert.equal(s.items.length, 2);
  s.undo(); s.add({ n: 3 }); assert.equal(s.canRedo(), false, 'a new mark drops the redo stack');
  assert.ok(s.clear()); assert.equal(s.clear(), false);
});

test('helpers', () => {
  assert.equal(clampSize(0), 4); assert.equal(clampSize(500), 48); assert.equal(clampSize('7'), 7);
  assert.equal(arrowHead([0, 0], [100, 0], 4).length, 2);
  assert.equal(segDist([5, 5], [0, 0], [10, 0]), 5);
});
