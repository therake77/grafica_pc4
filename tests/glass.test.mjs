import test from 'node:test';
import assert from 'node:assert/strict';
import { glassAlpha, createGlassTuner, GLASS_MIN, GLASS_MAX } from '../static/js/glass.js';

test('dark scenes get the lightest glass, bright walls the densest', () => {
  assert.equal(glassAlpha(0), GLASS_MIN);
  assert.equal(glassAlpha(0.25), GLASS_MIN);
  assert.equal(glassAlpha(0.75), GLASS_MAX);
  assert.equal(glassAlpha(1), GLASS_MAX);
});

test('mid scenes interpolate linearly', () => {
  assert.equal(glassAlpha(0.5), 0.54);
  assert.ok(glassAlpha(0.4) < glassAlpha(0.6));
});

test('missing stats fall back to the readable dense glass', () => {
  assert.equal(glassAlpha(undefined), GLASS_MAX);
  assert.equal(glassAlpha(NaN), GLASS_MAX);
});

test('the tuner writes --glass-a only when the alpha really changes', () => {
  const writes = [];
  const root = { style: { setProperty: (k, v) => writes.push([k, v]) } };
  const tuner = createGlassTuner(root);
  assert.equal(tuner.update(0.5), true);
  assert.equal(tuner.update(0.505), false);
  assert.equal(tuner.update(0.9), true);
  assert.deepEqual(writes, [['--glass-a', '0.54'], ['--glass-a', '0.72']]);
  assert.equal(tuner.value(), 0.72);
});
