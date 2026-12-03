import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { loadGLTF } from './loader.js';
import { faceCamera, mountModel } from './placement.js';
import { mockWithImage } from './camera-mock.js';
import { createFrameFilter } from './frame-filter.js';
import { preferHdCamera, cameraControls } from './camera.js';
import { createActor } from './actions.js';

const { stop, tracking, staticBase } = JSON.parse(
  document.getElementById('stop-config').textContent,
);
const asset = (rel) => staticBase + rel;
const voices = {
  greet: new Audio(asset('audio/waifu/greet.mp3')),
  jump: new Audio(asset('audio/waifu/jump.mp3')),
};

const startOverlay = document.getElementById('start-overlay');
const startDescription = document.getElementById('start-description');
const startButton = document.getElementById('start-button');
const errorBox = document.getElementById('error-box');
const errorMessage = document.getElementById('error-message');
const mockControls = document.getElementById('mock-controls');
const mockInstructions = document.getElementById('mock-instructions');
const mockHint = document.getElementById('mock-hint');
const mockZoomInBtn = document.getElementById('mock-zoom-in');
const mockZoomOutBtn = document.getElementById('mock-zoom-out');
const mockRotateToggleBtn = document.getElementById('mock-rotate-toggle');
const mockScaleValue = document.getElementById('mock-scale-value');
const scanHint = document.getElementById('scan-hint');
const torchToggleBtn = document.getElementById('torch-toggle');
const actionControls = document.getElementById('action-controls');
const actionGreetBtn = document.getElementById('action-greet');
const actionJumpBtn = document.getElementById('action-jump');

const showError = (err) => {
  console.error('[ar]', err);
  errorMessage.textContent = `No se pudo iniciar la experiencia AR: ${err?.message ?? err}`;
  errorBox.hidden = false;
};

const MIN_MOCK_SCALE = 0.1;
const MAX_MOCK_SCALE = 2.0;
const PITCH_LIMIT = 0.7;

const clampScale = (value) => Math.min(MAX_MOCK_SCALE, Math.max(MIN_MOCK_SCALE, Number(value.toFixed(2))));
const clampPitch = (value) => Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, value));
const formatMockParam = (value) => (Number.isInteger(value) ? value.toFixed(1) : String(Number(value.toFixed(2))));

const syncMockUrl = (scale) => {
  const url = new URL(location.href);
  url.searchParams.set('mock', formatMockParam(scale));
  history.replaceState(null, '', url);
};

const searchParams = new URLSearchParams(location.search);
const mockParam = searchParams.get('mock');
const isMock = mockParam !== null;

let mockScale = 1.0;
let mockController = null;
let userYaw = 0;
let userPitch = 0;
let mouseRotationEnabled = true;
let lastPointer = null;

if (!isMock) {
  preferHdCamera();
}

if (isMock) {
  const parsed = parseFloat(mockParam);
  mockScale = clampScale(Number.isFinite(parsed) && parsed > 0 ? parsed : 1.0);
  syncMockUrl(mockScale);
  mockController = mockWithImage(asset(stop.targetImage), mockScale);
  startDescription.textContent = 'Vista de prueba en escritorio sobre póster simulado.';
  mockInstructions.hidden = false;
  mockScaleValue.textContent = `${mockScale.toFixed(2)}×`;

  const applyScale = (nextScale) => {
    mockScale = clampScale(nextScale);
    mockController.setScale(mockScale);
    mockScaleValue.textContent = `${mockScale.toFixed(2)}×`;
    syncMockUrl(mockScale);
  };

  const setMouseRotation = (enabled) => {
    mouseRotationEnabled = enabled;
    lastPointer = null;
    mockRotateToggleBtn.setAttribute('aria-pressed', String(enabled));
    mockRotateToggleBtn.setAttribute(
      'aria-label',
      enabled ? 'Desactivar rotación con mouse (R)' : 'Activar rotación con mouse (R)',
    );
  };

  mockZoomInBtn.addEventListener('click', () => applyScale(mockScale + 0.1));
  mockZoomOutBtn.addEventListener('click', () => applyScale(mockScale - 0.1));
  mockRotateToggleBtn.addEventListener('click', () => setMouseRotation(!mouseRotationEnabled));

  window.addEventListener(
    'wheel',
    (event) => {
      if (!startOverlay.hidden || event.deltaY === 0) return;
      event.preventDefault();
      applyScale(mockScale + (event.deltaY < 0 ? 0.08 : -0.08));
    },
    { passive: false },
  );

  window.addEventListener('mousemove', (event) => {
    if (!startOverlay.hidden || !mouseRotationEnabled) {
      lastPointer = null;
      return;
    }
    if (lastPointer) {
      userYaw += (event.clientX - lastPointer.x) * 0.008;
      userPitch = clampPitch(userPitch + (event.clientY - lastPointer.y) * 0.006);
    }
    lastPointer = { x: event.clientX, y: event.clientY };
  });

  window.addEventListener('blur', () => {
    lastPointer = null;
  });
  document.addEventListener('mouseleave', () => {
    lastPointer = null;
  });

  window.addEventListener('keydown', (event) => {
    if (!startOverlay.hidden) return;
    if (event.key === 'r' || event.key === 'R') {
      setMouseRotation(!mouseRotationEnabled);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      userYaw -= 0.12;
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      userYaw += 0.12;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      userPitch = clampPitch(userPitch - 0.1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      userPitch = clampPitch(userPitch + 0.1);
    }
  });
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
  const regions = stop.targetRegions ?? [[0, 0, 1, 1]];
  const baseIndex = stop.targetIndex ?? 0;
  const anchors = regions.map((_, i) => mindarThree.addAnchor(baseIndex + i));
  const { roots, holder } = mountModel(anchors, stop, gltf.scene);
  const pitchPivot = new THREE.Group();
  const halfHeight = stop.model.heightM / 2;
  pitchPivot.position.y = halfHeight;
  gltf.scene.position.y -= halfHeight;
  pitchPivot.add(gltf.scene);
  const motion = new THREE.Group();
  motion.add(pitchPivot);
  holder.add(motion);
  const actor = createActor(voices);
  const isAnyAnchorVisible = () => anchors.some((a) => a.visible);
  const act = (name) => isAnyAnchorVisible() && actor.play(name);
  actionGreetBtn.addEventListener('click', () => act('greet'));
  actionJumpBtn.addEventListener('click', () => act('jump'));
  if (isMock) {
    window.addEventListener('keydown', (event) => {
      if (event.key === 's' || event.key === 'S') {
        act('greet');
      } else if (event.key === ' ') {
        event.preventDefault();
        act('jump');
      }
    });
  }
  const facing = stop.model.faceCamera === true;
  const facingOffset = THREE.MathUtils.degToRad(stop.model.rotationYDeg ?? 0);
  let snapFacing = true;
  let scanningSince = performance.now();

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

  anchors.forEach((anchor, i) => {
    anchor.onTargetFound = () => {
      roots[i].add(holder);
      snapFacing = true;
      scanningSince = null;
      scanHint.hidden = true;
      console.info('[ar] target found', stop.id, i);
      document.dispatchEvent(new CustomEvent('ar:target-found', { detail: { ...stop, regionIndex: i } }));
    };
    anchor.onTargetLost = () => {
      if (!isAnyAnchorVisible()) {
        scanningSince = performance.now();
        console.info('[ar] target lost', stop.id);
        document.dispatchEvent(new CustomEvent('ar:target-lost', { detail: stop }));
      }
    };
  });

  await mindarThree.start();
  const video = mindarThree.video;
  const filter = createFrameFilter(video.videoWidth, video.videoHeight);
  const loader = mindarThree.controller.inputLoader;
  const load = loader.loadInput.bind(loader);
  loader.loadInput = (input) => load(filter.process(input));

  const track = video.srcObject?.getVideoTracks?.()[0];
  const cam = !isMock && track ? cameraControls(track) : null;
  let torchOn = false;
  let exposureDimmed = false;
  if (cam?.hasTorch) {
    torchToggleBtn.addEventListener('click', () => {
      torchOn = !torchOn;
      cam.setTorch(torchOn).catch(() => {});
      torchToggleBtn.setAttribute('aria-pressed', String(torchOn));
      torchToggleBtn.setAttribute('aria-label', torchOn ? 'Desactivar linterna' : 'Activar linterna');
    });
  }

  let lastHintCheck = 0;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    mixer?.update(dt);
    const p = actor.update(dt, clock.elapsedTime, stop.model.heightM);
    const side = 1 / Math.sqrt(p.squash);
    motion.position.y = p.y;
    motion.scale.set(side, p.squash, side);
    const visible = isAnyAnchorVisible();
    if (facing && visible) {
      faceCamera(holder, camera, facingOffset + userYaw, snapFacing ? 1 : 0.2);
      snapFacing = false;
    } else if (isMock) {
      holder.rotation.y = facingOffset + userYaw;
    }
    pitchPivot.rotation.set((isMock ? userPitch : 0) + p.bow, 0, p.sway);
    const now = performance.now();
    if (!visible && scanningSince !== null && now - scanningSince > 3000 && now - lastHintCheck > 500) {
      lastHintCheck = now;
      const stats = filter.stats();
      if (stats.mean < 0.15 || stats.gain > 2.5) {
        scanHint.textContent = 'Poca luz: busca más iluminación o activa la linterna.';
        if (cam?.hasTorch) torchToggleBtn.hidden = false;
      } else if (stats.clipped > 0.2) {
        scanHint.textContent = 'Hay reflejos: inclina el teléfono.';
        if (cam && !exposureDimmed) {
          exposureDimmed = true;
          cam.dimExposure().catch(() => {});
        }
      } else {
        scanHint.textContent = 'Acércate o aléjate hasta que el póster ocupe ~⅓ de la pantalla.';
      }
      scanHint.hidden = false;
    }
    renderer.render(scene, camera);
  });
}

// The camera must be started from a user tap (iOS), which also unlocks audio for later.
startButton.addEventListener('click', () => {
  startOverlay.hidden = true;
  actionControls.hidden = false;
  if (isMock) {
    mockControls.hidden = false;
    mockHint.hidden = false;
  }
  start().catch(showError);
}, { once: true });
