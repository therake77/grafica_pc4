import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_SCALE,
  MAX_SCALE,
  PITCH_LIMIT,
  createTransformState,
  computeFallbackPose,
  computeVideoCoverRect,
  createCaptureState,
} from '../static/js/capture.js';

test('transform state clamps scale within bounds and rounds to 2 decimals', () => {
  const t = createTransformState({ scale: 1.0 });
  assert.equal(t.zoomBy(0.1).scale, 1.1);
  assert.equal(t.zoomBy(5).scale, MAX_SCALE);
  assert.equal(t.zoomBy(-5).scale, MIN_SCALE);

  const custom = createTransformState({ scale: 0.01 });
  assert.equal(custom.get().scale, MIN_SCALE);
});

test('transform state accumulates yaw and clamps pitch', () => {
  const t = createTransformState();
  t.rotateBy(0.25, 0.3);
  assert.equal(t.get().yaw, 0.25);
  assert.equal(t.get().pitch, 0.3);

  t.rotateBy(-0.5, 5);
  assert.equal(t.get().yaw, -0.25);
  assert.equal(t.get().pitch, PITCH_LIMIT);

  t.rotateBy(0, -5);
  assert.equal(t.get().pitch, -PITCH_LIMIT);

  t.reset();
  assert.deepEqual(t.get(), { scale: 1.0, yaw: 0, pitch: 0 });
});

test('computeFallbackPose places model inside MindAR frustum at ~55% viewport height', () => {
  const pose = computeFallbackPose({
    cameraNear: 10,
    cameraFovDeg: 45,
    heightM: 1.6,
  });
  assert.ok(pose.distance >= 1000);
  assert.ok(pose.distance > 10 && pose.distance < 100000);
  assert.ok(Math.abs(pose.baseScale * 1.6 - pose.visibleHeight * 0.55) < 1e-6);
  assert.equal(pose.holderOffsetY, -0.8);

  const farNear = computeFallbackPose({
    cameraNear: 200,
    cameraFovDeg: 45,
    heightM: 1.6,
  });
  assert.equal(farNear.distance, 2000);
});

test('computeVideoCoverRect matches cover sizing for portrait and landscape containers', () => {
  const portrait = computeVideoCoverRect({
    videoWidth: 1280,
    videoHeight: 720,
    containerWidth: 375,
    containerHeight: 667,
  });
  assert.equal(portrait.height, 667);
  assert.ok(portrait.width > 375);
  assert.equal(portrait.top, 0);
  assert.ok(portrait.left < 0);

  const landscape = computeVideoCoverRect({
    videoWidth: 720,
    videoHeight: 1280,
    containerWidth: 1280,
    containerHeight: 720,
  });
  assert.equal(landscape.width, 1280);
  assert.ok(landscape.height > 720);
  assert.equal(landscape.left, 0);
  assert.ok(landscape.top < 0);
});

test('createCaptureState tracks tracked vs centered capture and blocks tracking callbacks', () => {
  const state = createCaptureState();
  assert.equal(state.isCaptured(), false);
  assert.equal(state.shouldIgnoreTrackingCallbacks(), false);

  const snap = state.capture({ tracked: true, regionIndex: 2 });
  assert.deepEqual(snap, { captured: true, mode: 'tracked', activeRegionIndex: 2 });
  assert.equal(state.isCaptured(), true);
  assert.equal(state.shouldIgnoreTrackingCallbacks(), true);
  assert.equal(state.capture({ tracked: false }), null);

  assert.equal(state.release(), true);
  assert.equal(state.isCaptured(), false);
  assert.equal(state.release(), false);

  const centered = state.capture({ tracked: false });
  assert.deepEqual(centered, { captured: true, mode: 'centered', activeRegionIndex: null });
});
