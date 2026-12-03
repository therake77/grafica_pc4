import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { loadGLTF } from './loader.js';
import { faceCamera, mountModel } from './placement.js';
import { mockWithImage } from './camera-mock.js';
import { createFrameFilter, remapCropTransform } from './frame-filter.js';
import { preferHdCamera, cameraControls } from './camera.js';
import { createActor } from './actions.js';
import { createStaticVoiceTrigger, createStreamingBgm, unlockAudio } from './audio.js';
import { createFrameThrottle, createPoseStabilizer } from './pose-stabilizer.js';
import { formatMeters, posterDistanceM, recommendedViewDistanceM } from './framing.js';
import {
  clearCaptureCanvas,
  computeFallbackPose,
  createCaptureState,
  createTransformState,
  freezeVideoFrame,
  syncCaptureCanvasLayout,
} from './capture.js';

const { stop, tracking, staticBase } = JSON.parse(
  document.getElementById('stop-config').textContent,
);
const asset = (rel) => staticBase + rel;
const voices = {
  greet: new Audio(asset('audio/waifu/greet.mp3')),
  jump: new Audio(asset('audio/waifu/jump.mp3')),
};
const welcomeVoice = new Audio(asset('audio/waifu/welcome.mp3'));
welcomeVoice.preload = 'auto';
const photoBgm = createStreamingBgm(asset('audio/bgm/photo-bgm.mp3'));

const arContainer = document.getElementById('ar-container');
const captureCanvas = document.getElementById('capture-canvas');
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
const rotateLeftBtn = document.getElementById('rotate-left');
const rotateRightBtn = document.getElementById('rotate-right');
const mockRotateToggleBtn = document.getElementById('mock-rotate-toggle');
const mockScaleValue = document.getElementById('mock-scale-value');
const scanHint = document.getElementById('scan-hint');
const debugReadout = document.getElementById('debug-readout');
const torchToggleBtn = document.getElementById('torch-toggle');
const bottomDock = document.getElementById('bottom-dock');
const actionControls = document.getElementById('action-controls');
const actionGreetBtn = document.getElementById('action-greet');
const actionJumpBtn = document.getElementById('action-jump');
const captureBtn = document.getElementById('capture-btn');
const returnCameraBtn = document.getElementById('return-camera-btn');

const showError = (err) => {
  console.error('[ar]', err);
  errorMessage.textContent = `No se pudo iniciar la experiencia AR: ${err?.message ?? err}`;
  errorBox.hidden = false;
};

const formatMockParam = (value) => (Number.isInteger(value) ? value.toFixed(1) : String(Number(value.toFixed(2))));

const syncMockUrl = (scale) => {
  const url = new URL(location.href);
  url.searchParams.set('mock', formatMockParam(scale));
  history.replaceState(null, '', url);
};

const searchParams = new URLSearchParams(location.search);
const mockParam = searchParams.get('mock');
const isMock = mockParam !== null;
const isDebug = searchParams.has('debug');
const viewDistanceM = recommendedViewDistanceM(stop);
const framingHint = viewDistanceM
  ? `Párate a unos ${formatMeters(viewDistanceM)} del póster y apúntalo con el teléfono vertical.`
  : 'Apunta al póster con el teléfono vertical.';

const captureState = createCaptureState();
const captureTransform = createTransformState({ scale: 1.0 });

let mockTransform = null;
let mockController = null;
let mouseRotationEnabled = true;
let lastPointer = null;
let dragPointerId = null;
let lastDrag = null;

const activeTransform = () => {
  if (isMock) return mockTransform;
  if (captureState.isCaptured()) return captureTransform;
  return null;
};

const renderScale = (scale) => {
  mockScaleValue.textContent = `${scale.toFixed(2)}×`;
};

const applyScale = (nextScale) => {
  const transform = activeTransform();
  if (!transform) return;
  const { scale } = transform.setScale(nextScale);
  renderScale(scale);
  if (isMock && mockController) {
    mockController.setScale(scale);
    syncMockUrl(scale);
  }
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

if (!isMock) {
  preferHdCamera();
} else {
  document.body.classList.add('is-mock');
  const parsed = parseFloat(mockParam);
  mockTransform = createTransformState({
    scale: Number.isFinite(parsed) && parsed > 0 ? parsed : 1.0,
  });
  const initialScale = mockTransform.get().scale;
  syncMockUrl(initialScale);
  mockController = mockWithImage(asset(stop.targetImage), initialScale);
  startDescription.textContent = 'Vista de prueba en escritorio sobre póster simulado.';
  mockInstructions.hidden = false;
  mockRotateToggleBtn.hidden = false;
  renderScale(initialScale);
}

mockZoomInBtn.addEventListener('click', () => {
  const t = activeTransform();
  if (t) applyScale(t.get().scale + 0.1);
});

mockZoomOutBtn.addEventListener('click', () => {
  const t = activeTransform();
  if (t) applyScale(t.get().scale - 0.1);
});

rotateLeftBtn.addEventListener('click', () => {
  activeTransform()?.rotateBy(-0.25, 0);
});

rotateRightBtn.addEventListener('click', () => {
  activeTransform()?.rotateBy(0.25, 0);
});

if (isMock) {
  mockRotateToggleBtn.addEventListener('click', () => setMouseRotation(!mouseRotationEnabled));

  window.addEventListener('mousemove', (event) => {
    if (!startOverlay.hidden || !mouseRotationEnabled) {
      lastPointer = null;
      return;
    }
    if (lastPointer) {
      mockTransform.rotateBy(
        (event.clientX - lastPointer.x) * 0.008,
        (event.clientY - lastPointer.y) * 0.006,
      );
    }
    lastPointer = { x: event.clientX, y: event.clientY };
  });

  window.addEventListener('blur', () => {
    lastPointer = null;
  });
  document.addEventListener('mouseleave', () => {
    lastPointer = null;
  });
}

window.addEventListener(
  'wheel',
  (event) => {
    const t = activeTransform();
    if (!t || !startOverlay.hidden || event.deltaY === 0) return;
    event.preventDefault();
    applyScale(t.get().scale + (event.deltaY < 0 ? 0.08 : -0.08));
  },
  { passive: false },
);

arContainer.addEventListener('pointerdown', (event) => {
  const t = activeTransform();
  if (!t || !startOverlay.hidden) return;
  if (event.target.closest('button, [role="toolbar"]')) return;
  if (event.pointerType === 'mouse' && isMock && mouseRotationEnabled) return;
  dragPointerId = event.pointerId;
  lastDrag = { x: event.clientX, y: event.clientY };
  arContainer.setPointerCapture?.(event.pointerId);
});

arContainer.addEventListener('pointermove', (event) => {
  if (dragPointerId !== event.pointerId || !lastDrag) return;
  const t = activeTransform();
  if (!t) return;
  t.rotateBy((event.clientX - lastDrag.x) * 0.008, (event.clientY - lastDrag.y) * 0.006);
  lastDrag = { x: event.clientX, y: event.clientY };
});

const stopDrag = (event) => {
  if (dragPointerId === event.pointerId) {
    dragPointerId = null;
    lastDrag = null;
  }
};
arContainer.addEventListener('pointerup', stopDrag);
arContainer.addEventListener('pointercancel', stopDrag);

const modelPromise = loadGLTF(asset(stop.model.src));
modelPromise.catch(() => {});

async function start() {
  const mindarThree = new MindARThree({
    container: arContainer,
    imageTargetSrc: asset(stop.target),
    maxTrack: 1,
    ...tracking,
  });
  const { renderer, scene, camera } = mindarThree;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbff, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-0.5, 1, 1);
  scene.add(sun);

  const gltf = await modelPromise;
  const regions = stop.targetRegions ?? [[0, 0, 1, 1]];
  const baseIndex = stop.targetIndex ?? 0;
  const anchors = regions.map((_, i) => mindarThree.addAnchor(baseIndex + i));
  const { roots, holder } = mountModel(anchors, stop, gltf.scene);
  const defaultHolderPosition = holder.position.clone();
  const stabilizedRoot = new THREE.Group();
  stabilizedRoot.visible = false;
  scene.add(stabilizedRoot);
  stabilizedRoot.add(holder);
  const poseStabilizer = createPoseStabilizer({
    posDeadzoneM: 0.004,
    rotDeadzoneRad: (1.0 * Math.PI) / 180,
    scaleDeadzoneRel: 0.015,
    lerpAlpha: 0.22,
    slerpAlpha: 0.22,
  });
  const rawPos = new THREE.Vector3();
  const rawQuat = new THREE.Quaternion();
  const rawScale = new THREE.Vector3();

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
  const canAct = () => isMock || captureState.isCaptured() || isAnyAnchorVisible();
  const act = (name) => {
    if (!canAct()) return false;
    const started = actor.play(name);
    if (started && photoBgm.isPlaying()) photoBgm.duck();
    return started;
  };

  Object.values(voices).forEach((voice) => {
    voice.addEventListener('ended', () => {
      if (photoBgm.isPlaying()) photoBgm.unduck();
    });
  });

  const staticVoice = createStaticVoiceTrigger({
    stableDelayMs: 300,
    cooldownMs: 5000,
    onTrigger: () => {
      welcomeVoice.currentTime = 0;
      welcomeVoice.play().catch(() => {});
      console.info('[ar] welcome voice played', stop.id);
    },
  });

  actionGreetBtn.addEventListener('click', () => act('greet'));
  actionJumpBtn.addEventListener('click', () => act('jump'));

  window.addEventListener('keydown', (event) => {
    if (!startOverlay.hidden) return;
    if (isMock && (event.key === 'r' || event.key === 'R')) {
      setMouseRotation(!mouseRotationEnabled);
      return;
    }
    if (event.key === 's' || event.key === 'S') {
      act('greet');
      return;
    }
    if (event.key === ' ' && document.activeElement?.tagName !== 'BUTTON') {
      event.preventDefault();
      act('jump');
      return;
    }
    const t = activeTransform();
    if (!t) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      t.rotateBy(-0.12, 0);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      t.rotateBy(0.12, 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      t.rotateBy(0, -0.1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      t.rotateBy(0, 0.1);
    }
  });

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
      console.warn(
        `[ar] animation "${stop.model.animation}" not found; available:`,
        gltf.animations.map((a) => a.name),
      );
    }
  }

  anchors.forEach((anchor, i) => {
    anchor.onTargetFound = () => {
      if (captureState.shouldIgnoreTrackingCallbacks()) return;
      if (!stabilizedRoot.visible) poseStabilizer.reset();
      snapFacing = true;
      scanningSince = null;
      scanHint.hidden = true;
      actionControls.hidden = false;
      console.info('[ar] target found', stop.id, i);
      document.dispatchEvent(new CustomEvent('ar:target-found', { detail: { ...stop, regionIndex: i } }));
    };
    anchor.onTargetLost = () => {
      if (captureState.shouldIgnoreTrackingCallbacks()) return;
      if (!isAnyAnchorVisible()) {
        stabilizedRoot.visible = false;
        poseStabilizer.reset();
        staticVoice.onTargetLost();
        scanningSince = performance.now();
        actionControls.hidden = true;
        console.info('[ar] target lost', stop.id);
        document.dispatchEvent(new CustomEvent('ar:target-lost', { detail: stop }));
      }
    };
  });

  await mindarThree.start();
  const video = mindarThree.video;
  const controller = mindarThree.controller;
  const filter = createFrameFilter(video.videoWidth, video.videoHeight, {
    dualPass: !isMock,
    cropRatio: 0.5,
    unsharp: 0.5,
    gamma: 1,
    contrast: 1,
  });
  const loader = controller.inputLoader;
  const load = loader.loadInput.bind(loader);
  loader.loadInput = (input) => {
    const isTracking = controller.trackingStates?.some((s) => s.isTracking) ?? false;
    if (isTracking && filter.lastPassCropped()) {
      for (const st of controller.trackingStates) {
        if (st.isTracking && st.currentModelViewTransform) {
          st.currentModelViewTransform = remapCropTransform(st.currentModelViewTransform, filter.cropRatio);
        }
      }
    }
    return load(filter.process(input, { isTracking }));
  };

  const track = video.srcObject?.getVideoTracks?.()[0];
  const cam = !isMock && track ? cameraControls(track) : null;
  let torchOn = false;
  let torchRevealed = false;
  let exposureDimmed = false;
  if (cam?.hasTorch) {
    torchToggleBtn.addEventListener('click', () => {
      torchOn = !torchOn;
      cam.setTorch(torchOn).catch(() => {});
      torchToggleBtn.setAttribute('aria-pressed', String(torchOn));
      torchToggleBtn.setAttribute('aria-label', torchOn ? 'Desactivar linterna' : 'Activar linterna');
    });
  }

  let frozenRoot = null;
  let frozenBaseScale = 1;
  let captureBaseYaw = facingOffset;
  let loopSettlePromise = null;
  let settleWaiters = [];

  const trackIntervalMs = 1000 / 15;
  let lastTrackMs = 0;
  const paceTracking = () => {
    const now = performance.now();
    const wait = trackIntervalMs - (now - lastTrackMs);
    if (wait <= 1) {
      lastTrackMs = now;
      return Promise.resolve();
    }
    return new Promise((resolve) => setTimeout(() => {
      lastTrackMs = performance.now();
      resolve();
    }, wait));
  };
  const origDetectAndMatch = controller._detectAndMatch.bind(controller);
  controller._detectAndMatch = async (...args) => {
    const res = await origDetectAndMatch(...args);
    await paceTracking();
    return res;
  };
  const origTrackAndUpdate = controller._trackAndUpdate.bind(controller);
  controller._trackAndUpdate = async (...args) => {
    const res = await origTrackAndUpdate(...args);
    await paceTracking();
    return res;
  };

  const origOnUpdate = controller.onUpdate;
  controller.onUpdate = (data) => {
    origOnUpdate?.(data);
    if (data?.type === 'processDone' && !controller.processingVideo && settleWaiters.length) {
      const resolvers = settleWaiters.splice(0);
      requestAnimationFrame(() => requestAnimationFrame(() => resolvers.forEach((resolve) => resolve())));
    }
  };

  const waitForLoopStop = () =>
    new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 150);
      settleWaiters.push(done);
    });

  const enterCapture = () => {
    if (isMock || captureState.isCaptured()) return;
    if (!freezeVideoFrame(video, captureCanvas, arContainer)) return;

    const activeIdx = anchors.findIndex((a) => a.visible);
    const tracked = activeIdx !== -1;
    captureState.capture({ tracked, regionIndex: tracked ? activeIdx : 0 });

    document.body.classList.add('is-captured');
    loopSettlePromise = waitForLoopStop();
    controller.stopProcessVideo();
    mindarThree.ui?.hideScanning?.();
    scanHint.hidden = true;
    torchToggleBtn.hidden = true;

    frozenRoot = new THREE.Group();
    scene.add(frozenRoot);

    if (tracked) {
      const sourceRoot = stabilizedRoot.visible ? stabilizedRoot : roots[activeIdx];
      sourceRoot.updateMatrixWorld(true);
      sourceRoot.matrixWorld.decompose(frozenRoot.position, frozenRoot.quaternion, frozenRoot.scale);
      stabilizedRoot.visible = false;
      frozenBaseScale = 1;
      captureBaseYaw = holder.rotation.y;
      holder.position.copy(defaultHolderPosition);
      holder.scale.setScalar(1);
    } else {
      camera.updateMatrixWorld(true);
      const fallback = computeFallbackPose({
        cameraNear: camera.near || 10,
        cameraFovDeg: camera.fov || 45,
        heightM: stop.model.heightM,
      });
      const targetPos = new THREE.Vector3(0, 0, -fallback.distance).applyMatrix4(camera.matrixWorld);
      frozenRoot.position.copy(targetPos);
      camera.getWorldQuaternion(frozenRoot.quaternion);
      frozenBaseScale = fallback.baseScale;
      frozenRoot.scale.setScalar(frozenBaseScale);
      captureBaseYaw = facingOffset;
      holder.position.set(0, fallback.holderOffsetY, 0);
      holder.scale.setScalar(1);
      holder.rotation.y = captureBaseYaw;
    }
    frozenRoot.add(holder);

    captureTransform.reset({ scale: 1.0, yaw: 0, pitch: 0 });
    renderScale(1.0);

    captureBtn.hidden = true;
    returnCameraBtn.hidden = false;
    actionControls.hidden = false;
    mockControls.hidden = false;
    mockRotateToggleBtn.hidden = true;
    photoBgm.play();
  };

  let exiting = false;
  const exitCapture = async () => {
    if (isMock || exiting || !captureState.isCaptured()) return;
    exiting = true;
    try {
      if (loopSettlePromise) {
        await loopSettlePromise;
        loopSettlePromise = null;
      }
      if (!captureState.release()) return;

      document.body.classList.remove('is-captured');
      photoBgm.stop();
      clearCaptureCanvas(captureCanvas);

      if (frozenRoot) {
        frozenRoot.remove(holder);
        scene.remove(frozenRoot);
        frozenRoot = null;
      }

      anchors.forEach((a) => {
        a.visible = false;
        a.group.visible = false;
      });

      holder.position.copy(defaultHolderPosition);
      holder.scale.setScalar(1);
      holder.rotation.y = facingOffset;
      stabilizedRoot.visible = false;
      stabilizedRoot.add(holder);
      poseStabilizer.reset();
      pitchPivot.rotation.set(0, 0, 0);
      captureTransform.reset();

      snapFacing = true;
      scanningSince = performance.now();

      mockControls.hidden = true;
      returnCameraBtn.hidden = true;
      captureBtn.hidden = false;
      actionControls.hidden = true;
      if (torchRevealed && cam?.hasTorch) {
        torchToggleBtn.hidden = false;
      }

      mindarThree.ui?.showScanning?.();
      controller.processVideo(video);
    } finally {
      exiting = false;
    }
  };

  if (!isMock) {
    captureBtn.hidden = false;
    captureBtn.addEventListener('click', enterCapture);
    returnCameraBtn.addEventListener('click', exitCapture);
    window.addEventListener('resize', () => {
      if (captureState.isCaptured()) {
        syncCaptureCanvasLayout(video, captureCanvas, arContainer);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) photoBgm.stop();
    });
  }

  // ?debug: live camera→poster distance, plus where tracking was found/lost, to measure real range.
  const range = { now: null, found: null, lost: null, min: Infinity, max: 0 };
  let lastDebugPaint = 0;
  const paintDebug = (nowMs) => {
    if (!isDebug || nowMs - lastDebugPaint < 200) return;
    lastDebugPaint = nowMs;
    const f = (m) => (m == null || !Number.isFinite(m) ? '—' : `${m.toFixed(2)} m`);
    debugReadout.textContent = [
      `póster: ${f(range.now)}`,
      `detectado a: ${f(range.found)} · perdido a: ${f(range.lost)}`,
      `rango visto: ${f(range.max ? range.min : null)} – ${f(range.max || null)}`,
      `guía completo desde: ${f(viewDistanceM)}`,
    ].join('\n');
  };
  if (isDebug) debugReadout.hidden = false;

  let lastHintCheck = 0;
  let lastRenderedVisible = false;
  const renderThrottle = createFrameThrottle(30);
  const clock = new THREE.Clock();
  renderer.setAnimationLoop((frameTime) => {
    const now = frameTime || performance.now();
    if (!renderThrottle.shouldRun(now)) return;

    const dt = clock.getDelta();
    mixer?.update(dt);
    const p = actor.update(dt, clock.elapsedTime, stop.model.heightM);
    const side = 1 / Math.sqrt(p.squash);
    motion.position.y = p.y;
    motion.scale.set(side, p.squash, side);

    if (!isMock && captureState.isCaptured()) {
      const { scale, yaw, pitch } = captureTransform.get();
      if (captureState.mode() === 'tracked') {
        holder.scale.setScalar(scale);
      } else if (frozenRoot) {
        frozenRoot.scale.setScalar(frozenBaseScale * scale);
      }
      holder.rotation.y = captureBaseYaw + yaw;
      pitchPivot.rotation.set(pitch + p.bow, 0, p.sway);
      renderer.render(scene, camera);
      lastRenderedVisible = true;
      return;
    }

    const activeIdx = anchors.findIndex((a) => a.visible);
    const visible = activeIdx !== -1;
    if (visible) {
      roots[activeIdx].updateMatrixWorld(true);
      roots[activeIdx].matrixWorld.decompose(rawPos, rawQuat, rawScale);
      const next = poseStabilizer.update(rawPos, rawQuat, rawScale, dt);
      stabilizedRoot.position.set(next.position.x, next.position.y, next.position.z);
      stabilizedRoot.quaternion.set(next.quaternion.x, next.quaternion.y, next.quaternion.z, next.quaternion.w);
      stabilizedRoot.scale.set(next.scale.x, next.scale.y, next.scale.z);
      stabilizedRoot.visible = true;
      staticVoice.update({ visible: true, poseChanged: next.changed, nowMs: now });
      if (isDebug) {
        const d = posterDistanceM(rawPos, rawScale.x);
        if (range.now == null) range.found = d;
        range.now = d;
        range.min = Math.min(range.min, d);
        range.max = Math.max(range.max, d);
      }
    } else {
      stabilizedRoot.visible = false;
      staticVoice.update({ visible: false, poseChanged: true, nowMs: now });
      if (range.now != null) range.lost = range.now;
      range.now = null;
    }
    paintDebug(now);

    if (isMock) {
      const { yaw, pitch } = mockTransform.get();
      if (facing && visible) {
        faceCamera(holder, camera, facingOffset + yaw, snapFacing ? 1 : 0.2);
        snapFacing = false;
      } else {
        holder.rotation.y = facingOffset + yaw;
      }
      pitchPivot.rotation.set(pitch + p.bow, 0, p.sway);
      renderer.render(scene, camera);
      lastRenderedVisible = true;
    } else {
      if (facing && visible) {
        faceCamera(holder, camera, facingOffset, snapFacing ? 1 : 0.2);
        snapFacing = false;
      }
      pitchPivot.rotation.set(p.bow, 0, p.sway);

      if (!visible) {
        if (scanningSince !== null && now - scanningSince > 3000 && now - lastHintCheck > 500) {
          lastHintCheck = now;
          const stats = filter.stats();
          if (stats.mean < 0.15 || stats.gain > 2.5) {
            scanHint.textContent = 'Poca luz: busca más iluminación o activa la linterna.';
            if (cam?.hasTorch) {
              torchRevealed = true;
              torchToggleBtn.hidden = false;
            }
          } else if (stats.clipped > 0.2) {
            scanHint.textContent = 'Hay reflejos: inclina el teléfono.';
            if (cam && !exposureDimmed) {
              exposureDimmed = true;
              cam.dimExposure().catch(() => {});
            }
          } else {
            scanHint.textContent = framingHint;
          }
          scanHint.hidden = false;
        }
        if (lastRenderedVisible) {
          renderer.clear();
          lastRenderedVisible = false;
        }
        return;
      }

      renderer.render(scene, camera);
      lastRenderedVisible = true;
    }
  });
}

startButton.addEventListener(
  'click',
  () => {
    startOverlay.hidden = true;
    bottomDock.hidden = false;
    unlockAudio(welcomeVoice);
    if (isMock) {
      actionControls.hidden = false;
      mockControls.hidden = false;
      mockHint.hidden = false;
    }
    start().catch(showError);
  },
  { once: true },
);
