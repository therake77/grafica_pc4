import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaticVoiceTrigger, createStreamingBgm, unlockAudio } from '../static/js/audio.js';

function createFakeAudio(src = '') {
  const listeners = new Map();
  return {
    src,
    preload: 'auto',
    loop: false,
    volume: 1,
    muted: false,
    currentTime: 0,
    paused: true,
    playCalls: 0,
    pauseCalls: 0,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
    play() {
      this.playCalls += 1;
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.pauseCalls += 1;
      this.paused = true;
    },
  };
}

test('createStaticVoiceTrigger fires once after 300ms of continuous static visibility', () => {
  let fired = 0;
  const trigger = createStaticVoiceTrigger({
    stableDelayMs: 300,
    cooldownMs: 5000,
    onTrigger: () => {
      fired += 1;
    },
  });

  assert.equal(trigger.update({ visible: true, poseChanged: true, nowMs: 100 }), false);
  assert.equal(trigger.update({ visible: true, poseChanged: false, nowMs: 200 }), false);
  assert.equal(trigger.update({ visible: true, poseChanged: false, nowMs: 450 }), false);
  assert.equal(fired, 0);

  assert.equal(trigger.update({ visible: true, poseChanged: false, nowMs: 500 }), true);
  assert.equal(fired, 1);

  assert.equal(trigger.update({ visible: true, poseChanged: false, nowMs: 900 }), false);
  assert.equal(fired, 1);
});

test('createStaticVoiceTrigger resets stability window when pose moves before threshold', () => {
  let fired = 0;
  const trigger = createStaticVoiceTrigger({
    stableDelayMs: 300,
    cooldownMs: 5000,
    onTrigger: () => {
      fired += 1;
    },
  });

  trigger.update({ visible: true, poseChanged: false, nowMs: 0 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 250 });
  trigger.update({ visible: true, poseChanged: true, nowMs: 280 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 300 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 550 });
  assert.equal(fired, 0);

  trigger.update({ visible: true, poseChanged: false, nowMs: 600 });
  assert.equal(fired, 1);
});

test('createStaticVoiceTrigger re-arms after target loss only when cooldown has elapsed', () => {
  let fired = 0;
  const trigger = createStaticVoiceTrigger({
    stableDelayMs: 300,
    cooldownMs: 5000,
    onTrigger: () => {
      fired += 1;
    },
  });

  trigger.update({ visible: true, poseChanged: false, nowMs: 0 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 300 });
  assert.equal(fired, 1);

  trigger.onTargetLost(1000);
  trigger.update({ visible: true, poseChanged: false, nowMs: 1500 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 1900 });
  assert.equal(fired, 1);

  trigger.onTargetLost(5000);
  trigger.update({ visible: true, poseChanged: false, nowMs: 5400 });
  trigger.update({ visible: true, poseChanged: false, nowMs: 5700 });
  assert.equal(fired, 2);
});

test('createStreamingBgm configures preload none, progressive play, stop reset, and ducking', async () => {
  const created = [];
  class FakeAudio {
    constructor(src) {
      const inst = createFakeAudio(src);
      created.push(inst);
      return inst;
    }
  }

  const bgm = createStreamingBgm('/static/abc/audio/bgm/photo-bgm.mp3', {
    volume: 0.35,
    duckVolume: 0.12,
    AudioCtor: FakeAudio,
  });

  assert.equal(created.length, 1);
  assert.equal(created[0].preload, 'none');
  assert.equal(created[0].src, '');
  assert.equal(created[0].loop, true);
  assert.equal(created[0].volume, 0.35);
  assert.equal(bgm.isPlaying(), false);

  await bgm.play();
  assert.equal(created[0].src, '/static/abc/audio/bgm/photo-bgm.mp3');
  assert.equal(created[0].playCalls, 1);
  assert.equal(bgm.isPlaying(), true);

  bgm.duck();
  assert.equal(created[0].volume, 0.12);
  bgm.unduck();
  assert.equal(created[0].volume, 0.35);

  created[0].currentTime = 42;
  bgm.stop();
  assert.equal(created[0].pauseCalls, 1);
  assert.equal(created[0].currentTime, 0);
  assert.equal(bgm.isPlaying(), false);
});

test('unlockAudio unlocks silently once without leaving audio muted', async () => {
  const audio = createFakeAudio('/static/abc/audio/waifu/welcome.mp3');
  await unlockAudio(audio);
  assert.equal(audio.playCalls, 1);
  assert.equal(audio.pauseCalls, 1);
  assert.equal(audio.currentTime, 0);
  assert.equal(audio.muted, false);
});

test('unlockAudio keeps a sound muted by the mute switch muted', async () => {
  const audio = createFakeAudio('/static/abc/audio/waifu/welcome.mp3');
  audio.muted = true;
  await unlockAudio(audio);
  assert.equal(audio.muted, true);
});
