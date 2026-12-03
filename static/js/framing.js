/*
 * Framing helpers: how far the visitor must stand to see the whole guide, and how far
 * the poster is from the camera. Pure math, no three.js, so it can be unit tested.
 */

// tan(half vertical FOV) of a typical phone main camera held in portrait (~66° on the long side).
export const PORTRAIT_TAN_HALF_VFOV = Math.tan((33 * Math.PI) / 180);

/*
 * Minimum camera distance (m) to fit the guide from feet to head while the visitor aims at
 * the poster centre (so the screen centre sits at poster-centre height). Returns null when
 * the stop has no posterBottomHeightM, since then the floor height is unknown.
 */
export function recommendedViewDistanceM(stop, { tanHalfVFov = PORTRAIT_TAN_HALF_VFOV, marginM = 0.1 } = {}) {
  if (stop?.posterBottomHeightM == null || !(stop.posterWidthM > 0)) return null;
  const aspect = stop.posterAspect > 0 ? stop.posterAspect : 1;
  const centreY = stop.posterBottomHeightM + (stop.posterWidthM * aspect) / 2;
  const feetY = stop.model?.position?.[1] ?? 0;
  const headY = feetY + (stop.model?.heightM ?? 0);
  const below = centreY - feetY + marginM;
  const above = headY - centreY + marginM;
  return Math.max(below, above, 0) / tanHalfVFov;
}

/*
 * Distance (m) from the camera to the poster centre, given the poster root's world position
 * and its world scale (world units per meter, as set up by createWallRoot). MindAR keeps the
 * camera at the origin, so the root's position is the camera→poster vector.
 */
export function posterDistanceM(position, scale) {
  if (!(scale > 0)) return null;
  return Math.hypot(position.x, position.y, position.z) / scale;
}

export const formatMeters = (m) => `${m.toFixed(1).replace('.', ',')} m`;
