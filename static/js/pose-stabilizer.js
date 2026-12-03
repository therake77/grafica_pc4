function quatAngle(a, b) {
  const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return 2 * Math.acos(Math.min(1, dot));
}

function quatSlerp(a, b, t) {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let s0;
  let s1;
  if (dot > 0.9995) {
    s0 = 1 - t;
    s1 = t;
  } else {
    const theta = Math.acos(Math.min(1, dot));
    const sinT = Math.sin(theta);
    s0 = Math.sin((1 - t) * theta) / sinT;
    s1 = Math.sin(t * theta) / sinT;
  }
  const x = s0 * a.x + s1 * bx;
  const y = s0 * a.y + s1 * by;
  const z = s0 * a.z + s1 * bz;
  const w = s0 * a.w + s1 * bw;
  const inv = 1 / Math.hypot(x, y, z, w);
  return { x: x * inv, y: y * inv, z: z * inv, w: w * inv };
}

function vecLerp(a, b, t) {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function stepAlpha(baseAlpha, dt) {
  const clamped = Math.min(Math.max(dt || 1 / 30, 1 / 240), 0.25);
  return 1 - Math.pow(1 - baseAlpha, clamped * 30);
}

export function createPoseStabilizer({
  posDeadzoneM = 0.004,
  rotDeadzoneRad = (1.0 * Math.PI) / 180,
  scaleDeadzoneRel = 0.015,
  lerpAlpha = 0.22,
  slerpAlpha = 0.22,
} = {}) {
  let initialized = false;
  let targetPos = null;
  let targetQuat = null;
  let targetScale = null;
  let curPos = null;
  let curQuat = null;
  let curScale = null;

  return {
    reset() {
      initialized = false;
      targetPos = null;
      targetQuat = null;
      targetScale = null;
      curPos = null;
      curQuat = null;
      curScale = null;
    },
    update(pos, quat, scale, dt = 1 / 30) {
      // A degenerate pose (e.g. MindAR's all-zero "lost" matrix: scale 0, NaN rotation) would poison
      // the smoothed state for good. Ignore it and keep the last good pose.
      const usable =
        [pos.x, pos.y, pos.z, quat.x, quat.y, quat.z, quat.w, scale.x, scale.y, scale.z].every(Number.isFinite) &&
        Math.abs(scale.x) > 1e-9;
      if (!usable) {
        if (!initialized) return { position: { ...pos }, quaternion: { ...quat }, scale: { ...scale }, changed: false };
        return { position: { ...curPos }, quaternion: { ...curQuat }, scale: { ...curScale }, changed: false };
      }
      if (!initialized) {
        initialized = true;
        targetPos = { x: pos.x, y: pos.y, z: pos.z };
        targetQuat = { x: quat.x, y: quat.y, z: quat.z, w: quat.w };
        targetScale = { x: scale.x, y: scale.y, z: scale.z };
        curPos = { ...targetPos };
        curQuat = { ...targetQuat };
        curScale = { ...targetScale };
        return { position: { ...curPos }, quaternion: { ...curQuat }, scale: { ...curScale }, changed: true };
      }

      const unitsPerMeter = Math.max(Math.abs(targetScale.x), 1e-6);
      const posDeltaM = Math.hypot(
        pos.x - targetPos.x,
        pos.y - targetPos.y,
        pos.z - targetPos.z,
      ) / unitsPerMeter;
      const rotDelta = quatAngle(quat, targetQuat);
      const scaleDeltaRel = Math.abs(scale.x - targetScale.x) / unitsPerMeter;

      const exceeds =
        posDeltaM >= posDeadzoneM ||
        rotDelta >= rotDeadzoneRad ||
        scaleDeltaRel >= scaleDeadzoneRel;

      if (exceeds) {
        targetPos = { x: pos.x, y: pos.y, z: pos.z };
        targetQuat = { x: quat.x, y: quat.y, z: quat.z, w: quat.w };
        targetScale = { x: scale.x, y: scale.y, z: scale.z };
      }

      const remPosM = Math.hypot(
        targetPos.x - curPos.x,
        targetPos.y - curPos.y,
        targetPos.z - curPos.z,
      ) / unitsPerMeter;
      const remRot = quatAngle(targetQuat, curQuat);
      const remScale = Math.abs(targetScale.x - curScale.x) / unitsPerMeter;

      if (!exceeds && remPosM < 1e-3 && remRot < 2e-3 && remScale < 1e-3) {
        curPos = { ...targetPos };
        curQuat = { ...targetQuat };
        curScale = { ...targetScale };
        return { position: { ...curPos }, quaternion: { ...curQuat }, scale: { ...curScale }, changed: false };
      }

      const lp = stepAlpha(lerpAlpha, dt);
      const sp = stepAlpha(slerpAlpha, dt);
      curPos = vecLerp(curPos, targetPos, lp);
      curQuat = quatSlerp(curQuat, targetQuat, sp);
      curScale = vecLerp(curScale, targetScale, lp);
      return { position: { ...curPos }, quaternion: { ...curQuat }, scale: { ...curScale }, changed: true };
    },
  };
}

export function createFrameThrottle(targetFps = 30) {
  const intervalMs = 1000 / Math.max(1, targetFps);
  let lastMs = -Infinity;
  return {
    intervalMs,
    shouldRun(nowMs) {
      if (nowMs - lastMs < intervalMs) return false;
      lastMs = nowMs;
      return true;
    },
    reset() {
      lastMs = -Infinity;
    },
  };
}
