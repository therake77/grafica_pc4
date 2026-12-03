const TAU = Math.PI * 2;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const ACTIONS = {
  greet: { duration: 1.6 },
  jump: { duration: 0.9 },
};

export function pose(name, t, elapsed, heightM, { talking = false } = {}) {
  const p = {
    y: 0,
    squash: 1 + 0.015 * Math.sin((TAU * elapsed) / 2.5),
    bow: 0,
    sway: 0.03 * Math.sin((TAU * elapsed) / 4),
  };
  if (talking && !name) {
    // Speaking: a quick, small bounce and a livelier sway, so a static model looks like it talks.
    p.squash += 0.012 * Math.abs(Math.sin(TAU * 2.2 * elapsed));
    p.sway += 0.02 * Math.sin((TAU * elapsed) / 1.3);
  }
  if (name === 'greet') {
    p.bow = 0.45 * (smooth(0, 0.4, t) - smooth(0.8, 1.4, t));
  } else if (name === 'jump') {
    const air = (t - 0.15) / 0.6;
    if (air > 0 && air < 1) {
      p.y = 0.2 * heightM * 4 * air * (1 - air);
      p.squash = 1 + 0.08 * (1 - air);
    } else {
      p.squash = t <= 0.15 ? 1 - 0.15 * smooth(0, 0.15, t) : 0.88 + 0.12 * smooth(0.75, 0.9, t);
    }
  }
  return p;
}

export function createActor(voices) {
  let current = null;
  let t = 0;
  return {
    // silent: the gesture only (dialog lines bring their own voice).
    play(name, { silent = false } = {}) {
      if (current || !ACTIONS[name]) return false;
      current = name;
      t = 0;
      if (!silent) {
        voices[name].currentTime = 0;
        voices[name].play().catch(() => {});
      }
      return true;
    },
    update(dt, elapsed, heightM, opts) {
      if (current && (t += dt) >= ACTIONS[current].duration) current = null;
      return pose(current, t, elapsed, heightM, opts);
    },
  };
}
