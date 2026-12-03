import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMeters, posterDistanceM, recommendedViewDistanceM } from '../static/js/framing.js';

const stop = (overrides = {}) => ({
  posterWidthM: 0.297,
  posterAspect: 1,
  posterBottomHeightM: 1.0,
  model: { heightM: 1.6, position: [0.45, 0, 0.05] },
  ...overrides,
});

test('recommended distance is driven by the feet when the poster is above mid-height', () => {
  const d = recommendedViewDistanceM(stop());
  // centre at ~1.15 m, feet need 1.25 m below centre -> ~1.92 m with a 33° half FOV.
  assert.ok(d > 1.85 && d < 2.0, String(d));
});

test('a larger poster hung at the same bottom edge needs a slightly larger distance', () => {
  const a3 = recommendedViewDistanceM(stop());
  const a1 = recommendedViewDistanceM(stop({ posterWidthM: 0.594 }));
  assert.ok(a1 > a3);
});

test('a lower poster shortens the distance', () => {
  const high = recommendedViewDistanceM(stop());
  const low = recommendedViewDistanceM(stop({ posterBottomHeightM: 0.7 }));
  assert.ok(low < high);
});

test('the head limits the distance when the poster is low', () => {
  const d = recommendedViewDistanceM(stop({ posterBottomHeightM: 0, posterWidthM: 0.2 }));
  const expected = (1.6 - 0.1 + 0.1) / Math.tan((33 * Math.PI) / 180);
  assert.ok(Math.abs(d - expected) < 1e-9);
});

test('no floor reference means no recommendation', () => {
  assert.equal(recommendedViewDistanceM(stop({ posterBottomHeightM: undefined })), null);
});

test('posterDistanceM converts world units to meters', () => {
  assert.equal(posterDistanceM({ x: 0, y: 3, z: 4 }, 2.5), 2);
  assert.equal(posterDistanceM({ x: 1, y: 0, z: 0 }, 0), null);
});

test('formatMeters uses a decimal comma', () => {
  assert.equal(formatMeters(1.94), '1,9 m');
});
