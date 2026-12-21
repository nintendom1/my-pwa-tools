// Service-worker signals, wrapping the one registerSW call (main.tsx calls startServiceWorker).
import { signal } from '@preact/signals';
import { registerSW } from 'virtual:pwa-register';

export const swSupported = 'serviceWorker' in navigator;
/** A service worker is active for this page. */
export const swActive = signal(false);
/** The precache finished installing for the first time. */
export const offlineReady = signal(false);
/** A new version was installed and the page is about to reload (or is waiting for a hold). */
export const updatePending = signal(false);

let holds = 0;
let reloadDeferred = false;

/**
 * Defers the autoUpdate page reload until the returned release function is called (and every
 * other hold is released). Use it while the user is mid-task, e.g. a running game.
 */
export function holdUpdate(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    if (holds === 0 && reloadDeferred) location.reload();
  };
}

function onNeedReload() {
  updatePending.value = true;
  if (holds > 0) reloadDeferred = true;
  else location.reload();
}

export function startServiceWorker(): void {
  registerSW({
    immediate: true,
    onNeedReload,
    onOfflineReady: () => (offlineReady.value = true),
  });
  if (swSupported) {
    void navigator.serviceWorker.ready
      .then((reg) => (swActive.value = !!reg.active))
      .catch(() => undefined);
  }
}
