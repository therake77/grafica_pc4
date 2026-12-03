import * as THREE from 'three';

/*
 * Poster coordinate system (wall mount)
 * -------------------------------------
 * MindAR's anchor uses "poster widths" as its unit. createWallRoot() rescales that to METERS:
 *   origin = center of the poster artwork
 *   +X     = towards the poster's right edge
 *   +Y     = up the wall (towards the poster's top edge)
 *   +Z     = out of the wall, towards the viewer
 */
export function createWallRoot(anchor, stop, [rx, ry, rw, rh] = [0, 0, 1, 1]) {
  const posterWidthM = typeof stop === 'number' ? stop : stop.posterWidthM;
  const posterAspect = typeof stop === 'number' ? 1 : stop.posterAspect;
  const subWidthM = posterWidthM * rw;
  const posterHeightM = posterWidthM * posterAspect;
  const root = new THREE.Group();
  root.scale.setScalar(1 / subWidthM);
  root.position.set(
    ((0.5 - rx - rw / 2) * posterWidthM) / subWidthM,
    (-(0.5 - ry - rh / 2) * posterHeightM) / subWidthM,
    0,
  );
  anchor.group.add(root);
  return root;
}

/*
 * Scales a model to a real height (meters), puts its feet at y = 0 and centers it on x/z.
 * Returns a holder Group: position/rotate the holder, never the model itself.
 */
export function fitModel(model, heightM) {
  const box = new THREE.Box3();
  model.updateMatrixWorld(true);
  box.setFromObject(model);
  const height = box.max.y - box.min.y;
  if (!(height > 0)) throw new Error('El modelo no tiene altura medible');

  model.scale.multiplyScalar(heightM / height);
  model.updateMatrixWorld(true);
  box.setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= box.min.y;
  model.position.z -= center.z;

  const holder = new THREE.Group();
  holder.add(model);
  return holder;
}

/*
 * Places the stop's model relative to its poster according to stop.mount.
 *
 * If stop.posterBottomHeightM (floor -> bottom edge of the artwork) is set, model.position's
 * y is measured from the FLOOR (0 = standing on it). Otherwise it is measured from the poster
 * center, as before. x and z are always from the poster center.
 */
export function mountModel(anchors, stop, model) {
  if (stop.mount !== 'wall') {
    throw new Error(`Montaje "${stop.mount}" aún no implementado`);
  }
  const list = Array.isArray(anchors) ? anchors : [anchors];
  const regions = stop.targetRegions ?? [[0, 0, 1, 1]];
  const roots = list.map((anchor, i) => createWallRoot(anchor, stop, regions[i] ?? [0, 0, 1, 1]));
  const holder = fitModel(model, stop.model.heightM);
  const [x = 0, y = 0, z = 0] = stop.model.position ?? [];
  let floorY = 0;
  if (stop.posterBottomHeightM != null) {
    const posterHeightM = stop.posterWidthM * stop.posterAspect;
    floorY = -(stop.posterBottomHeightM + posterHeightM / 2);
  }
  holder.position.set(x, floorY + y, z);
  holder.rotation.y = THREE.MathUtils.degToRad(stop.model.rotationYDeg ?? 0);
  roots[0].add(holder);
  return { roots, root: roots[0], holder };
}

/*
 * Turns the holder around its vertical axis (up the wall) so the model faces the camera.
 * offsetRad corrects models whose front isn't +Z. smoothing in (0, 1]: 1 = snap, lower = calmer.
 */
const _cam = new THREE.Vector3();
export function faceCamera(holder, camera, offsetRad = 0, smoothing = 0.2) {
  if (!holder.parent) return;
  holder.parent.updateWorldMatrix(true, false); // anchor matrix may have changed this frame
  camera.getWorldPosition(_cam);
  holder.parent.worldToLocal(_cam);
  const target = Math.atan2(_cam.x - holder.position.x, _cam.z - holder.position.z) + offsetRad;
  // Shortest way around, so it never spins 350° instead of -10°.
  const delta = Math.atan2(Math.sin(target - holder.rotation.y), Math.cos(target - holder.rotation.y));
  holder.rotation.y += delta * smoothing;
}
