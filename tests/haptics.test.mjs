import test from 'node:test';
import assert from 'node:assert/strict';
import { createDetectionHaptics, DETECT_PATTERN, REARM_MS } from '../static/js/haptics.js';

function setup() {
  const calls = [];
  const haptics = createDetectionHaptics((p) => calls.push(p));
  return { haptics, calls };
}

test('the first detection vibrates with the double-tap pattern', () => {
  const { haptics, calls } = setup();
  assert.equal(haptics.found('acecom', 0), true);
  assert.deepEqual(calls, [DETECT_PATTERN]);
});

test('tracking flicker on the same poster does not vibrate again', () => {
  const { haptics, calls } = setup();
  haptics.found('acecom', 0);
  haptics.lost(1000);
  assert.equal(haptics.found('acecom', 1000 + REARM_MS - 1), false);
  assert.equal(haptics.found('acecom', 5000), false); // found again while still in view
  assert.equal(calls.length, 1);
});

test('the same poster vibrates again after being away long enough', () => {
  const { haptics, calls } = setup();
  haptics.found('acecom', 0);
  haptics.lost(1000);
  assert.equal(haptics.found('acecom', 1000 + REARM_MS), true);
  assert.equal(calls.length, 2);
});

test('a different poster vibrates right away', () => {
  const { haptics, calls } = setup();
  haptics.found('acecom', 0);
  haptics.lost(100);
  assert.equal(haptics.found('geft', 200), true);
  assert.equal(calls.length, 2);
});

test('missing or failing Vibration API never throws', () => {
  assert.equal(createDetectionHaptics(undefined).found('acecom', 0), false);
  const failing = createDetectionHaptics(() => { throw new Error('blocked'); });
  assert.equal(failing.found('acecom', 0), false);
});
