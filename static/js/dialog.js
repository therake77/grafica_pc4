/*
 * Per-stop guide dialog: a short list of lines, one audio clip each, shown as subtitles.
 * Pure module (no Three.js, no DOM) so it can be unit tested with fake audio and timers.
 */

// Path of a stop's line clip, recorded with ElevenLabs (1-based, two digits).
export const dialogAudioPath = (stopId, index) =>
  `stops/${stopId}/audio/dialog-${String(index + 1).padStart(2, '0')}.mp3`;

// Reading time for a line whose clip is missing or fails to load.
export const fallbackDurationMs = (text) => Math.max(1500, 400 + text.length * 60);

/*
 * states: idle (never started) · playing · paused · stopped (skipped by the user) · done
 * pause()/resume() keep the position in the current line; after restartAfterMs paused,
 * resume() repeats the line from its start (and shows its subtitle again).
 */
export function createDialogPlayer({
  lines,
  audioSrc = () => null,
  makeAudio = (src) => new Audio(src),
  onLine = () => {},
  onEnd = () => {},
  restartAfterMs = 8000,
  now = () => performance.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let state = 'idle';
  let index = -1;
  let audio = null;
  let timer = null;
  let timerLeftMs = 0;
  let timerStartedMs = 0;
  let pausedAtMs = 0;
  const clips = new Map();
  const failed = new Set();

  const clipFor = (i) => {
    if (failed.has(i)) return null;
    if (!clips.has(i)) {
      const src = audioSrc(i);
      if (!src) {
        failed.add(i);
        return null;
      }
      const clip = makeAudio(src);
      clip.preload = 'auto';
      clip.addEventListener('ended', () => {
        if (state === 'playing' && index === i) advance();
      });
      clip.addEventListener('error', () => {
        failed.add(i);
        // A clip that cannot load falls back to a timed subtitle.
        if (state === 'playing' && index === i && audio === clip) {
          audio = null;
          startTimer(fallbackDurationMs(lines[i].text));
        }
      });
      clips.set(i, clip);
    }
    return clips.get(i);
  };

  const startTimer = (ms) => {
    timerLeftMs = ms;
    timerStartedMs = now();
    timer = setTimer(() => {
      timer = null;
      if (state === 'playing') advance();
    }, ms);
  };
  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const playLine = (i) => {
    index = i;
    cancelTimer();
    audio?.pause();
    audio = clipFor(i);
    onLine(lines[i], i);
    if (audio) {
      try {
        audio.currentTime = 0;
      } catch {}
      Promise.resolve(audio.play()).catch(() => {
        // Autoplay refused or load failed: keep the subtitle on screen for its reading time.
        if (state === 'playing' && index === i && audio && audio.paused) {
          audio = null;
          startTimer(fallbackDurationMs(lines[i].text));
        }
      });
    } else {
      startTimer(fallbackDurationMs(lines[i].text));
    }
    // Warm up the next clip while this one plays.
    if (i + 1 < lines.length) clipFor(i + 1);
  };

  const advance = () => {
    if (index + 1 < lines.length) {
      playLine(index + 1);
    } else {
      finish('done');
    }
  };

  const finish = (endState) => {
    cancelTimer();
    audio?.pause();
    audio = null;
    state = endState;
    onEnd(endState);
  };

  return {
    get state() {
      return state;
    },
    get index() {
      return index;
    },
    get length() {
      return lines.length;
    },
    // Starts (or replays) from the first line.
    start() {
      if (!lines.length) {
        state = 'done';
        return false;
      }
      state = 'playing';
      playLine(0);
      return true;
    },
    pause() {
      if (state !== 'playing') return false;
      state = 'paused';
      pausedAtMs = now();
      if (audio) {
        audio.pause();
      } else if (timer !== null) {
        timerLeftMs = Math.max(0, timerLeftMs - (now() - timerStartedMs));
        cancelTimer();
      }
      return true;
    },
    resume() {
      if (state !== 'paused') return false;
      state = 'playing';
      if (now() - pausedAtMs > restartAfterMs) {
        playLine(index);
      } else if (audio) {
        Promise.resolve(audio.play()).catch(() => {});
      } else {
        startTimer(timerLeftMs);
      }
      return true;
    },
    // Next line (or the end).
    skip() {
      if (state !== 'playing' && state !== 'paused') return false;
      state = 'playing';
      advance();
      return true;
    },
    // The user dismissed the dialog.
    stop() {
      if (state !== 'playing' && state !== 'paused') return false;
      finish('stopped');
      return true;
    },
  };
}

/*
 * Debounces tracking loss: MindAR drops a poster for a few frames all the time, and pausing
 * the voice on each of those would chop it up. Returns 'visible', 'grace' (lost, not long
 * enough to matter yet) or 'lost'.
 */
export function createLossDebounce(graceMs = 700) {
  let lostSinceMs = null;
  return {
    update(visible, nowMs) {
      if (visible) {
        lostSinceMs = null;
        return 'visible';
      }
      if (lostSinceMs === null) lostSinceMs = nowMs;
      return nowMs - lostSinceMs >= graceMs ? 'lost' : 'grace';
    },
    reset() {
      lostSinceMs = null;
    },
  };
}
