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
export function createWallRoot(anchor, posterWidthM) {
  const root = new THREE.Group();
  root.scale.setScalar(1 / posterWidthM);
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

/* Places the stop's model relative to its poster according to stop.mount. */
export function mountModel(anchor, stop, model) {
  if (stop.mount !== 'wall') {
    throw new Error(`Montaje "${stop.mount}" aún no implementado`);
  }
  const root = createWallRoot(anchor, stop.posterWidthM);
  const holder = fitModel(model, stop.model.heightM);
  const [x = 0, y = 0, z = 0] = stop.model.position ?? [];
  holder.position.set(x, y, z);
  holder.rotation.y = THREE.MathUtils.degToRad(stop.model.rotationYDeg ?? 0);
  root.add(holder);
  return { root, holder };
}
