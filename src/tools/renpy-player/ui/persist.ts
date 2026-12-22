// localStorage glue for the session marker, the import warning acknowledgement and the runtime log.
import { ACK_KEY, LOG_KEY, MARKER_KEY, parseMarker } from '../session';
import { parseStoredLog, type StoredLog } from '../report';
import type { SessionMarker } from '../types';
import { DEFAULT_PREFS, parseViewPrefs, type ViewPrefs } from './sort';

export const VIEW_KEY = 'renpy-player/view';

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export const readMarker = (): SessionMarker | null =>
  safe(() => parseMarker(localStorage.getItem(MARKER_KEY)), null);
export const writeMarker = (m: SessionMarker | null): void =>
  safe(
    () =>
      m ? localStorage.setItem(MARKER_KEY, JSON.stringify(m)) : localStorage.removeItem(MARKER_KEY),
    undefined,
  );

export const readAck = (): boolean => safe(() => localStorage.getItem(ACK_KEY) === '1', false);
export const writeAck = (): void => safe(() => localStorage.setItem(ACK_KEY, '1'), undefined);

export const readLog = (): StoredLog | null =>
  safe(() => parseStoredLog(localStorage.getItem(LOG_KEY)), null);
export const writeLog = (log: StoredLog): void =>
  safe(() => localStorage.setItem(LOG_KEY, JSON.stringify(log)), undefined);

export const readView = (): ViewPrefs =>
  safe(() => parseViewPrefs(localStorage.getItem(VIEW_KEY)), DEFAULT_PREFS);
export const writeView = (v: ViewPrefs): void =>
  safe(() => localStorage.setItem(VIEW_KEY, JSON.stringify(v)), undefined);

export const ROTATE_HINT_KEY = 'renpy-player/rotate-hint';
export const readRotateHintDismissed = (): boolean =>
  safe(() => localStorage.getItem(ROTATE_HINT_KEY) === '1', false);
export const writeRotateHintDismissed = (): void =>
  safe(() => localStorage.setItem(ROTATE_HINT_KEY, '1'), undefined);

export const KEEP_ASKED_KEY = 'renpy-player/keep-asked';
export const readKeepAsked = (): boolean =>
  safe(() => localStorage.getItem(KEEP_ASKED_KEY) === '1', true);
export const writeKeepAsked = (): void =>
  safe(() => localStorage.setItem(KEEP_ASKED_KEY, '1'), undefined);
