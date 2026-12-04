/* Pure helpers for tapping 3D objects (no Three.js, no DOM), so they can be unit tested. */

// Screen point -> normalized device coordinates (-1..1, y up), relative to the canvas rectangle.
// MindAR makes the canvas larger than the screen to cover it, so the window size would be wrong.
export const toNdc = (clientX, clientY, rect) => ({
  x: ((clientX - rect.left) / rect.width) * 2 - 1,
  y: -((clientY - rect.top) / rect.height) * 2 + 1,
});

// A tap is a press released close to where it started; further than that it is a drag (rotate).
export const isTap = (down, up, maxPx = 10) => Math.hypot(up.x - down.x, up.y - down.y) <= maxPx;
