import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, createActor, pose } from '../static/js/actions.js';

test('idle breathes and sways continuously over time', () => {
  const a = pose(null, 0, 0, 1.6);
  const b = pose(null, 0, 0.7, 1.6);
  assert.equal(a.y, 0);
  assert.equal(a.bow, 0);
  assert.notEqual(a.squash, b.squash);
  assert.notEqual(a.sway, b.sway);
});

test('jump lifts the model mid-air and lands at 0', () => {
  assert.ok(pose('jump', 0.45, 0, 1.6).y > 0.25);
  assert.equal(pose('jump', ACTIONS.jump.duration, 0, 1.6).y, 0);
});

test('greet bows forward and returns upright', () => {
  assert.ok(pose('greet', 0.6, 0, 1.6).bow > 0.4);
  assert.ok(Math.abs(pose('greet', ACTIONS.greet.duration, 0, 1.6).bow) < 1e-9);
});

test('createActor plays once, blocks overlap, and resets after duration', () => {
  const calls = { greet: 0, jump: 0 };
  const makeAudio = (key) => ({
    currentTime: 5,
    play() {
      calls[key] += 1;
      return Promise.resolve();
    },
  });
  const voices = { greet: makeAudio('greet'), jump: makeAudio('jump') };
  const actor = createActor(voices);

  assert.equal(actor.play('unknown'), false);
  assert.equal(actor.play('greet'), true);
  assert.equal(voices.greet.currentTime, 0);
  assert.equal(calls.greet, 1);

  assert.equal(actor.play('jump'), false);
  assert.equal(calls.jump, 0);

  const mid = actor.update(0.6, 0.6, 1.6);
  assert.ok(mid.bow > 0.4);

  const end = actor.update(1.1, 1.7, 1.6);
  assert.equal(end.bow, 0);

  assert.equal(actor.play('jump'), true);
  assert.equal(calls.jump, 1);
});
