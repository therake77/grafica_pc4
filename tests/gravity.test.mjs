import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceToScreen, upInDevice } from '../static/js/gravity.js';

const near = (actual, expected) =>
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${actual} != ${expected}`));

test('upright portrait: up is the top of the screen', () => {
  near(upInDevice(90, 0), [0, 1, 0]);
});

test('flat on a table, screen up: up comes out of the screen', () => {
  near(upInDevice(0, 0), [0, 0, 1]);
});

test('screen tilted back towards the sky: up leans out of the screen (camera points down)', () => {
  const [, y, z] = upInDevice(70, 0);
  assert.ok(y > 0.9 && z > 0.3);
});

test('rolled to the right (gamma > 0): up leans to the screen left', () => {
  const [x] = upInDevice(90 - 1e-9, 30); // beta just below 90 to keep cos(beta) > 0
  assert.ok(x <= 0);
  const [x2] = upInDevice(60, 30);
  assert.ok(x2 < 0);
});

test('up is always a unit vector', () => {
  for (const [b, g] of [[10, 20], [45, -60], [120, 15], [-30, 80]]) {
    assert.ok(Math.abs(Math.hypot(...upInDevice(b, g)) - 1) < 1e-9);
  }
});

test('landscape (screen angle 90): device top points to the screen left', () => {
  near(deviceToScreen([0, 1, 0], 90), [-1, 0, 0]);
  near(deviceToScreen([1, 0, 0], 90), [0, 1, 0]);
  near(deviceToScreen([0.2, 0.3, 0.9], 0), [0.2, 0.3, 0.9]);
});
