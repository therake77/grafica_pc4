/*
 * Vibration when a poster is detected. Tracking flickers (found/lost several times a second when the
 * poster is at the edge or blurred), so it only buzzes for a new poster or for one that was out of
 * view for at least REARM_MS. Phones without the Vibration API (iPhone Safari) simply skip it.
 */

export const DETECT_PATTERN = [35, 60, 35]; // ms on/off/on: a short double tap
export const REARM_MS = 2000;

/**
 * @param {(pattern: number[]) => unknown} [vibrate] e.g. navigator.vibrate bound to navigator
 * @returns {{ found(stopId: string, nowMs: number): boolean, lost(nowMs: number): void }}
 */
export function createDetectionHaptics(vibrate, { pattern = DETECT_PATTERN, rearmMs = REARM_MS } = {}) {
  let lastStop = null;
  let lostAt = null; // null while a poster is in view
  let inView = false;
  return {
    /** A poster's target was found. Returns true when it vibrated. */
    found(stopId, nowMs) {
      const isNew = stopId !== lastStop;
      const wasAway = !inView && (lostAt === null || nowMs - lostAt >= rearmMs);
      inView = true;
      lostAt = null;
      if (!isNew && !wasAway) return false;
      lastStop = stopId;
      if (typeof vibrate !== 'function') return false;
      try {
        vibrate(pattern);
      } catch {
        return false;
      }
      return true;
    },
    /** No poster is in view any more. */
    lost(nowMs) {
      if (!inView) return;
      inView = false;
      lostAt = nowMs;
    },
  };
}
