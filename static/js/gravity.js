/*
 * True "up" from the phone's orientation sensor, in the AR camera's frame
 * (x = screen right, y = screen up, z = out of the screen towards the user; the rear camera looks -z).
 * Used to keep the guide upright even when the poster's estimated tilt is off.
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
  const onOrientation = (e) => {
    if (e.beta == null || e.gamma == null) return;
    up = deviceToScreen(upInDevice(e.beta, e.gamma), screenAngle());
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
  };
}
