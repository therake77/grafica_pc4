/*
 * "Atrapa los íconos": game state only (no Three.js, no DOM) so it can be unit tested.
 * states: ready -> playing <-> paused -> finished
 */
export function createGame({ total = 6, durationMs = 20000 } = {}) {
  let state = 'ready';
  let timeLeftMs = durationMs;
  const caught = new Set();

  const reset = () => {
    state = 'ready';
    timeLeftMs = durationMs;
    caught.clear();
  };

  return {
    total,
    get state() {
      return state;
    },
    get score() {
      return caught.size;
    },
    get timeLeftMs() {
      return timeLeftMs;
    },
    get elapsedMs() {
      return durationMs - timeLeftMs;
    },
    isCaught: (i) => caught.has(i),
    reset,
    // Starts, or restarts after a finished game.
    start() {
      reset();
      state = 'playing';
    },
    pause() {
      if (state === 'playing') state = 'paused';
    },
    resume() {
      if (state === 'paused') state = 'playing';
    },
    tick(ms) {
      if (state !== 'playing') return;
      timeLeftMs = Math.max(0, timeLeftMs - ms);
      if (timeLeftMs === 0) state = 'finished';
    },
    // True only the first time icon i is caught during a game.
    hit(i) {
      if (state !== 'playing' || i < 0 || i >= total || caught.has(i)) return false;
      caught.add(i);
      if (caught.size === total) state = 'finished';
      return true;
    },
  };
}
