import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLevels,
  computeUvRect,
  normalizeFilterOptions,
  remapCropTransform,
} from '../static/js/frame-filter.js';

test('normal scene keeps gain near 1 and low clipping', () => {
  const lumas = new Uint8Array(1000);
  for (let i = 0; i < lumas.length; i++) {
    lumas[i] = Math.round((i / (lumas.length - 1)) * 230) + 10;
  }
  const s = computeLevels(lumas);
  assert.ok(s.gain >= 1 && s.gain <= 1.2, `expected gain ~1, got ${s.gain}`);
  assert.ok(s.clipped < 0.05, `expected low clipping, got ${s.clipped}`);
  assert.ok(s.mean > 0.3 && s.mean < 0.7);
});

test('dark scene boosts gain above 2', () => {
  const lumas = new Uint8Array(1000);
  for (let i = 0; i < lumas.length; i++) {
    lumas[i] = Math.round((i / (lumas.length - 1)) * 18) + 2;
  }
  const s = computeLevels(lumas);
  assert.ok(s.gain > 2, `expected gain > 2, got ${s.gain}`);
  assert.ok(s.mean < 0.1);
});

test('saturated scene reports high clipped fraction and leaves gain at 1', () => {
  const lumas = new Uint8Array(1000);
  for (let i = 0; i < lumas.length; i++) {
    lumas[i] = i < 995 ? 255 : 40;
  }
  const s = computeLevels(lumas);
  assert.ok(s.clipped >= 0.9, `expected high clipped, got ${s.clipped}`);
  assert.equal(s.lo, 0);
  assert.equal(s.gain, 1);
});

test('computeUvRect alternates full frame on even passes and central crop on odd passes', () => {
  const even = computeUvRect(true, 0, false, 0.5);
  assert.deepEqual(even, { ox: 0, oy: 0, sx: 1, sy: 1, cropped: false });

  const odd = computeUvRect(true, 1, false, 0.5);
  assert.deepEqual(odd, { ox: 0.25, oy: 0.25, sx: 0.5, sy: 0.5, cropped: true });

  const tracking = computeUvRect(true, 1, true, 0.5);
  assert.deepEqual(tracking, { ox: 0, oy: 0, sx: 1, sy: 1, cropped: false });

  const disabled = computeUvRect(false, 1, false, 0.5);
  assert.deepEqual(disabled, { ox: 0, oy: 0, sx: 1, sy: 1, cropped: false });
});

test('remapCropTransform scales translation depth inversely to crop ratio without mutating input', () => {
  const m = [
    [1, 0, 0, 12],
    [0, 1, 0, -8],
    [0, 0, 1, 300],
  ];
  const remapped = remapCropTransform(m, 0.5);
  assert.equal(remapped[2][3], 600);
  assert.equal(remapped[0][3], 12);
  assert.equal(remapped[1][3], -8);
  assert.equal(m[2][3], 300);
  assert.equal(remapCropTransform(null, 0.5), null);
});

test('normalizeFilterOptions clamps shader parameters and sets safe defaults', () => {
  const def = normalizeFilterOptions();
  assert.equal(def.dualPass, false);
  assert.equal(def.cropRatio, 0.5);
  assert.equal(def.unsharp, 0);
  assert.equal(def.gamma, 1);
  assert.equal(def.contrast, 1);

  const custom = normalizeFilterOptions({
    dualPass: true,
    cropRatio: 0.5,
    unsharp: 0.8,
    gamma: 1.15,
    contrast: 1.25,
  });
  assert.equal(custom.dualPass, true);
  assert.equal(custom.unsharp, 0.8);
  assert.equal(custom.gamma, 1.15);
  assert.equal(custom.contrast, 1.25);
});
