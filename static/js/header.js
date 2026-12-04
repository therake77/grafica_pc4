/**
 * Top bar of the AR page: a status line (overline) above the stop's name.
 *
 * phase: 'scanning' (no poster in view) · 'loading' (poster in view, its guide still loading) ·
 *        'viewing' (the guide is on screen).
 * dialogState: the current stop's dialog player state (see dialog.js), or undefined. Read only.
 */

export const SCANNING_OVERLINE = 'Recorrido AR';
export const SCANNING_TITLE = 'Buscando póster…';

export function headerView({ phase, stopName, dialogState } = {}) {
  const name = stopName || SCANNING_OVERLINE;
  switch (phase) {
    case 'viewing':
      return { overline: 'Estás viendo', title: name, detected: false, searching: false };
    case 'loading':
      return { overline: 'Póster detectado', title: name, detected: true, searching: false };
    default:
      if (dialogState === 'paused') return { overline: 'Diálogo en pausa', title: name, detected: false, searching: false };
      return { overline: SCANNING_OVERLINE, title: SCANNING_TITLE, detected: false, searching: true };
  }
}

/**
 * dom: { root, overline, title } elements. Classes on root: is-detected (check before the title),
 * is-searching (no stop yet: muted overline). update() runs every frame, so it only writes what changed.
 */
export function createHeader({ root, overline, title }) {
  let last = {
    overline: overline.textContent,
    title: title.textContent,
    detected: root.classList.contains('is-detected'),
    searching: root.classList.contains('is-searching'),
  };
  return {
    update(view) {
      if (view.overline !== last.overline) overline.textContent = view.overline;
      if (view.title !== last.title) title.textContent = view.title;
      if (view.detected !== last.detected) root.classList.toggle('is-detected', view.detected);
      if (view.searching !== last.searching) root.classList.toggle('is-searching', view.searching);
      last = view;
    },
  };
}
