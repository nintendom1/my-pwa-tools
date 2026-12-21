// localStorage glue for the session marker, the import warning acknowledgement and the runtime log.
import { ACK_KEY, LOG_KEY, MARKER_KEY, parseMarker } from '../session';
import type { SessionMarker } from '../types';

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

export const readLog = (): string[] =>
  safe(() => (JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as unknown[]).map(String), []);
export const writeLog = (lines: string[]): void =>
  safe(() => localStorage.setItem(LOG_KEY, JSON.stringify(lines)), undefined);
