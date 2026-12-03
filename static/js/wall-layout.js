/*
 * Wall-mount placement math, in MindAR anchor units (1 = width of the tracked target) and meters.
 * Pure functions (no three.js) so they can be recomputed live while calibrating, and unit tested.
 */

/*
 * Transform of a stop's poster root inside a MindAR anchor. The root's local unit is meters and its
 * origin is the centre of the WHOLE poster artwork, even when the anchor tracks a sub-region
 * [rx, ry, rw, rh] (normalized, y down) of it.
 */
export function wallRootTransform(stop, [rx, ry, rw, rh] = [0, 0, 1, 1]) {
  const posterWidthM = stop.posterWidthM;
  const posterHeightM = posterWidthM * (stop.posterAspect > 0 ? stop.posterAspect : 1);
  const subWidthM = posterWidthM * rw;
  return {
    scale: 1 / subWidthM,
    x: ((0.5 - rx - rw / 2) * posterWidthM) / subWidthM,
    y: (-(0.5 - ry - rh / 2) * posterHeightM) / subWidthM,
  };
}

/*
 * Where the guide's feet go, in meters from the poster centre. With posterBottomHeightM set,
 * model.position's y is measured from the floor; otherwise from the poster centre.
 */
export function holderPosition(stop) {
  const [x = 0, y = 0, z = 0] = stop.model?.position ?? [];
  let floorY = 0;
  if (stop.posterBottomHeightM != null) {
    const posterHeightM = stop.posterWidthM * (stop.posterAspect > 0 ? stop.posterAspect : 1);
    floorY = -(stop.posterBottomHeightM + posterHeightM / 2);
  }
  return [x, floorY + y, z];
}
