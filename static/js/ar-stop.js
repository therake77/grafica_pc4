import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { loadGLTF } from './loader.js';
import { faceCamera, mountModel } from './placement.js';
import { mockWithImage } from './camera-mock.js';

const { stop, tracking, staticBase } = JSON.parse(
  document.getElementById('stop-config').textContent,
);
const asset = (rel) => staticBase + rel;

const startOverlay = document.getElementById('start-overlay');
const startButton = document.getElementById('start-button');
const errorBox = document.getElementById('error-box');
const errorMessage = document.getElementById('error-message');

const showError = (err) => {
  console.error('[ar]', err);
  errorMessage.textContent = `No se pudo iniciar la experiencia AR: ${err?.message ?? err}`;
  errorBox.hidden = false;
};

// Dev mode: /stop/<id>?mock feeds the target image instead of the camera (desktop testing).
// Default 0.15: the poster fills 15% of the frame, so the full guide fits. ?mock=1 restores full frame.
const mockParam = new URLSearchParams(location.search).get('mock');
if (mockParam !== null) {
  const scale = Math.min(Math.max(parseFloat(mockParam) || 0.15, 0.1), 1);
  mockWithImage(asset(stop.targetImage), scale);
}

// Start downloading the model right away, while the user reads the start screen.
const modelPromise = loadGLTF(asset(stop.model.src));
modelPromise.catch(() => {}); // reported when awaited in start()

async function start() {
  const mindarThree = new MindARThree({
    container: document.getElementById('ar-container'),
    imageTargetSrc: asset(stop.target),
    maxTrack: 1,
    ...tracking,
  });
  const { renderer, scene, camera } = mindarThree;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbff, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-0.5, 1, 1);
  scene.add(sun);

  const gltf = await modelPromise;
  const anchor = mindarThree.addAnchor(stop.targetIndex ?? 0);
  const { holder } = mountModel(anchor, stop, gltf.scene);
  const facing = stop.model.faceCamera === true;
  const facingOffset = THREE.MathUtils.degToRad(stop.model.rotationYDeg ?? 0);
  let snapFacing = true; // turn instantly when the poster is (re)found, smoothly after that

  let mixer = null;
  if (stop.model.animation) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, stop.model.animation);
    if (clip) {
      mixer = new THREE.AnimationMixer(gltf.scene);
      mixer.clipAction(clip).play();
    } else {
      console.warn(`[ar] animation "${stop.model.animation}" not found; available:`,
        gltf.animations.map((a) => a.name));
    }
  }

  // Hooks for later: appear effects, guide audio, subtitles.
  anchor.onTargetFound = () => {
    snapFacing = true;
    console.info('[ar] target found', stop.id);
    document.dispatchEvent(new CustomEvent('ar:target-found', { detail: stop }));
  };
  anchor.onTargetLost = () => {
    console.info('[ar] target lost', stop.id);
    document.dispatchEvent(new CustomEvent('ar:target-lost', { detail: stop }));
  };

  await mindarThree.start();
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    mixer?.update(clock.getDelta());
    if (facing && anchor.visible) {
      faceCamera(holder, camera, facingOffset, snapFacing ? 1 : 0.2);
      snapFacing = false;
    }
    renderer.render(scene, camera);
  });
}

// The camera must be started from a user tap (iOS), which also unlocks audio for later.
startButton.addEventListener('click', () => {
  startOverlay.hidden = true;
  start().catch(showError);
}, { once: true });
