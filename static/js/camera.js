export function preferHdCamera() {
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) return;
  const original = md.getUserMedia.bind(md);
  md.getUserMedia = (constraints = {}) => {
    const video = typeof constraints.video === 'object' && constraints.video !== null
      ? constraints.video
      : {};
    return original({
      ...constraints,
      video: { ...video, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  };
}

export function cameraControls(track) {
  const caps = track?.getCapabilities?.() ?? {};
  return {
    hasTorch: caps.torch === true,
    setTorch: (on) => track.applyConstraints({ advanced: [{ torch: on }] }),
    dimExposure: () => {
      if (!caps.exposureCompensation) return Promise.resolve();
      const target = caps.exposureCompensation.min / 2;
      return track.applyConstraints({ advanced: [{ exposureCompensation: target }] });
    },
  };
}
