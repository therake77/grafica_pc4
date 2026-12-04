import * as THREE from 'three';
import { MindARThree } from 'mindar-image-three';
import { loadGLTF } from './loader.js';
import { faceCamera, layoutWallRoot, mountModel } from './placement.js';
import { holderPosition } from './wall-layout.js';
import { createGravitySensor } from './gravity.js';
import { isTap, toNdc } from './raycast.js';
import { createGameIcon } from './game-icon.js';
import { mockWithImage } from './camera-mock.js';
import { createFrameFilter, remapCropTransform } from './frame-filter.js';
import { preferHdCamera, cameraControls } from './camera.js';
import { ACTIONS, createActor } from './actions.js';
import { createDialogPlayer, createLossDebounce, dialogAudioPath, dialogView } from './dialog.js';
import { createStaticVoiceTrigger, createStreamingBgm, unlockAudio } from './audio.js';
import { createFrameThrottle, createOneEuroPoseFilter, createPoseStabilizer } from './pose-stabilizer.js';
import { formatMeters, posterDistanceM, recommendedViewDistanceM } from './framing.js';
import { createHeader, headerView } from './header.js';
import { createGlassTuner } from './glass.js';
import { createFullscreenControl } from './fullscreen.js';
import { createDetectionHaptics } from './haptics.js';
import { createSoundSwitch } from './sound.js';
import { createScanSheet, loadingHint, scanHintDue, scanHintKind, scanHintText } from './scan-sheet.js';
import {
  clearCaptureCanvas,
  computeFallbackPose,
  createCaptureState,
  createTransformState,
  freezeVideoFrame,
  syncCaptureCanvasLayout,
} from './capture.js';

const { stops, targets, initialStopId, tracking, staticBase } = JSON.parse(
  document.getElementById('stop-config').textContent,
);
// /stop/<id> (old QR links) starts loading that stop's guide first; / starts with none.
const initialStop = stops.find((s) => s.id === initialStopId) ?? null;
// The stop whose guide is on screen (or was last). Switches when another stop's poster is detected.
let stop = initialStop ?? stops[0];
const asset = (rel) => staticBase + rel;
// Mute switch (header button, remembered between visits): every sound below is tracked by it.
let storage = null;
try {
  storage = window.localStorage;
} catch {}
const sound = createSoundSwitch({ storage, button: document.getElementById('sound-toggle') });
const voices = {
  greet: sound.track(new Audio(asset('audio/waifu/greet.mp3'))),
  jump: sound.track(new Audio(asset('audio/waifu/jump.mp3'))),
};
const welcomeVoice = sound.track(new Audio(asset('audio/waifu/welcome.mp3')));
welcomeVoice.preload = 'auto';
const photoBgm = createStreamingBgm(asset('audio/bgm/photo-bgm.mp3'));
sound.track(photoBgm.element);
// Phone orientation sensor: keeps the guide upright regardless of the poster's estimated tilt.
const gravity = createGravitySensor();

const arContainer = document.getElementById('ar-container');
const captureCanvas = document.getElementById('capture-canvas');
const startOverlay = document.getElementById('start-overlay');
const startDescription = document.getElementById('start-description');
const startButton = document.getElementById('start-button');
// Header button + recovery after the camera permission prompt (fullscreen.js).
const fullscreen = createFullscreenControl(document, window.screen, document.getElementById('fullscreen-toggle'));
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
const scanSheet = createScanSheet({
  sheet: document.getElementById('scan-sheet'),
  text: document.getElementById('scan-hint'),
});
const debugReadout = document.getElementById('debug-readout');
const torchToggleBtn = document.getElementById('torch-toggle');
const bottomDock = document.getElementById('bottom-dock');
const actionControls = document.getElementById('action-controls');
const actionGreetBtn = document.getElementById('action-greet');
const actionJumpBtn = document.getElementById('action-jump');
const actionReplayBtn = document.getElementById('action-replay');
const dialogBox = document.getElementById('dialog-box');
const dialogText = document.getElementById('dialog-text');
const dialogNextBtn = document.getElementById('dialog-next');
const dialogSkipBtn = document.getElementById('dialog-skip');
const dialogTop = dialogBox.querySelector('.dialog-top');
const dialogGuide = document.getElementById('dialog-guide');
const dialogGuideName = document.getElementById('dialog-guide-name');
const dialogStatus = document.getElementById('dialog-status');
const dialogCount = document.getElementById('dialog-count');
const dialogActions = dialogBox.querySelector('.dialog-actions');
const captureBtn = document.getElementById('capture-btn');
const returnCameraBtn = document.getElementById('return-camera-btn');
const header = createHeader({
  root: document.getElementById('app-header'),
  overline: document.getElementById('app-header-overline'),
  title: document.getElementById('app-header-title'),
});
const calPanel = document.getElementById('calibration-panel');
const calStop = document.getElementById('cal-stop');
const calW = document.getElementById('cal-w');
const calH = document.getElementById('cal-h');
const calSummary = document.getElementById('cal-summary');
const calToggle = document.getElementById('cal-toggle');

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
// ?scanhint=lowlight | lowlight-notorch | glare: forces that scan hint so the scan sheet can be
// reviewed on a desktop or in ?mock, where the light check does not run. "lowlight" also shows the
// torch button (as on Android), "lowlight-notorch" is what iOS Safari shows. It still waits for
// 3 s without a poster in view, like the real hint.
const forcedScanHint = searchParams.get('scanhint');
const forcedScanKind = { lowlight: 'lowlight', 'lowlight-notorch': 'lowlight', glare: 'glare' }[forcedScanHint] ?? null;

/*
 * ?calibrate: on-screen panel to set the detected poster's printed width and the height of its
 * bottom edge, applied live. Values are kept on this phone (localStorage) and only used with
 * ?calibrate; "Copiar valores" exports them to put into stops.json.
 */
const isCalibrating = searchParams.has('calibrate');
const CALIBRATION_KEY = 'ar:calibration';
const configured = new Map(stops.map((s) => [s.id, { w: s.posterWidthM, h: s.posterBottomHeightM }]));
const calibration = isCalibrating ? JSON.parse(localStorage.getItem(CALIBRATION_KEY) || '{}') : {};
for (const s of stops) {
  const c = calibration[s.id];
  if (c?.posterWidthM > 0) s.posterWidthM = c.posterWidthM;
  if (c?.posterBottomHeightM >= 0) s.posterBottomHeightM = c.posterBottomHeightM;
}
// ?mock&poster=<id> picks which stop's poster is fed to MindAR instead of the camera. The guide
// still starts as in the real app and switches only when that poster is detected.
const mockStop = stops.find((s) => s.id === searchParams.get('poster')) ?? stop;
let mockPosterIndex = stops.indexOf(mockStop);
const framingHint = () => {
  const d = recommendedViewDistanceM(stop);
  return d
    ? `Párate a unos ${formatMeters(d)} del póster y apúntalo con el teléfono vertical.`
    : 'Apunta al póster con el teléfono vertical.';
};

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
  mockController = mockWithImage(asset(mockStop.targetImage), initialScale);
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

// One download per model file, shared by every stop that uses it.
const modelCache = new Map();
const loadModel = (src) => {
  if (!modelCache.has(src)) modelCache.set(src, loadGLTF(asset(src)));
  return modelCache.get(src);
};
loadModel(stop.model.src).catch(() => {});

async function start() {
  const mindarThree = new MindARThree({
    container: arContainer,
    imageTargetSrc: asset(targets),
    maxTrack: 1,
    ...tracking,
  });
  const { renderer, scene, camera } = mindarThree;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbff, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-0.5, 1, 1);
  scene.add(sun);

  // Every stop's poster lives in the one shared .mind: stop.targetIndex (+ region offset).
  const anchorEntries = stops.flatMap((st) =>
    (st.targetRegions ?? [[0, 0, 1, 1]]).map((_, region) => ({
      stop: st,
      region,
      anchor: mindarThree.addAnchor(st.targetIndex + region),
    })),
  );
  const anchors = anchorEntries.map((e) => e.anchor);

  const stabilizedRoot = new THREE.Group();
  stabilizedRoot.visible = false;
  scene.add(stabilizedRoot);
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

  /*
   * Gyroscope path (phones that report a heading, i.e. have a gyroscope; ?gyro=0 turns it off).
   * The tracker gives the poster's pose relative to the camera ~15 times a second, and that pose
   * changes as soon as the phone turns. Turning it into a room-fixed frame with the phone's
   * orientation at the moment the camera frame was taken leaves a pose that barely changes (the
   * poster is on a wall), so it can be smoothed hard without lag. Each rendered frame then turns it
   * back with the phone's current orientation, so the guide follows the phone's turns at the sensor's
   * rate instead of trailing behind the tracker.
   */
  const gyroAllowed = searchParams.get('gyro') !== '0';
  // How old a camera frame is, both when the tracker reads it and when it is on screen
  // (?latency=<ms> to tune on a phone).
  const cameraLatencyMs = Number(searchParams.get('latency') ?? 40);
  // MindAR's own filter, while the gyroscope path is on: light, since the smoothing happens later.
  const GYRO_MINDAR_FILTER = { minCutOff: 0.005, beta: 0.1 };
  const worldFilter = createOneEuroPoseFilter();
  let worldPose = null;
  let poseInWorld = false; // which frame the filters hold right now
  let frameLoadedMs = 0; // when the tracker took the frame it is working on
  let measuredAtMs = 0; // when the frame behind the current anchor matrices was taken
  let measurementSeq = 0;
  let fedSeq = -1;
  let mindarFilterLight = false;
  const qMeasured = new THREE.Quaternion();
  const qNowInv = new THREE.Quaternion();
  const gyroActive = () => gyroAllowed && gravity.hasOrientation();
  const resetPose = () => {
    poseStabilizer.reset();
    worldFilter.reset();
    worldPose = null;
    fedSeq = -1;
  };

  /*
   * Gravity alignment. `upright` sits at the poster centre with its axes = (poster right made
   * horizontal, true up from the phone's sensor, poster normal made horizontal). Guides hang from it,
   * so `model.position` / the floor drop are measured along true vertical, and faceCamera turns
   * around true vertical. Without sensor data it stays aligned with the poster (identity).
   */
  const upright = new THREE.Group();
  stabilizedRoot.add(upright);
  const upWorld = new THREE.Vector3();
  const upSmoothed = new THREE.Vector3();
  let haveUp = false;
  let uprightCorrectionDeg = null; // angle between the poster's "up" and true up (?debug)
  const upLocal = new THREE.Vector3();
  const outH = new THREE.Vector3();
  const rightH = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const invRootQuat = new THREE.Quaternion();
  const alignUpright = () => {
    const up = gravity.up();
    if (!up) return;
    upWorld.set(up[0], up[1], up[2]).normalize(); // MindAR's camera sits at the origin unrotated
    if (!haveUp) upSmoothed.copy(upWorld);
    else upSmoothed.lerp(upWorld, 0.25).normalize();
    haveUp = true;
    invRootQuat.copy(stabilizedRoot.quaternion).invert();
    upLocal.copy(upSmoothed).applyQuaternion(invRootQuat);
    uprightCorrectionDeg = THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.max(-1, upLocal.y))));
    outH.set(0, 0, 1).addScaledVector(upLocal, -upLocal.z); // poster normal minus its vertical part
    if (outH.lengthSq() < 0.04) {
      upright.quaternion.identity(); // poster nearly horizontal: no sensible "wall" frame
      return;
    }
    outH.normalize();
    rightH.crossVectors(upLocal, outH);
    basis.makeBasis(rightH, upLocal, outH);
    upright.quaternion.setFromRotationMatrix(basis);
  };

  /*
   * Themed icons (stops.json "gameIcon") in front of the poster centre, tapped by raycast. They hang
   * from `upright` (units = meters), so they follow the poster with the same smoothing as the guide.
   */
  const icons = new Map(); // stop id -> icon
  for (const st of stops) {
    if (!st.gameIcon) continue;
    loadModel(st.gameIcon)
      .then((gltf) => {
        const icon = createGameIcon(gltf);
        icon.group.position.set(0, 0, 0.2);
        icon.group.visible = false;
        upright.add(icon.group);
        icons.set(st.id, icon);
      })
      .catch((err) => console.error('[ar] game icon failed', st.id, err));
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let tapStart = null;
  arContainer.addEventListener('pointerdown', (event) => {
    tapStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  arContainer.addEventListener('pointercancel', () => {
    tapStart = null;
  });
  arContainer.addEventListener('pointerup', (event) => {
    const down = tapStart;
    tapStart = null;
    if (!down || down.id !== event.pointerId || !isTap(down, { x: event.clientX, y: event.clientY })) return;
    // The raycaster also hits hidden objects: ignore taps while the poster is not on screen.
    if (!startOverlay.hidden || !stabilizedRoot.visible) return;
    const ndc = toNdc(event.clientX, event.clientY, renderer.domElement.getBoundingClientRect());
    raycaster.setFromCamera(pointer.set(ndc.x, ndc.y), camera);
    const icon = icons.get(stop.id);
    if (!icon) return;
    icon.group.updateWorldMatrix(true, true);
    if (raycaster.intersectObject(icon.group, true).length === 0) return;
    icon.collect();
    console.info('[ar] icon tapped', stop.id);
  });

  /*
   * A guide = one stop's model, fitted and placed for that stop's poster. Built the first
   * time its poster is seen (or up front for the starting stop), then kept.
   * Models are cloned from the shared glTF; skinned models would need SkeletonUtils.clone.
   */
  const buildGuide = async (st) => {
    const gltf = await loadModel(st.model.src);
    const model = gltf.scene.clone(true);
    // model.hideNodes: parts to drop before sizing, e.g. a figurine's display stand ("base").
    for (const name of st.model.hideNodes ?? []) {
      const node = model.getObjectByName(name);
      if (node) node.removeFromParent();
      else console.warn(`[ar] ${st.id}: hideNodes "${name}" not found in ${st.model.src}`);
    }
    const stopAnchors = anchorEntries.filter((e) => e.stop === st).map((e) => e.anchor);
    const mounted = mountModel(stopAnchors, st, model);
    mounted.holder.removeFromParent(); // lives under stabilizedRoot while it is the current guide

    const pivot = new THREE.Group();
    const half = st.model.heightM / 2;
    pivot.position.y = half;
    model.position.y -= half;
    pivot.add(model);
    const motionGroup = new THREE.Group();
    motionGroup.add(pivot);
    mounted.holder.add(motionGroup);

    let guideMixer = null;
    if (st.model.animation) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, st.model.animation);
      if (clip) {
        guideMixer = new THREE.AnimationMixer(model);
        guideMixer.clipAction(clip).play();
      } else {
        console.warn(
          `[ar] ${st.id}: animation "${st.model.animation}" not found; available:`,
          gltf.animations.map((a) => a.name),
        );
      }
    }
    return {
      stop: st,
      roots: mounted.roots,
      holder: mounted.holder,
      defaultHolderPosition: mounted.holder.position.clone(),
      pitchPivot: pivot,
      motion: motionGroup,
      mixer: guideMixer,
      facing: st.model.faceCamera === true,
      facingOffset: THREE.MathUtils.degToRad(st.model.rotationYDeg ?? 0),
    };
  };
  const guidePromises = new Map();
  const readyGuides = new Map();
  const failedGuides = new Set();
  const ensureGuide = (st) => {
    if (!guidePromises.has(st.id)) {
      const promise = buildGuide(st).then((g) => {
        readyGuides.set(st.id, g);
        console.info('[ar] guide ready', st.id);
        return g;
      });
      promise.catch((err) => {
        failedGuides.add(st.id);
        console.error('[ar] guide failed', st.id, err);
      });
      guidePromises.set(st.id, promise);
    }
    return guidePromises.get(st.id);
  };

  // The current guide's parts. activate() points them at another stop's guide.
  let guide = null;
  let roots;
  let holder;
  let defaultHolderPosition;
  let pitchPivot;
  let motion;
  let mixer;
  let facing;
  let facingOffset;
  let snapFacing = true;
  let scanningSince = performance.now();
  // False until a stop has been announced (a poster detected, or /stop/<id> / mock). Until then the
  // starting guide is only a placeholder and must not be calibrated by mistake.
  let stopShown = false;

  const actor = createActor(voices);
  const isAnyAnchorVisible = () => anchors.some((a) => a.visible);
  const canAct = () => isMock || captureState.isCaptured() || isAnyAnchorVisible();
  const act = (name) => {
    if (!canAct() || isTalking()) return false;
    const started = actor.play(name);
    if (started && photoBgm.isPlaying()) photoBgm.duck();
    return started;
  };

  Object.values(voices).forEach((voice) => {
    voice.addEventListener('ended', () => {
      if (photoBgm.isPlaying()) photoBgm.unduck();
    });
  });

  /*
   * Dialog: each stop's guide says its lines (stop.dialog) once its entrance ends. Progress is
   * kept per stop: losing the poster pauses it, switching stops pauses the old one, and a stop
   * whose dialog ended offers "Escuchar otra vez" instead of repeating it.
   *
   * The sheet (#dialog-box) always shows the current stop's dialog, as dialogView() describes it:
   * the line while she speaks; "En pausa" while paused, even with the poster out of view; and
   * "Escuchar otra vez" once ended or skipped, only while the poster is in view. It sets the body
   * classes other parts of the UI read: is-talking, is-dialog-open and is-dialog-paused.
   */
  const dialogs = new Map();
  const dialogLoss = createLossDebounce(700);
  let posterInView = false; // the current stop's poster, with the loss grace time
  let dialogPainted = '';
  const isTalking = () => dialogs.get(stop.id)?.state === 'playing';
  const syncDialog = () => {
    const player = dialogs.get(stop.id);
    const line = player ? stop.dialog[Math.max(0, player.index)] : null;
    let view = player
      ? dialogView({
          state: player.state,
          index: player.index,
          total: player.length,
          lineText: line?.text ?? '',
          hasAudio: line?.hasAudio,
          guideName: stop.guideName,
          muted: sound.isMuted(),
        })
      : null;
    if (captureState.isCaptured() || (view?.state === 'done' && !posterInView)) view = null;
    const body = document.body.classList;
    body.toggle('is-talking', player?.state === 'playing');
    body.toggle('is-dialog-open', view !== null);
    body.toggle('is-dialog-paused', view?.state === 'paused');

    const key = JSON.stringify(view);
    if (key === dialogPainted) return;
    dialogPainted = key;
    const focused = dialogBox.contains(document.activeElement) ? document.activeElement : null;
    dialogBox.hidden = view === null;
    if (!view) return;
    dialogBox.dataset.state = view.state;
    dialogBox.dataset.statusIcon = view.statusIcon ?? 'none';
    dialogTop.hidden = !view.guide;
    dialogGuide.hidden = !view.guide;
    dialogGuideName.textContent = view.guide ?? '';
    if (dialogText.textContent !== view.text) dialogText.textContent = view.text;
    dialogStatus.textContent = view.status;
    dialogCount.textContent = view.counter ?? '';
    dialogCount.hidden = !view.counter;
    dialogSkipBtn.hidden = !view.buttons.skip;
    dialogNextBtn.hidden = !view.buttons.next;
    actionReplayBtn.hidden = !view.buttons.replay;
    const shown = [dialogSkipBtn, dialogNextBtn, actionReplayBtn].filter((b) => !b.hidden);
    dialogActions.hidden = shown.length === 0;
    // Keyboard users keep their place when the button they pressed goes away (Siguiente -> done).
    if (focused?.hidden) shown.at(-1)?.focus({ preventScroll: true });
  };
  sound.subscribe(() => syncDialog()); // "Reproduciendo audio" <-> "Silenciado"
  const dialogFor = (st) => {
    if (!st.dialog?.length) return null;
    if (!dialogs.has(st.id)) {
      dialogs.set(
        st.id,
        createDialogPlayer({
          lines: st.dialog,
          // hasAudio: set by main.py from the files present; lines without one show as subtitles.
          audioSrc: (i) => (st.dialog[i].hasAudio === false ? null : asset(dialogAudioPath(st.id, i))),
          makeAudio: (src) => sound.track(new Audio(src)), // muted clips still pace the subtitles
          onLine: (line) => {
            if (stop !== st) return;
            syncDialog();
            if (line.gesture) actor.play(line.gesture, { silent: true });
          },
          onEnd: (how) => {
            console.info('[ar] dialog', how, st.id);
            if (stop !== st) return;
            syncDialog();
          },
        }),
      );
    }
    return dialogs.get(st.id);
  };
  const pauseDialog = () => {
    dialogs.get(stop.id)?.pause();
    syncDialog();
  };
  /*
   * Entrance before the guide speaks. Placeholder until the real entrance animation exists:
   * a silent bow. Swap the body for a glTF clip (LoopOnce, resolve on the mixer's 'finished').
   */
  const playEntrance = () => {
    actor.play('greet', { silent: true });
    return new Promise((resolve) => setTimeout(resolve, ACTIONS.greet.duration * 1000));
  };
  const entering = new Set();
  const beginStop = (st) => {
    const player = dialogFor(st);
    if (!player || player.state !== 'idle' || entering.has(st.id)) return;
    entering.add(st.id);
    playEntrance().then(() => {
      entering.delete(st.id);
      // Only if the guide is still the one on screen and its poster in view.
      if (stop !== st || player.state !== 'idle' || !canAct() || captureState.isCaptured()) return;
      player.start();
      syncDialog();
      console.info('[ar] dialog started', st.id);
    });
  };
  // Every frame, from the render loop: pause / resume with the poster and keep the sheet in sync.
  const updateDialog = (visible, nowMs) => {
    const player = dialogs.get(stop.id);
    const seen = dialogLoss.update(visible, nowMs);
    posterInView = seen !== 'lost';
    if (seen === 'visible' && player?.state === 'paused' && !document.hidden) {
      player.resume();
    } else if (seen === 'lost' && player?.state === 'playing') {
      player.pause();
    }
    syncDialog();
  };
  dialogNextBtn.addEventListener('click', () => {
    dialogs.get(stop.id)?.skip();
    syncDialog();
  });
  dialogSkipBtn.addEventListener('click', () => {
    dialogs.get(stop.id)?.stop();
    syncDialog();
  });
  actionReplayBtn.addEventListener('click', () => {
    const player = dialogs.get(stop.id);
    if (!player || !canAct() || captureState.isCaptured()) return;
    player.start();
    syncDialog();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseDialog();
  });

  const staticVoice = createStaticVoiceTrigger({
    stableDelayMs: 300,
    cooldownMs: 5000,
    onTrigger: () => {
      if (stop.dialog?.length) {
        beginStop(stop);
        return;
      }
      welcomeVoice.currentTime = 0;
      welcomeVoice.play().catch(() => {});
      console.info('[ar] welcome voice played', stop.id);
    },
  });

  actionGreetBtn.addEventListener('click', () => act('greet'));
  actionJumpBtn.addEventListener('click', () => act('jump'));

  window.addEventListener('keydown', (event) => {
    if (!startOverlay.hidden) return;
    if (event.target?.closest?.('input')) return;
    if (isMock && (event.key === 'r' || event.key === 'R')) {
      setMouseRotation(!mouseRotationEnabled);
      return;
    }
    if (event.key === 'n' || event.key === 'N') {
      dialogs.get(stop.id)?.skip();
      return;
    }
    if (isMock && (event.key === 'p' || event.key === 'P')) {
      // Next stop's poster in front of the simulated camera.
      mockPosterIndex = (mockPosterIndex + 1) % stops.length;
      const next = stops[mockPosterIndex];
      mockController.setImage(asset(next.targetImage)).catch(showError);
      console.info('[ar] mock poster', next.id);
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

  const announce = () => {
    stopShown = true;
    document.title = stop.name;
    scanSheet.hide();
    if (isCalibrating) renderCalibration();
  };
  const activate = (next, { quiet = false } = {}) => {
    if (guide === next) {
      // The quiet starting guide turned out to be the detected stop: announce it now.
      if (!quiet && !stopShown) announce();
      return;
    }
    const switching = guide !== null;
    if (guide) guide.holder.removeFromParent();
    pauseDialog(); // the old stop's dialog waits until its poster is seen again
    guide = next;
    ({ stop } = next);
    ({ roots, holder, defaultHolderPosition, pitchPivot, motion, mixer, facing, facingOffset } = next);
    holder.position.copy(defaultHolderPosition);
    holder.scale.setScalar(1);
    holder.rotation.y = facingOffset;
    pitchPivot.rotation.set(0, 0, 0);
    upright.add(holder);
    resetPose();
    snapFacing = true;
    if (!quiet) announce();
    if (switching) staticVoice.onTargetLost(); // greet again at the new stop
    dialogLoss.reset();
    syncDialog();
    if (isCalibrating) renderCalibration();
    console.info('[ar] guide shown', stop.id);
  };
  // Re-places a built guide after its stop's poster size or height changed (live calibration).
  const relayout = (st) => {
    const g = readyGuides.get(st.id);
    if (!g) return;
    const regions = st.targetRegions ?? [[0, 0, 1, 1]];
    g.roots.forEach((root, r) => layoutWallRoot(root, st, regions[r]));
    g.defaultHolderPosition.set(...holderPosition(st));
    if (g === guide && !captureState.isCaptured()) {
      holder.position.copy(defaultHolderPosition);
      resetPose();
    }
  };
  const cm = (m) => Math.round(m * 1000) / 10;
  function renderCalibration() {
    calPanel.querySelectorAll('input, button[data-cal], #cal-reset').forEach((el) => {
      el.disabled = !stopShown;
    });
    if (!stopShown) {
      calStop.textContent = 'apunta a un póster';
      calSummary.textContent = '';
      calW.value = '';
      calH.value = '';
      return;
    }
    calStop.textContent = stop.name;
    calSummary.textContent = `· ${cm(stop.posterWidthM)} / ${cm(stop.posterBottomHeightM ?? 0)} cm`;
    if (document.activeElement !== calW) calW.value = cm(stop.posterWidthM);
    if (document.activeElement !== calH) calH.value = cm(stop.posterBottomHeightM ?? 0);
  }
  const setCalibration = (key, valueCm) => {
    if (!stopShown || !Number.isFinite(valueCm)) return;
    const st = stop;
    if (key === 'w') st.posterWidthM = Math.min(300, Math.max(5, valueCm)) / 100;
    else st.posterBottomHeightM = Math.min(400, Math.max(0, valueCm)) / 100;
    calibration[st.id] = { posterWidthM: st.posterWidthM, posterBottomHeightM: st.posterBottomHeightM };
    localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
    relayout(st);
    renderCalibration();
  };
  if (isCalibrating) {
    calPanel.querySelectorAll('button[data-cal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.cal;
        const current = key === 'w' ? cm(stop.posterWidthM) : cm(stop.posterBottomHeightM ?? 0);
        setCalibration(key, Math.round((current + Number(btn.dataset.step)) * 10) / 10);
      });
    });
    calW.addEventListener('change', () => setCalibration('w', parseFloat(calW.value)));
    calH.addEventListener('change', () => setCalibration('h', parseFloat(calH.value)));
    document.getElementById('cal-reset').addEventListener('click', () => {
      const orig = configured.get(stop.id);
      stop.posterWidthM = orig.w;
      stop.posterBottomHeightM = orig.h;
      delete calibration[stop.id];
      localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
      relayout(stop);
      renderCalibration();
    });
    document.getElementById('cal-copy').addEventListener('click', async () => {
      const text = JSON.stringify(calibration, null, 2);
      try {
        await navigator.clipboard.writeText(text);
        document.getElementById('cal-copy').textContent = 'Copiado ✓';
        setTimeout(() => (document.getElementById('cal-copy').textContent = 'Copiar valores'), 1500);
      } catch {
        window.prompt('Copia los valores:', text);
      }
    });
    // "Ocultar" folds the card into a small tab (remembered on this phone) so it doesn't hide the guide.
    const COLLAPSED_KEY = 'ar:calibration-collapsed';
    const setCollapsed = (collapsed) => {
      calPanel.classList.toggle('collapsed', collapsed);
      calToggle.textContent = collapsed ? 'Mostrar' : 'Ocultar';
      calToggle.setAttribute('aria-expanded', String(!collapsed));
      localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
    };
    calToggle.addEventListener('click', () => setCollapsed(!calPanel.classList.contains('collapsed')));
    setCollapsed(localStorage.getItem(COLLAPSED_KEY) === '1');
    document.body.classList.add('is-calibrating');
    calPanel.hidden = false;
    renderCalibration();
  }

  // Some guide is always current (photo mode needs one even before any poster is seen).
  activate(await ensureGuide(stop), { quiet: !initialStop });

  const haptics = createDetectionHaptics(navigator.vibrate?.bind(navigator));
  anchorEntries.forEach(({ anchor, stop: st, region }) => {
    anchor.onTargetFound = () => {
      if (captureState.shouldIgnoreTrackingCallbacks()) return;
      haptics.found(st.id, performance.now());
      if (!stabilizedRoot.visible) resetPose();
      snapFacing = true;
      scanningSince = null;
      scanSheet.hide();
      actionControls.hidden = false;
      ensureGuide(st).catch(() => {});
      console.info('[ar] target found', st.id, region);
      document.dispatchEvent(new CustomEvent('ar:target-found', { detail: { ...st, regionIndex: region } }));
    };
    anchor.onTargetLost = () => {
      if (captureState.shouldIgnoreTrackingCallbacks()) return;
      if (!isAnyAnchorVisible()) {
        stabilizedRoot.visible = false;
        resetPose();
        staticVoice.onTargetLost();
        haptics.lost(performance.now());
        scanningSince = performance.now();
        actionControls.hidden = true;
        console.info('[ar] target lost', st.id);
        document.dispatchEvent(new CustomEvent('ar:target-lost', { detail: st }));
      }
    };
  });

  await mindarThree.start();
  fullscreen.cameraReady();
  const video = mindarThree.video;
  const controller = mindarThree.controller;
  const filter = createFrameFilter(video.videoWidth, video.videoHeight, {
    dualPass: !isMock,
    cropRatio: 0.5,
    unsharp: 0.5,
    gamma: 1,
    contrast: 1,
  });
  // Adaptive glass: header and sheets get more transparent as the camera image gets darker.
  const glass = createGlassTuner(document.documentElement);
  setInterval(() => glass.update(filter.stats().mean), 300);
  const loader = controller.inputLoader;
  const load = loader.loadInput.bind(loader);
  loader.loadInput = (input) => {
    frameLoadedMs = performance.now();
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
  // ?scanhint=lowlight shows the button without a torch, only to check how it looks.
  const torchAvailable = cam?.hasTorch || forcedScanHint === 'lowlight';
  if (torchAvailable) {
    // The visible "Linterna" label names the button; aria-pressed carries on/off.
    torchToggleBtn.addEventListener('click', () => {
      torchOn = !torchOn;
      if (cam?.hasTorch) cam.setTorch(torchOn).catch(() => {});
      torchToggleBtn.setAttribute('aria-pressed', String(torchOn));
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
    if (data?.type === 'updateMatrix' && data.worldMatrix) {
      measuredAtMs = frameLoadedMs;
      measurementSeq++;
      if (!mindarFilterLight && gyroActive()) {
        for (const st of controller.trackingStates ?? []) {
          st.filter.minCutOff = GYRO_MINDAR_FILTER.minCutOff;
          st.filter.beta = GYRO_MINDAR_FILTER.beta;
        }
        mindarFilterLight = true;
        console.info('[ar] gyro path on');
      }
    }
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
    // Tracked only if the visible poster's guide is the one on screen (not still loading).
    const tracked = activeIdx !== -1 && anchorEntries[activeIdx].stop === stop;
    const region = tracked ? anchorEntries[activeIdx].region : 0;
    captureState.capture({ tracked, regionIndex: region });
    pauseDialog();

    document.body.classList.add('is-captured');
    loopSettlePromise = waitForLoopStop();
    controller.stopProcessVideo();
    mindarThree.ui?.hideScanning?.();
    scanSheet.hide();
    torchToggleBtn.hidden = true;

    frozenRoot = new THREE.Group();
    scene.add(frozenRoot);

    if (tracked) {
      const sourceRoot = stabilizedRoot.visible ? upright : roots[region];
      sourceRoot.updateWorldMatrix(true, false); // include parents: upright hangs from stabilizedRoot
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
      upright.add(holder);
      resetPose();
      pitchPivot.rotation.set(0, 0, 0);
      captureTransform.reset();

      snapFacing = true;
      scanningSince = performance.now();

      mockControls.hidden = true;
      returnCameraBtn.hidden = true;
      captureBtn.hidden = false;
      actionControls.hidden = true;
      if (torchRevealed && torchAvailable) {
        torchToggleBtn.hidden = false;
      }

      mindarThree.ui?.showScanning?.();
      controller.processVideo(video);
    } finally {
      exiting = false;
    }
  };

  if (!isMock) {
    // Photo mode is not offered in the tour: its button stays hidden (set captureBtn.hidden = false to bring it back).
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
      `parada: ${stop.id} · guía completo desde: ${f(recommendedViewDistanceM(stop))}`,
      `vertical: ${uprightCorrectionDeg == null ? 'sin sensor (usa el póster)' : `sensor, corrige ${uprightCorrectionDeg.toFixed(1)}°`}`,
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
    // Only the current stop's icon shows (stabilizedRoot hides it while no poster is on screen).
    icons.forEach((icon, id) => {
      icon.group.visible = id === stop.id && !captureState.isCaptured();
      if (icon.group.visible) icon.update(dt);
    });
    const p = actor.update(dt, clock.elapsedTime, stop.model.heightM, { talking: isTalking() });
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
    let visible = false;
    let activeRoot = null;
    if (activeIdx !== -1) {
      const entry = anchorEntries[activeIdx];
      const ready = readyGuides.get(entry.stop.id);
      if (ready) {
        activate(ready);
        activeRoot = roots[entry.region];
        visible = true;
      } else {
        ensureGuide(entry.stop).catch(() => {});
        const hint = loadingHint(entry.stop.name, failedGuides.has(entry.stop.id));
        scanSheet.show(hint.kind, hint.text);
      }
    }
    if (visible) {
      // Recompute from MindAR's current anchor matrix: matrixWorld is otherwise only refreshed when
      // a frame is drawn, and while a poster is lost MindAR sets its anchor to an all-zero matrix.
      // Reading that stale zero matrix gave scale 0 and a NaN rotation, which stuck in the stabilizer
      // and hid the guide when returning to a stop seen before.
      activeRoot.updateWorldMatrix(true, false);
      activeRoot.matrixWorld.decompose(rawPos, rawQuat, rawScale);
      const poseUsable =
        rawScale.x > 1e-9 && Number.isFinite(rawQuat.x + rawQuat.y + rawQuat.z + rawQuat.w + rawPos.x + rawPos.y + rawPos.z);
      if (!poseUsable) visible = false;
    }
    if (visible) {
      const useWorld = mindarFilterLight && gyroActive();
      if (useWorld !== poseInWorld) {
        resetPose();
        poseInWorld = useWorld;
      }
      let next;
      if (useWorld) {
        qMeasured.fromArray(gravity.orientationAt(measuredAtMs - cameraLatencyMs));
        rawPos.applyQuaternion(qMeasured);
        rawQuat.premultiply(qMeasured);
        if (measurementSeq !== fedSeq || !worldPose) {
          fedSeq = measurementSeq;
          worldPose = worldFilter.update(rawPos, rawQuat, rawScale, measuredAtMs / 1000);
        }
        next = poseStabilizer.update(worldPose.position, worldPose.quaternion, worldPose.scale, dt);
      } else {
        next = poseStabilizer.update(rawPos, rawQuat, rawScale, dt);
      }
      stabilizedRoot.position.set(next.position.x, next.position.y, next.position.z);
      stabilizedRoot.quaternion.set(next.quaternion.x, next.quaternion.y, next.quaternion.z, next.quaternion.w);
      stabilizedRoot.scale.set(next.scale.x, next.scale.y, next.scale.z);
      if (useWorld) {
        // Back into the camera's frame with where the phone pointed when the frame on screen was taken
        // (the video is ~cameraLatencyMs old). Using "now" would put the guide ahead of the image and
        // make her shake against the poster when the hand trembles.
        qNowInv.fromArray(gravity.orientationAt(performance.now() - cameraLatencyMs)).invert();
        stabilizedRoot.position.applyQuaternion(qNowInv);
        stabilizedRoot.quaternion.premultiply(qNowInv);
      }
      alignUpright();
      stabilizedRoot.visible = true;
      // Entrance + dialog start once the poster has been in view for a moment. Not "once the pose is
      // still": a hand-held phone never keeps the pose still, so that only happened in photo mode.
      staticVoice.update({ visible: true, poseChanged: false, nowMs: now });
      const d = isDebug ? posterDistanceM(rawPos, rawScale.x) : null;
      // Distances under 5 cm are not real readings: skip them.
      if (d != null && d > 0.05) {
        if (range.now == null) range.found = d;
        range.now = d;
        range.min = Math.min(range.min, d);
        range.max = Math.max(range.max, d);
      }
    } else {
      stabilizedRoot.visible = false;
      staticVoice.update({ visible: false, poseChanged: true, nowMs: now });
      if (scanHintDue(now, scanningSince, lastHintCheck)) {
        lastHintCheck = now;
        // The light check needs the real camera: ?mock always gets the framing hint.
        const kind = forcedScanKind ?? scanHintKind(isMock ? null : filter.stats());
        if (kind === 'lowlight' && torchAvailable) {
          torchRevealed = true;
          torchToggleBtn.hidden = false;
        } else if (kind === 'glare' && cam && !exposureDimmed) {
          exposureDimmed = true;
          cam.dimExposure().catch(() => {});
        }
        scanSheet.show(kind, scanHintText(kind, framingHint()));
      }
      if (range.now != null) range.lost = range.now;
      range.now = null;
    }
    paintDebug(now);
    updateDialog(visible, now);
    const seenStop = activeIdx === -1 ? null : anchorEntries[activeIdx].stop;
    const loading = seenStop !== null && !readyGuides.has(seenStop.id);
    header.update(
      headerView({
        phase: visible ? 'viewing' : loading ? 'loading' : 'scanning',
        stopName: loading ? seenStop.name : stop.name,
        dialogState: dialogs.get(stop.id)?.state,
      }),
    );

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
    // First, while the tap still counts as a user gesture. Not in ?mock (desktop dev tools).
    if (!isMock) fullscreen.begin().then((ok) => console.info('[ar] fullscreen', ok ? 'on' : 'unavailable'));
    startOverlay.hidden = true;
    bottomDock.hidden = false;
    unlockAudio(welcomeVoice);
    // ?sensor=0: for computers whose motion sensor doesn't share the webcam's axes (guide lies sideways).
    if (searchParams.get('sensor') !== '0') {
      gravity.start().then((ok) => console.info('[ar] gravity sensor', ok ? 'on' : 'unavailable'));
    }
    if (isMock) {
      actionControls.hidden = false;
      mockControls.hidden = false;
      mockHint.hidden = false;
    }
    start().catch(showError);
  },
  { once: true },
);
