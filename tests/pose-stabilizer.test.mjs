import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameThrottle, createOneEuroPoseFilter, createPoseStabilizer } from '../static/js/pose-stabilizer.js';

const quatY = (rad) => ({ x: 0, y: Math.sin(rad / 2), z: 0, w: Math.cos(rad / 2) });

test('pose stabilizer snaps on first frame and freezes sub-deadzone jitter', () => {
  const stab = createPoseStabilizer({
    posDeadzoneM: 0.004,
    rotDeadzoneRad: (1 * Math.PI) / 180,
    scaleDeadzoneRel: 0.015,
    lerpAlpha: 0.2,
    slerpAlpha: 0.2,
  });

  const basePos = { x: 0, y: 0, z: -1000 };
  const baseQuat = quatY(0);
  const baseScale = { x: 500, y: 500, z: 500 };

  const first = stab.update(basePos, baseQuat, baseScale, 1 / 30);
  assert.equal(first.position.x, 0);
  assert.equal(first.position.z, -1000);
  assert.equal(first.changed, true);

  const noisyPos = { x: 1.0, y: -0.8, z: -1000.6 };
  const noisyQuat = quatY((0.4 * Math.PI) / 180);
  const noisyScale = { x: 503, y: 503, z: 503 };

  const frozen = stab.update(noisyPos, noisyQuat, noisyScale, 1 / 30);
  assert.equal(frozen.position.x, 0);
  assert.equal(frozen.position.y, 0);
  assert.equal(frozen.position.z, -1000);
  assert.equal(frozen.quaternion.y, 0);
  assert.equal(frozen.changed, false);
});

test('pose stabilizer smoothly converges when movement exceeds deadzone', () => {
  const stab = createPoseStabilizer({
    posDeadzoneM: 0.004,
    rotDeadzoneRad: (1 * Math.PI) / 180,
    scaleDeadzoneRel: 0.015,
    lerpAlpha: 0.25,
    slerpAlpha: 0.25,
  });

  const s = { x: 500, y: 500, z: 500 };
  stab.update({ x: 0, y: 0, z: -1000 }, quatY(0), s, 1 / 30);

  const targetPos = { x: 50, y: 0, z: -1000 };
  const targetQuat = quatY((10 * Math.PI) / 180);

  const step1 = stab.update(targetPos, targetQuat, s, 1 / 30);
  assert.ok(step1.position.x > 5 && step1.position.x < 30, `expected smooth step, got ${step1.position.x}`);
  assert.equal(step1.changed, true);

  let cur = step1;
  for (let i = 0; i < 20; i++) {
    cur = stab.update(targetPos, targetQuat, s, 1 / 30);
  }
  assert.ok(Math.abs(cur.position.x - 50) < 0.5, `expected convergence near 50, got ${cur.position.x}`);
  assert.ok(Math.abs(cur.quaternion.y - targetQuat.y) < 0.005);
});

test('createFrameThrottle enforces target FPS interval', () => {
  const throttle = createFrameThrottle(30);
  assert.equal(throttle.shouldRun(0), true);
  assert.equal(throttle.shouldRun(16), false);
  assert.equal(throttle.shouldRun(32), false);
  assert.equal(throttle.shouldRun(34), true);
  assert.equal(throttle.shouldRun(50), false);
  assert.equal(throttle.shouldRun(68), true);
  throttle.reset();
  assert.equal(throttle.shouldRun(69), true);
});

test('pose stabilizer ignores degenerate poses instead of getting stuck on NaN', () => {
  const stab = createPoseStabilizer({
    posDeadzoneM: 0.004,
    rotDeadzoneRad: (1 * Math.PI) / 180,
    scaleDeadzoneRel: 0.015,
    lerpAlpha: 0.2,
    slerpAlpha: 0.2,
  });
  const nanQuat = { x: NaN, y: NaN, z: NaN, w: NaN };
  const zero = { x: 0, y: 0, z: 0 };

  // Before any good pose: not stored, so the first good pose still snaps.
  stab.update(zero, nanQuat, zero, 1 / 30);
  const good = stab.update({ x: 0, y: 0, z: -1000 }, quatY(0.3), { x: 500, y: 500, z: 500 }, 1 / 30);
  assert.equal(good.position.z, -1000);
  assert.ok(Math.abs(good.quaternion.y - Math.sin(0.15)) < 1e-9);

  // After a good pose: a degenerate frame keeps the last good pose, and later frames stay finite.
  const kept = stab.update(zero, nanQuat, zero, 1 / 30);
  assert.equal(kept.position.z, -1000);
  assert.equal(kept.scale.x, 500);
  const after = stab.update({ x: 10, y: 0, z: -1000 }, quatY(0.3), { x: 500, y: 500, z: 500 }, 1 / 30);
  assert.ok(Object.values(after.quaternion).every(Number.isFinite));
  assert.ok(Object.values(after.position).every(Number.isFinite));
});

// Deterministic noise for the filter simulations.
const noise = (seed) => {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const u = s / 4294967296;
    s = (s * 1664525 + 1013904223) % 4294967296;
    const v = s / 4294967296;
    return Math.sqrt(-2 * Math.log(u + 1e-12)) * Math.cos(2 * Math.PI * v); // standard normal
  };
};
const UNITS_PER_M = 500;
const SCALE = { x: UNITS_PER_M, y: UNITS_PER_M, z: UNITS_PER_M };
const quatX = (rad) => ({ x: Math.sin(rad / 2), y: 0, z: 0, w: Math.cos(rad / 2) });
const angleBetween = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)));

test('one euro pose filter: a still poster with tracking noise comes out much steadier', () => {
  const f = createOneEuroPoseFilter();
  const rnd = noise(7);
  const noiseM = 0.01;
  const noiseRad = (1.5 * Math.PI) / 180;
  let posErr = 0;
  let rotErr = 0;
  let n = 0;
  for (let i = 0; i < 15 * 10; i++) {
    const out = f.update(
      { x: rnd() * noiseM * UNITS_PER_M, y: rnd() * noiseM * UNITS_PER_M, z: -2 * UNITS_PER_M + rnd() * noiseM * UNITS_PER_M },
      quatX(rnd() * noiseRad),
      SCALE,
      i / 15,
    );
    if (i >= 30) {
      posErr += Math.hypot(out.position.x, out.position.y, out.position.z + 2 * UNITS_PER_M) ** 2 / UNITS_PER_M ** 2;
      rotErr += angleBetween(out.quaternion, quatX(0)) ** 2;
      n++;
    }
  }
  const posRms = Math.sqrt(posErr / n);
  const rotRms = Math.sqrt(rotErr / n);
  // Raw noise: ~1.7 cm (3 axes x 1 cm) and 1.5 degrees RMS.
  assert.ok(posRms < 0.008, `position jitter ${posRms} m`);
  assert.ok(rotRms < (0.6 * Math.PI) / 180, `rotation jitter ${(rotRms * 180) / Math.PI} deg`);
});

test('one euro pose filter: walking sideways at 0.5 m/s is followed within a few centimetres', () => {
  const f = createOneEuroPoseFilter();
  let lagM = 0;
  for (let i = 0; i < 15 * 3; i++) {
    const t = i / 15;
    const out = f.update({ x: 0.5 * t * UNITS_PER_M, y: 0, z: -2 * UNITS_PER_M }, quatX(0), SCALE, t);
    lagM = 0.5 * t - out.position.x / UNITS_PER_M;
  }
  assert.ok(lagM > 0 && lagM < 0.08, `lag ${lagM} m`);
});

test('one euro pose filter: settles on a new resting place', () => {
  const f = createOneEuroPoseFilter();
  f.update({ x: 0, y: 0, z: -1000 }, quatX(0), SCALE, 0);
  let out;
  for (let i = 1; i <= 30; i++) out = f.update({ x: 100, y: 0, z: -1000 }, quatX(0.2), SCALE, i / 15);
  assert.ok(Math.abs(out.position.x - 100) < 1);
  assert.ok(angleBetween(out.quaternion, quatX(0.2)) < 0.01);
});

test('one euro pose filter: accepts quaternions whose x/y/z/w are getters (three.js)', () => {
  class GetterQuat {
    constructor(x, y, z, w) { this._x = x; this._y = y; this._z = z; this._w = w; }
    get x() { return this._x; }
    get y() { return this._y; }
    get z() { return this._z; }
    get w() { return this._w; }
  }
  const f = createOneEuroPoseFilter();
  const q = quatX(0.1);
  f.update({ x: 0, y: 0, z: -1000 }, new GetterQuat(q.x, q.y, q.z, q.w), SCALE, 0);
  const out = f.update({ x: 0, y: 0, z: -1000 }, new GetterQuat(q.x, q.y, q.z, q.w), SCALE, 1 / 15);
  assert.ok(Object.values(out.quaternion).every(Number.isFinite));
  assert.ok(angleBetween(out.quaternion, q) < 1e-6);
});
