export function createStaticVoiceTrigger({
  stableDelayMs = 300,
  cooldownMs = 5000,
  onTrigger = () => {},
} = {}) {
  let armed = true;
  let stableSinceMs = null;
  let lastTriggerMs = -Infinity;

  return {
    update({ visible, poseChanged, nowMs }) {
      if (!visible || poseChanged) {
        stableSinceMs = null;
        return false;
      }
      if (!armed) return false;
      if (stableSinceMs === null) {
        stableSinceMs = nowMs;
        return false;
      }
      if (nowMs - stableSinceMs < stableDelayMs) return false;
      if (nowMs - lastTriggerMs < cooldownMs) return false;

      armed = false;
      lastTriggerMs = nowMs;
      onTrigger();
      return true;
    },
    onTargetLost() {
      armed = true;
      stableSinceMs = null;
    },
    reset() {
      armed = true;
      stableSinceMs = null;
      lastTriggerMs = -Infinity;
    },
  };
}

export function createStreamingBgm(
  url,
  { volume = 0.35, duckVolume = 0.12, loop = true, AudioCtor = Audio } = {},
) {
  const audio = new AudioCtor();
  audio.preload = 'none';
  audio.loop = loop;
  audio.volume = volume;
  let attached = false;

  return {
    element: audio,
    play() {
      if (!attached) {
        audio.src = url;
        attached = true;
      }
      audio.volume = volume;
      return Promise.resolve(audio.play()).catch(() => {});
    },
    stop() {
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {}
    },
    duck() {
      audio.volume = duckVolume;
    },
    unduck() {
      audio.volume = volume;
    },
    isPlaying() {
      return !audio.paused;
    },
  };
}

export function unlockAudio(audio) {
  if (!audio) return Promise.resolve();
  const wasMuted = audio.muted; // the mute switch (sound.js) may have muted it already
  audio.muted = true;
  return Promise.resolve(audio.play())
    .then(() => {
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {}
    })
    .catch(() => {})
    .finally(() => {
      audio.muted = wasMuted;
    });
}
