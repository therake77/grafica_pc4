import test from 'node:test';
import assert from 'node:assert/strict';
import { canEnterFullscreen, createFullscreenControl, enterFullscreen } from '../static/js/fullscreen.js';

function fakeDoc({ enabled = true, active = null, request } = {}) {
  const calls = [];
  const el = {};
  if (request !== null) {
    el.requestFullscreen = async (opts) => {
      calls.push(opts);
      if (request === 'reject') throw new Error('denied');
    };
  }
  return { doc: { fullscreenEnabled: enabled, fullscreenElement: active, documentElement: el }, calls };
}

/** A document whose full-screen state and events behave like a browser's. */
function liveDoc({ refuse = false } = {}) {
  const listeners = {};
  const doc = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    requests: 0,
    addEventListener(type, fn) {
      (listeners[type] ??= []).push(fn);
    },
    dispatch(type, event = {}) {
      (listeners[type] ?? []).forEach((fn) => fn(event));
    },
    async exitFullscreen() {
      doc.leave();
    },
    leave() {
      doc.fullscreenElement = null;
      doc.dispatch('fullscreenchange');
    },
  };
  doc.documentElement = {
    async requestFullscreen() {
      doc.requests += 1;
      if (refuse) throw new Error('denied');
      doc.fullscreenElement = doc.documentElement;
      doc.dispatch('fullscreenchange');
    },
  };
  return doc;
}

function fakeButton() {
  const attrs = {};
  const clicks = [];
  return {
    hidden: true,
    attrs,
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (type, fn) => clicks.push(fn),
    contains: (node) => node === 'button',
    click: () => clicks.forEach((fn) => fn()),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('full-screen is requested with the navigation UI hidden, then portrait is locked', async () => {
  const { doc, calls } = fakeDoc();
  const locks = [];
  const screen = { orientation: { lock: async (o) => locks.push(o) } };
  assert.equal(await enterFullscreen(doc, screen), true);
  assert.deepEqual(calls, [{ navigationUI: 'hide' }]);
  assert.deepEqual(locks, ['portrait']);
});

test('unsupported, disabled or already full-screen pages are left alone', async () => {
  assert.equal(canEnterFullscreen(fakeDoc({ request: null }).doc), false);
  assert.equal(canEnterFullscreen(fakeDoc({ enabled: false }).doc), false);
  assert.equal(canEnterFullscreen(fakeDoc({ active: {} }).doc), false);
  assert.equal(await enterFullscreen(fakeDoc({ enabled: false }).doc, {}), false);
});

test('a refused request or orientation lock never throws', async () => {
  assert.equal(await enterFullscreen(fakeDoc({ request: 'reject' }).doc, {}), false);
  const screen = { orientation: { lock: async () => { throw new Error('not allowed'); } } };
  assert.equal(await enterFullscreen(fakeDoc().doc, screen), true);
});

test('the webkit-prefixed API is used when the standard one is missing', async () => {
  let called = false;
  const doc = {
    webkitFullscreenEnabled: true,
    webkitFullscreenElement: null,
    documentElement: { webkitRequestFullscreen: () => { called = true; } },
  };
  assert.equal(await enterFullscreen(doc, undefined), true);
  assert.equal(called, true);
});

test('losing full-screen while the camera starts is undone by the next tap', async () => {
  const doc = liveDoc();
  const fs = createFullscreenControl(doc, undefined, fakeButton());
  await fs.begin();
  doc.leave(); // the camera permission prompt
  assert.equal(fs.isRearmed(), true);
  fs.cameraReady();
  doc.dispatch('click', { target: 'canvas' });
  await tick();
  assert.equal(doc.fullscreenElement, doc.documentElement);
  assert.equal(fs.isRearmed(), false);
  doc.dispatch('touchend', { target: 'canvas' }); // consumed: no second request
  assert.equal(doc.requests, 2);
});

test('a refused request at "Comenzar" is retried on the next tap', async () => {
  const doc = liveDoc({ refuse: true });
  const fs = createFullscreenControl(doc, undefined, fakeButton());
  assert.equal(await fs.begin(), false);
  assert.equal(fs.isRearmed(), true);
});

test('leaving full-screen after the camera runs is respected', async () => {
  const doc = liveDoc();
  const fs = createFullscreenControl(doc, undefined, fakeButton());
  await fs.begin();
  fs.cameraReady();
  doc.leave(); // back gesture
  assert.equal(fs.isRearmed(), false);
  doc.dispatch('click', { target: 'canvas' });
  assert.equal(doc.requests, 1);
});

test('the header button toggles full-screen and reflects the state', async () => {
  const doc = liveDoc();
  const button = fakeButton();
  createFullscreenControl(doc, undefined, button);
  assert.equal(button.hidden, false);
  assert.equal(button.attrs['aria-pressed'], 'false');
  button.click();
  await tick();
  assert.equal(button.attrs['aria-pressed'], 'true');
  assert.equal(button.attrs['aria-label'], 'Salir de pantalla completa');
  button.click();
  await tick();
  assert.equal(doc.fullscreenElement, null);
  assert.equal(button.attrs['aria-pressed'], 'false');
});

test('the button stays hidden where full-screen is not supported (iPhone Safari)', () => {
  const button = fakeButton();
  createFullscreenControl({ addEventListener() {}, documentElement: {} }, undefined, button);
  assert.equal(button.hidden, true);
});
