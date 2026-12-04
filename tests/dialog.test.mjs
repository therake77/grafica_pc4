import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDialogPlayer,
  createLossDebounce,
  dialogAudioPath,
  fallbackDurationMs,
} from '../static/js/dialog.js';

function fakeAudio(src) {
  const listeners = new Map();
  return {
    src,
    preload: 'none',
    currentTime: 0,
    paused: true,
    playCalls: 0,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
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
      this.paused = true;
    },
  };
}

function harness({ withAudio = true, restartAfterMs = 8000 } = {}) {
  let clock = 0;
  const timers = new Map();
  let nextId = 1;
  const clips = new Map();
  const shown = [];
  const ends = [];
  const lines = [{ text: 'uno' }, { text: 'dos' }, { text: 'tres' }];
  const player = createDialogPlayer({
    lines,
    audioSrc: (i) => (withAudio ? `clip-${i}` : null),
    makeAudio: (src) => {
      const a = fakeAudio(src);
      clips.set(src, a);
      return a;
    },
    onLine: (line, i) => shown.push(i),
    onEnd: (s) => ends.push(s),
    restartAfterMs,
    now: () => clock,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: clock + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      clock = due[1].at;
      due[1].fn();
    }
    clock = end;
  };
  return { player, clips, shown, ends, advance, timers };
}

test('dialogAudioPath numbers clips from 01', () => {
  assert.equal(dialogAudioPath('gem', 0), 'stops/gem/audio/dialog-01.mp3');
  assert.equal(dialogAudioPath('gem', 11), 'stops/gem/audio/dialog-12.mp3');
});

test('plays each line when the previous clip ends, then reports done', () => {
  const { player, clips, shown, ends } = harness();
  assert.equal(player.state, 'idle');
  player.start();
  assert.equal(player.state, 'playing');
  assert.deepEqual(shown, [0]);
  assert.equal(clips.get('clip-0').paused, false);
  assert.ok(clips.has('clip-1'), 'next clip is preloaded');
  clips.get('clip-0').emit('ended');
  clips.get('clip-1').emit('ended');
  assert.deepEqual(shown, [0, 1, 2]);
  clips.get('clip-2').emit('ended');
  assert.equal(player.state, 'done');
  assert.deepEqual(ends, ['done']);
});

test('pause keeps the position; a short pause resumes mid-line', () => {
  const { player, clips, shown, advance } = harness();
  player.start();
  clips.get('clip-0').currentTime = 1.2;
  player.pause();
  assert.equal(player.state, 'paused');
  assert.equal(clips.get('clip-0').paused, true);
  clips.get('clip-0').emit('ended'); // a stray event while paused does not advance
  assert.deepEqual(shown, [0]);
  advance(2000);
  player.resume();
  assert.equal(clips.get('clip-0').currentTime, 1.2);
  assert.equal(clips.get('clip-0').paused, false);
  assert.deepEqual(shown, [0]);
});

test('a long pause repeats the line from its start', () => {
  const { player, clips, shown, advance } = harness({ restartAfterMs: 8000 });
  player.start();
  clips.get('clip-0').emit('ended');
  clips.get('clip-1').currentTime = 2;
  player.pause();
  advance(9000);
  player.resume();
  assert.equal(clips.get('clip-1').currentTime, 0);
  assert.deepEqual(shown, [0, 1, 1]);
});

test('without audio, lines advance after their reading time and pause freezes it', () => {
  const { player, shown, ends, advance } = harness({ withAudio: false });
  player.start();
  const ms = fallbackDurationMs('uno');
  advance(ms - 500);
  player.pause();
  advance(5000);
  assert.deepEqual(shown, [0]);
  player.resume();
  advance(499);
  assert.deepEqual(shown, [0]);
  advance(1);
  assert.deepEqual(shown, [0, 1]);
  advance(60_000);
  assert.deepEqual(shown, [0, 1, 2]);
  assert.deepEqual(ends, ['done']);
});

test('a clip that fails to load falls back to a timed subtitle', () => {
  const { player, clips, shown, advance } = harness();
  player.start();
  clips.get('clip-0').emit('error');
  advance(fallbackDurationMs('uno'));
  assert.deepEqual(shown, [0, 1]);
});

test('skip moves to the next line; stop ends as stopped; start replays', () => {
  const { player, clips, shown, ends } = harness();
  player.start();
  player.skip();
  assert.deepEqual(shown, [0, 1]);
  assert.equal(clips.get('clip-0').paused, true);
  player.stop();
  assert.equal(player.state, 'stopped');
  assert.deepEqual(ends, ['stopped']);
  assert.equal(player.resume(), false);
  player.start();
  assert.equal(player.state, 'playing');
  assert.deepEqual(shown, [0, 1, 0]);
});

test('resume and pause are no-ops before start', () => {
  const { player } = harness();
  assert.equal(player.resume(), false);
  assert.equal(player.pause(), false);
  assert.equal(player.state, 'idle');
});

test('createLossDebounce ignores short drops', () => {
  const d = createLossDebounce(700);
  assert.equal(d.update(true, 0), 'visible');
  assert.equal(d.update(false, 100), 'grace');
  assert.equal(d.update(false, 700), 'grace');
  assert.equal(d.update(true, 750), 'visible');
  assert.equal(d.update(false, 800), 'grace');
  assert.equal(d.update(false, 1500), 'lost');
});
