import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holderPosition, wallRootTransform } from '../static/js/wall-layout.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const stop = (over = {}) => ({
  posterWidthM: 0.3,
  posterAspect: 1,
  posterBottomHeightM: 1.0,
  model: { position: [0.45, 0, 0.05] },
  ...over,
});

test('full-poster root: 1 anchor unit = poster width, no offset', () => {
  const t = wallRootTransform(stop());
  close(t.scale, 1 / 0.3);
  close(t.x, 0);
  close(t.y, 0);
});

test('sub-region root points back to the whole poster centre', () => {
  // Left 60% of the poster: its centre is 0.2 widths left of the poster centre.
  const t = wallRootTransform(stop(), [0, 0, 0.6, 1]);
  close(t.scale, 1 / (0.3 * 0.6));
  close(t.x * 0.3 * 0.6, 0.2 * 0.3); // in meters: poster centre is 6 cm to the region's right
  close(t.y, 0);
});

test('a wider print shrinks the anchor→meter scale proportionally', () => {
  close(wallRootTransform(stop({ posterWidthM: 0.6 })).scale * 2, wallRootTransform(stop()).scale);
});

test('feet stand on the floor below the poster centre', () => {
  const [x, y, z] = holderPosition(stop());
  close(x, 0.45);
  close(y, -(1.0 + 0.15));
  close(z, 0.05);
});

test('without posterBottomHeightM, y is measured from the poster centre', () => {
  const [, y] = holderPosition(stop({ posterBottomHeightM: undefined, model: { position: [0, -0.2, 0] } }));
  close(y, -0.2);
});

test('the poster aspect sets how far the centre is above the bottom edge', () => {
  const [, y] = holderPosition(stop({ posterAspect: 1.5 }));
  close(y, -(1.0 + 0.225));
});
