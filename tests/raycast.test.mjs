import test from 'node:test';
import assert from 'node:assert/strict';
import { isTap, toNdc } from '../static/js/raycast.js';

// A canvas wider than the screen, shifted left, as MindAR lays it out.
const rect = { left: -100, top: 0, width: 600, height: 800 };

test('the canvas centre is (0, 0)', () => {
  assert.deepEqual(toNdc(200, 400, rect), { x: 0, y: 0 });
});

test('corners map to -1..1 with y pointing up', () => {
  assert.deepEqual(toNdc(-100, 0, rect), { x: -1, y: 1 });
  assert.deepEqual(toNdc(500, 800, rect), { x: 1, y: -1 });
});

test('small movements are taps, drags are not', () => {
  assert.equal(isTap({ x: 0, y: 0 }, { x: 6, y: 8 }), true);
  assert.equal(isTap({ x: 0, y: 0 }, { x: 40, y: 0 }), false);
});
