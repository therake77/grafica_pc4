/*
 * Full-screen tour: hides the browser bars like a full-screen video. Browsers only allow it from a
 * user gesture, so it is requested from the "Comenzar" tap, from the header button, or from the
 * next tap when the camera permission prompt threw the page out while the camera was starting.
 * iPhone Safari has no element full-screen; there the page runs full-screen when opened from the
 * home screen (see stop.html) and the button stays hidden.
 */

/** True when this browser can put the page in full-screen at all. */
export function fullscreenSupported(doc) {
  const el = doc.documentElement;
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? false;
  return Boolean(enabled && (el.requestFullscreen || el.webkitRequestFullscreen));
}

export function isFullscreen(doc) {
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null);
}

/** True when the browser can put the page in full-screen and it is not already there. */
export function canEnterFullscreen(doc) {
  return fullscreenSupported(doc) && !isFullscreen(doc);
}

/**
 * Requests full-screen for the whole page and, once in, locks the screen in portrait.
 * Must be called synchronously inside a tap handler. Never throws: resolves true when the page
 * went full-screen, false when the browser refused or does not support it.
 */
export async function enterFullscreen(doc, screen) {
  if (!canEnterFullscreen(doc)) return false;
  const el = doc.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else await el.webkitRequestFullscreen();
  } catch {
    return false;
  }
  try {
    await screen?.orientation?.lock?.('portrait');
  } catch {
    // Orientation lock is optional (desktop browsers and some phones refuse it).
  }
  return true;
}

/** Leaves full-screen. Never throws. */
export async function exitFullscreen(doc) {
  if (!isFullscreen(doc)) return false;
  try {
    if (doc.exitFullscreen) await doc.exitFullscreen();
    else await doc.webkitExitFullscreen();
  } catch {
    return false;
  }
  return true;
}

/**
 * Header button + recovery. `begin()` goes in the "Comenzar" tap; `cameraReady()` once the camera
 * runs. If full-screen is lost (or refused) in between, which is what the camera permission prompt
 * does on Android, the next tap anywhere on the page puts it back. Leaving full-screen later (back
 * gesture) is the user's choice and is respected; the button brings it back.
 */
export function createFullscreenControl(doc, screen, button) {
  let starting = false;
  let rearm = false;

  const sync = () => {
    if (!button) return;
    const on = isFullscreen(doc);
    button.hidden = !fullscreenSupported(doc);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
  };

  const onChange = () => {
    if (starting && !isFullscreen(doc)) rearm = true;
    sync();
  };
  doc.addEventListener('fullscreenchange', onChange);
  doc.addEventListener('webkitfullscreenchange', onChange);

  // click and touchend both count as user activation; the first one consumes the re-arm.
  const onTap = (event) => {
    if (!rearm) return;
    if (button && event.target && button.contains?.(event.target)) return; // the button handles itself
    rearm = false;
    enterFullscreen(doc, screen);
  };
  doc.addEventListener('click', onTap, true);
  doc.addEventListener('touchend', onTap, true);

  button?.addEventListener('click', () => {
    rearm = false;
    if (isFullscreen(doc)) exitFullscreen(doc);
    else enterFullscreen(doc, screen);
  });

  sync();
  return {
    /** Call synchronously in the "Comenzar" tap. */
    begin() {
      starting = true;
      return enterFullscreen(doc, screen).then((ok) => {
        if (!ok && starting && fullscreenSupported(doc)) rearm = true;
        return ok;
      });
    },
    /** The camera is running: later exits are deliberate. A pending re-arm still waits for a tap. */
    cameraReady() {
      starting = false;
    },
    isRearmed: () => rearm,
  };
}
