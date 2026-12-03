import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameThrottle, createPoseStabilizer } from '../static/js/pose-stabilizer.js';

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
