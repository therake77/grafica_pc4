export const MIN_SCALE = 0.1;
export const MAX_SCALE = 2.0;
export const PITCH_LIMIT = 0.7;

export function clampScale(value) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(Number(value).toFixed(2))));
}

export function clampPitch(value) {
  return Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, value));
}

export function createTransformState(initial = {}) {
  let state = {
    scale: clampScale(initial.scale ?? 1.0),
    yaw: initial.yaw ?? 0,
    pitch: clampPitch(initial.pitch ?? 0),
  };

  return {
    get: () => ({ ...state }),
    setScale(next) {
      state = { ...state, scale: clampScale(next) };
      return { ...state };
    },
    zoomBy(delta) {
      return this.setScale(state.scale + delta);
    },
    rotateBy(deltaYaw, deltaPitch = 0) {
      state = {
        ...state,
        yaw: state.yaw + deltaYaw,
        pitch: clampPitch(state.pitch + deltaPitch),
      };
      return { ...state };
    },
    reset(next = {}) {
      state = {
        scale: clampScale(next.scale ?? 1.0),
        yaw: next.yaw ?? 0,
        pitch: clampPitch(next.pitch ?? 0),
      };
      return { ...state };
    },
  };
}

export function computeFallbackPose({ cameraNear = 10, cameraFovDeg = 45, heightM = 1.6, fillRatio = 0.55 } = {}) {
  const distance = Math.max(cameraNear * 10, 1000);
  const fovRad = (cameraFovDeg * Math.PI) / 180;
  const visibleHeight = 2 * distance * Math.tan(fovRad / 2);
  const baseScale = (visibleHeight * fillRatio) / heightM;
  return {
    distance,
    visibleHeight,
    baseScale,
    holderOffsetY: -heightM / 2,
  };
}

export function computeVideoCoverRect({ videoWidth, videoHeight, containerWidth, containerHeight }) {
  if (!(videoWidth > 0 && videoHeight > 0 && containerWidth > 0 && containerHeight > 0)) {
    return { left: 0, top: 0, width: containerWidth || 0, height: containerHeight || 0 };
  }
  const videoAspect = videoWidth / videoHeight;
  const containerAspect = containerWidth / containerHeight;
  let width;
  let height;
  if (videoAspect > containerAspect) {
    height = containerHeight;
    width = height * videoAspect;
  } else {
    width = containerWidth;
    height = width / videoAspect;
  }
  return {
    left: (containerWidth - width) / 2,
    top: (containerHeight - height) / 2,
    width,
    height,
  };
}

export function syncCaptureCanvasLayout(video, canvas, container) {
  if (!video || !canvas || !container) return;
  const rect = computeVideoCoverRect({
    videoWidth: video.videoWidth || canvas.width,
    videoHeight: video.videoHeight || canvas.height,
    containerWidth: container.clientWidth,
    containerHeight: container.clientHeight,
  });
  canvas.style.left = `${rect.left}px`;
  canvas.style.top = `${rect.top}px`;
  canvas.style.width = `${rect.width}px`;
  canvas.style.height = `${rect.height}px`;
}

export function freezeVideoFrame(video, canvas, container) {
  if (!video || !canvas || !video.videoWidth || !video.videoHeight) return false;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  syncCaptureCanvasLayout(video, canvas, container);
  canvas.hidden = false;
  return true;
}

export function clearCaptureCanvas(canvas) {
  if (!canvas) return;
  canvas.hidden = true;
  if (canvas.width > 0 && canvas.height > 0) {
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }
}

export function createCaptureState() {
  let captured = false;
  let mode = null;
  let activeRegionIndex = null;

  return {
    isCaptured: () => captured,
    mode: () => mode,
    activeRegionIndex: () => activeRegionIndex,
    shouldIgnoreTrackingCallbacks: () => captured,
    capture({ tracked, regionIndex = 0 }) {
      if (captured) return null;
      captured = true;
      mode = tracked ? 'tracked' : 'centered';
      activeRegionIndex = tracked ? regionIndex : null;
      return { captured, mode, activeRegionIndex };
    },
    release() {
      if (!captured) return false;
      captured = false;
      mode = null;
      activeRegionIndex = null;
      return true;
    },
  };
}
