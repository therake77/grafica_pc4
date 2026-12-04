import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraQuaternion, createOrientationHistory, deviceToScreen, quatMultiply, upInDevice } from '../static/js/gravity.js';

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

// Rotate a vector by a quaternion [x, y, z, w].
const rotate = ([x, y, z, w], v) => {
  const p = quatMultiply(quatMultiply([x, y, z, w], [...v, 0]), [-x, -y, -z, w]);
  return p.slice(0, 3);
};

test('camera orientation: upright portrait looking ahead is the identity', () => {
  near(rotate(cameraQuaternion(0, 90, 0), [0, 0, -1]), [0, 0, -1]);
  near(rotate(cameraQuaternion(0, 90, 0), [0, 1, 0]), [0, 1, 0]);
});

test('camera orientation: turning left (alpha +90) looks along world -x, up stays up', () => {
  near(rotate(cameraQuaternion(90, 90, 0), [0, 0, -1]), [-1, 0, 0]);
  near(rotate(cameraQuaternion(90, 90, 0), [0, 1, 0]), [0, 1, 0]);
});

test('camera orientation: tilting the phone back (beta 120) looks up', () => {
  const [, y] = rotate(cameraQuaternion(0, 120, 0), [0, 0, -1]);
  assert.ok(Math.abs(y - Math.sin(30 * Math.PI / 180)) < 1e-9);
});

test('camera orientation: its "up" agrees with the gravity vector used for the upright fix', () => {
  for (const [a, b, g] of [[10, 70, 20], [200, 95, -15], [-40, 60, 30]]) {
    const q = cameraQuaternion(a, b, g);
    const upCam = rotate([-q[0], -q[1], -q[2], q[3]], [0, 1, 0]); // world up seen from the camera
    near(upCam, upInDevice(b, g));
  }
});

test('camera orientation: landscape screen rolls the camera about its view axis', () => {
  // Phone upright, screen at angle 90: the device's top is the screen's left, so the screen's up is
  // the device's right side, which points along world +x.
  near(rotate(cameraQuaternion(0, 90, 0, 90), [0, 1, 0]), [1, 0, 0]);
});

test('orientation history interpolates between samples and clamps outside them', () => {
  const h = createOrientationHistory();
  assert.equal(h.at(0), null);
  h.push(100, cameraQuaternion(0, 90, 0));
  h.push(200, cameraQuaternion(20, 90, 0));
  near(rotate(h.at(150), [0, 0, -1]), rotate(cameraQuaternion(10, 90, 0), [0, 0, -1]));
  near(h.at(50), h.at(100));
  near(h.at(999), cameraQuaternion(20, 90, 0));
});
