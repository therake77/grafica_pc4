import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../static/js/game.js';

test('starts ready and ignores hits and time until started', () => {
  const g = createGame();
  g.tick(1000);
  assert.equal(g.hit(0), false);
  assert.deepEqual([g.state, g.score, g.timeLeftMs], ['ready', 0, 25000]);
});

test('an icon counts only once', () => {
  const g = createGame();
  g.start();
  assert.equal(g.hit(2), true);
  assert.equal(g.hit(2), false);
  assert.equal(g.hit(99), false);
  assert.equal(g.score, 1);
});

test('pause freezes the timer and blocks hits', () => {
  const g = createGame({ durationMs: 5000 });
  g.start();
  g.tick(1000);
  g.pause();
  g.tick(3000);
  assert.equal(g.hit(0), false);
  g.resume();
  assert.deepEqual([g.state, g.timeLeftMs], ['playing', 4000]);
});

test('finishes when time runs out or everything is caught', () => {
  const timed = createGame({ durationMs: 1000 });
  timed.start();
  timed.tick(1500);
  assert.deepEqual([timed.state, timed.timeLeftMs], ['finished', 0]);

  const all = createGame({ total: 2 });
  all.start();
  all.hit(0);
  all.hit(1);
  assert.equal(all.state, 'finished');
});

test('start again and reset clear the previous game', () => {
  const g = createGame({ total: 1 });
  g.start();
  g.hit(0);
  g.start();
  assert.deepEqual([g.state, g.score, g.isCaught(0)], ['playing', 0, false]);
  g.reset();
  assert.equal(g.state, 'ready');
});
