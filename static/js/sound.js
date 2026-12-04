/*
 * Mute switch for quiet places or visitors without headphones. Every sound of the tour (welcome
 * voice, gesture voices, dialog clips, photo music) is registered with track() and follows the
 * switch. Muting uses the element's `muted` flag instead of pausing: a muted dialog clip keeps
 * playing silently, so its subtitles advance at the same pace as with sound. The choice is
 * remembered between visits.
 */

export const MUTED_KEY = 'ar-muted';

/**
 * @param {{ storage?: Storage, button?: HTMLButtonElement }} [options]
 */
export function createSoundSwitch({ storage, button } = {}) {
  const tracked = new Set();
  const listeners = new Set();
  let muted = false;
  try {
    muted = storage?.getItem(MUTED_KEY) === '1';
  } catch {
    // Storage blocked (private mode): start with sound and do not remember.
  }

  const syncButton = () => {
    if (!button) return;
    button.setAttribute('aria-pressed', String(muted));
    button.setAttribute('aria-label', muted ? 'Activar sonido' : 'Silenciar');
  };

  const sw = {
    /** Registers a media element (or anything with a `muted` flag) and applies the switch. */
    track(el) {
      if (el) {
        tracked.add(el);
        el.muted = muted;
      }
      return el;
    },
    isMuted: () => muted,
    setMuted(next) {
      next = Boolean(next);
      if (next === muted) return;
      muted = next;
      tracked.forEach((el) => {
        el.muted = muted;
      });
      try {
        storage?.setItem(MUTED_KEY, muted ? '1' : '0');
      } catch {}
      syncButton();
      listeners.forEach((fn) => fn(muted));
    },
    toggle() {
      sw.setMuted(!muted);
    },
    /** Calls fn(muted) after every change. */
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  button?.addEventListener('click', () => sw.toggle());
  syncButton();
  return sw;
}
