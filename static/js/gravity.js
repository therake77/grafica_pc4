/*
 * True "up" from the phone's orientation sensor, in the AR camera's frame
 * (x = screen right, y = screen up, z = out of the screen towards the user; the rear camera looks -z).
 * Used to keep the guide upright even when the poster's estimated tilt is off, and (with a gyroscope)
 * to follow the phone's turns between tracker updates.
 */

const DEG = Math.PI / 180;

/*
 * World-up in device coordinates from deviceorientation beta/gamma (degrees).
 * W3C rotation order is Z(alpha)·X(beta)·Y(gamma); up_device = R^T · (0, 0, 1).
 * Upright portrait (beta 90) -> (0, 1, 0); flat, screen up (beta 0) -> (0, 0, 1).
 */
export function upInDevice(betaDeg, gammaDeg) {
  const b = betaDeg * DEG;
  const g = gammaDeg * DEG;
  return [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(g) * Math.cos(b)];
}

/*
 * Device coordinates -> screen coordinates for the current screen rotation (screen.orientation.angle).
 * At 90° (landscape, device turned counter-clockwise) the device's top points to the screen's left.
 */
export function deviceToScreen([x, y, z], screenAngleDeg = 0) {
  const a = screenAngleDeg * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c, z];
}

/*
 * Camera orientation in a world frame (y = up, heading relative to wherever the sensor started) from
 * deviceorientation alpha/beta/gamma and the screen rotation, as a quaternion [x, y, z, w] that takes
 * camera coordinates to world coordinates. Same convention as three.js's DeviceOrientationControls:
 * the camera looks out of the back of the phone, -z forward, +y up the screen.
 * Upright portrait (beta 90, alpha 0) -> identity; turning left (alpha +90) -> looking along world -x.
 */
export function cameraQuaternion(alphaDeg, betaDeg, gammaDeg, screenAngleDeg = 0) {
  // Euler YXZ with x = beta, y = alpha, z = -gamma.
  const x = (betaDeg * DEG) / 2;
  const y = (alphaDeg * DEG) / 2;
  const z = (-gammaDeg * DEG) / 2;
  const c1 = Math.cos(x), s1 = Math.sin(x);
  const c2 = Math.cos(y), s2 = Math.sin(y);
  const c3 = Math.cos(z), s3 = Math.sin(z);
  let q = [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3,
  ];
  q = quatMultiply(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]); // device z up -> camera looking out the back
  const h = (-screenAngleDeg * DEG) / 2;
  return quatMultiply(q, [0, 0, Math.sin(h), Math.cos(h)]); // screen rotation about the view axis
}

export function quatMultiply([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function quatSlerpArr(a, b, t) {
  let [bx, by, bz, bw] = b;
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let s0 = 1 - t;
  let s1 = t;
  if (dot < 0.9995) {
    const theta = Math.acos(Math.min(1, dot));
    const sinT = Math.sin(theta);
    s0 = Math.sin((1 - t) * theta) / sinT;
    s1 = Math.sin(t * theta) / sinT;
  }
  const q = [s0 * a[0] + s1 * bx, s0 * a[1] + s1 * by, s0 * a[2] + s1 * bz, s0 * a[3] + s1 * bw];
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}

/*
 * Recent camera orientations with their times, to look up where the phone pointed when a camera
 * frame was taken (the tracker's pose is for that moment, not for now).
 */
export function createOrientationHistory(maxAgeMs = 1000) {
  const samples = []; // { t, q }, oldest first
  return {
    push(t, q) {
      samples.push({ t, q });
      while (samples.length > 2 && t - samples[0].t > maxAgeMs) samples.shift();
    },
    at(t) {
      if (!samples.length) return null;
      if (t <= samples[0].t) return samples[0].q;
      const last = samples[samples.length - 1];
      if (t >= last.t) return last.q;
      let i = samples.length - 1;
      while (i > 0 && samples[i - 1].t > t) i--;
      const a = samples[i - 1];
      const b = samples[i];
      return quatSlerpArr(a.q, b.q, (t - a.t) / Math.max(1e-6, b.t - a.t));
    },
    latest: () => (samples.length ? samples[samples.length - 1].q : null),
    clear: () => samples.splice(0),
  };
}

const screenAngle = () => {
  const a = screen.orientation?.angle ?? window.orientation ?? 0;
  return Number.isFinite(a) ? a : 0;
};

/*
 * Listens to deviceorientation. start() must be called from a user gesture (iOS asks for permission).
 * up() returns the latest up vector in camera coordinates, or null if no sensor data has arrived.
 */
export function createGravitySensor() {
  let up = null;
  const history = createOrientationHistory();
  const onOrientation = (e) => {
    if (e.beta == null || e.gamma == null) return;
    const angle = screenAngle();
    up = deviceToScreen(upInDevice(e.beta, e.gamma), angle);
    // alpha (heading) is missing on phones without a gyroscope: no orientation then, only "up".
    if (e.alpha != null) history.push(performance.now(), cameraQuaternion(e.alpha, e.beta, e.gamma, angle));
  };
  return {
    async start() {
      const Orientation = window.DeviceOrientationEvent;
      if (!Orientation) return false;
      try {
        if (typeof Orientation.requestPermission === 'function') {
          if ((await Orientation.requestPermission()) !== 'granted') return false;
        }
      } catch {
        return false;
      }
      window.addEventListener('deviceorientation', onOrientation);
      return true;
    },
    up: () => up,
    /* Camera orientation (camera -> world quaternion [x, y, z, w]) at time t (performance.now ms), or null. */
    orientationAt: (t) => history.at(t),
    hasOrientation: () => history.latest() != null,
  };
}
