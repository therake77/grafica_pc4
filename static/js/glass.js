/*
 * Adaptive glass for the header and the bottom sheets: the darker the camera image, the more
 * transparent the glass. Bright scenes (white walls) need a denser glass for the text to stay
 * readable (contrast >= 4.5:1); dark and mid scenes can show much more of the camera.
 * Drives the CSS variable --glass-a (see tokens.css). Pure mapping + a small DOM writer.
 */

export const GLASS_MIN = 0.36; // alpha in dark scenes
export const GLASS_MAX = 0.72; // alpha over bright walls (measured: >= 4.5:1 over white)
export const DARK_MEAN = 0.25; // frame mean luma (0..1) at and below which the glass is lightest
export const BRIGHT_MEAN = 0.75; // frame mean luma at and above which the glass is densest
export const GLASS_STEP = 0.02; // ignore smaller changes: avoids restyling every frame

/** Glass alpha for a frame's mean luma (0..1). Linear between the dark and bright points. */
export function glassAlpha(mean) {
  if (!Number.isFinite(mean)) return GLASS_MAX;
  const t = Math.min(1, Math.max(0, (mean - DARK_MEAN) / (BRIGHT_MEAN - DARK_MEAN)));
  return Math.round((GLASS_MIN + t * (GLASS_MAX - GLASS_MIN)) * 100) / 100;
}

/** Writes --glass-a on `root` (an element with .style) when the alpha moves by GLASS_STEP or more. */
export function createGlassTuner(root) {
  let current = null;
  return {
    update(mean) {
      const alpha = glassAlpha(mean);
      if (current !== null && Math.abs(alpha - current) < GLASS_STEP) return false;
      current = alpha;
      root.style.setProperty('--glass-a', String(alpha));
      return true;
    },
    value: () => current,
  };
}
