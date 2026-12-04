import * as THREE from 'three';

/*
 * A stop's themed 3D icon (stops.json "gameIcon"): fitted to a real size, centred on its group,
 * slowly spinning. collect() plays the tap animation once and goes back to idle.
 */
export function createGameIcon(gltf, { sizeM = 0.3, idle = 'control_idle', collect = 'control_collect' } = {}) {
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const largest = Math.max(size.x, size.y, size.z);
  if (!(largest > 0)) throw new Error('El ícono no tiene tamaño medible');
  const center = box.getCenter(new THREE.Vector3());
  // Textures with a see-through background (the atom's flat rings): drop those pixels.
  model.traverse((node) => {
    if (!node.isMesh || !node.material.map) return;
    node.material.alphaTest = 0.4;
    node.material.transparent = false;
    node.material.side = THREE.DoubleSide;
  });

  // Scale a wrapper, not the model: animation clips may overwrite the model's own transforms.
  const fitted = new THREE.Group();
  fitted.add(model);
  model.position.sub(center);
  fitted.scale.setScalar(sizeM / largest);
  const group = new THREE.Group();
  group.add(fitted);

  const mixer = new THREE.AnimationMixer(model);
  const action = (name) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    return clip ? mixer.clipAction(clip) : null;
  };
  const idleAction = action(idle);
  const collectAction = action(collect);
  collectAction?.setLoop(THREE.LoopOnce, 1);
  idleAction?.play();
  mixer.addEventListener('finished', () => {
    collectAction.stop();
    idleAction?.play();
  });

  return {
    group,
    update(dt) {
      mixer.update(dt);
      group.rotation.y += dt * 0.8;
    },
    collect() {
      if (!collectAction) return;
      idleAction?.stop();
      collectAction.reset().play();
    },
  };
}
