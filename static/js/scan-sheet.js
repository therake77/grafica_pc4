/*
 * Scan sheet: the bottom sheet shown while no poster is in view (framing, low light, glare) and
 * while a detected poster's guide is still loading. The hint choice is pure so it can be unit
 * tested; createScanSheet only writes the DOM when something changes, so the aria-live text is
 * not re-announced on every check.
 */

// The hint appears once the camera has searched for this long, and is re-checked at this interval.
export const SCAN_HINT_DELAY_MS = 3000;
export const SCAN_HINT_INTERVAL_MS = 500;

// Thresholds on the frame filter's stats() (normalised luma mean, auto-gain, clipped fraction).
export const LOW_LIGHT_MEAN = 0.15;
export const LOW_LIGHT_GAIN = 2.5;
export const GLARE_CLIPPED = 0.2;

export const SCAN_TEXT = {
  lowlight: 'Poca luz: busca más iluminación o activa la linterna.',
  glare: 'Hay reflejos: inclina el teléfono.',
  failed: 'No se pudo cargar el guía de esta parada.',
};

export const loadingText = (stopName) => `Cargando guía de ${stopName}…`;

/** True when the scanning hint should be (re)computed this frame. */
export function scanHintDue(nowMs, scanningSinceMs, lastCheckMs) {
  return (
    scanningSinceMs !== null &&
    nowMs - scanningSinceMs > SCAN_HINT_DELAY_MS &&
    nowMs - lastCheckMs > SCAN_HINT_INTERVAL_MS
  );
}

/**
 * Which hint to show while searching: 'lowlight', 'glare' or 'framing'. `stats` is the frame
 * filter's stats(), or null when the light check does not run (?mock): then it is always framing.
 */
export function scanHintKind(stats) {
  if (!stats) return 'framing';
  if (stats.mean < LOW_LIGHT_MEAN || stats.gain > LOW_LIGHT_GAIN) return 'lowlight';
  if (stats.clipped > GLARE_CLIPPED) return 'glare';
  return 'framing';
}

/** Text for a scanning hint kind; framing uses the stop's distance text from framingHint(). */
export const scanHintText = (kind, framingText) => SCAN_TEXT[kind] ?? framingText;

/** Hint while a detected poster's guide is loading, or after it failed to load. */
export const loadingHint = (stopName, failed) =>
  failed ? { kind: 'failed', text: SCAN_TEXT.failed } : { kind: 'loading', text: loadingText(stopName) };

/**
 * DOM wrapper: `sheet` is #scan-sheet, `text` is #scan-hint. The sheet's data-kind drives the
 * layout in scan-sheet.css (icon box for hints, progress bar while loading).
 */
export function createScanSheet({ sheet, text }) {
  return {
    show(kind, message) {
      if (sheet.dataset.kind !== kind) sheet.dataset.kind = kind;
      if (text.textContent !== message) text.textContent = message;
      if (sheet.hidden) sheet.hidden = false;
    },
    hide() {
      if (!sheet.hidden) sheet.hidden = true;
    },
  };
}
