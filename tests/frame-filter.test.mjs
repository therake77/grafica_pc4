import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLevels } from '../static/js/frame-filter.js';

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
