import test from 'node:test';
import assert from 'node:assert/strict';
import { createSoundSwitch, MUTED_KEY } from '../static/js/sound.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
}

function fakeButton() {
  const attrs = {};
  let onClick = null;
  return {
    attrs,
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (type, fn) => { onClick = fn; },
    click: () => onClick(),
  };
}

test('muting silences every tracked sound, including ones added later', () => {
  const sound = createSoundSwitch();
  const voice = { muted: false };
  sound.track(voice);
  sound.setMuted(true);
  assert.equal(voice.muted, true);
  const clip = sound.track({ muted: false }); // a dialog clip created while muted
  assert.equal(clip.muted, true);
  sound.setMuted(false);
  assert.equal(voice.muted, false);
  assert.equal(clip.muted, false);
});

test('the choice is remembered between visits', () => {
  const storage = memoryStorage();
  createSoundSwitch({ storage }).setMuted(true);
  assert.equal(storage.data[MUTED_KEY], '1');
  const next = createSoundSwitch({ storage });
  assert.equal(next.isMuted(), true);
  assert.equal(next.track({ muted: false }).muted, true);
});

test('blocked storage starts with sound and never throws', () => {
  const storage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const sound = createSoundSwitch({ storage });
  assert.equal(sound.isMuted(), false);
  sound.setMuted(true);
  assert.equal(sound.isMuted(), true);
});

test('the button toggles the switch and reflects it for screen readers', () => {
  const button = fakeButton();
  const sound = createSoundSwitch({ button });
  assert.equal(button.attrs['aria-pressed'], 'false');
  assert.equal(button.attrs['aria-label'], 'Silenciar');
  button.click();
  assert.equal(sound.isMuted(), true);
  assert.equal(button.attrs['aria-pressed'], 'true');
  assert.equal(button.attrs['aria-label'], 'Activar sonido');
});

test('subscribers hear real changes only', () => {
  const sound = createSoundSwitch();
  const seen = [];
  sound.subscribe((m) => seen.push(m));
  sound.setMuted(true);
  sound.setMuted(true);
  sound.toggle();
  assert.deepEqual(seen, [true, false]);
});
