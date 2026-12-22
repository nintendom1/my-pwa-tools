// Pure crash-marker state machine (plan: Crash handling, Phase 1). The marker lives in
// localStorage while a session is live and is cleared on a clean exit; a marker found at start
// means the last session ended unexpectedly. Nothing here touches the DOM or storage.
import type { SessionMarker, SessionPhase } from './types';

export const MARKER_KEY = 'renpy-player/session';
export const ACK_KEY = 'renpy-player/ack';
export const LOG_KEY = 'renpy-player/log';
export const LOG_LINES = 500;
/** Consecutive unclean endings after which the game is probably too big for this device. */
export const TOO_LARGE_AFTER = 2;
/** No heartbeat for this long while the page is visible offers "Close game". */
export const FREEZE_MS = 8000;

const PHASES: SessionPhase[] = ['importing', 'launching', 'running'];

/** Reads a stored marker; anything malformed counts as no marker. */
export function parseMarker(raw: string | null): SessionMarker | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<SessionMarker>;
    if (
      typeof m.gameId === 'string' &&
      PHASES.includes(m.phase as SessionPhase) &&
      typeof m.crashes === 'number' &&
      Number.isInteger(m.crashes) &&
      m.crashes >= 0
    )
      return { gameId: m.gameId, phase: m.phase as SessionPhase, crashes: m.crashes };
  } catch {
    /* fall through */
  }
  return null;
}

/** A new session; the crash count carries over only for the same game. */
export function beginSession(
  prev: SessionMarker | null,
  gameId: string,
  phase: SessionPhase,
): SessionMarker {
  return { gameId, phase, crashes: prev && prev.gameId === gameId ? prev.crashes : 0 };
}

export function withPhase(marker: SessionMarker, phase: SessionPhase): SessionMarker {
  return { ...marker, phase };
}

/** The session ended badly (abort, kill): one more unclean ending in a row. */
export function recordCrash(marker: SessionMarker): SessionMarker {
  return { ...marker, crashes: marker.crashes + 1 };
}

export type StartupPrompt =
  | { kind: 'none' }
  | { kind: 'import-interrupted' }
  | {
      kind: 'closed-unexpectedly';
      gameId: string;
      crashes: number;
      /** Two crashes in a row: say the game is probably too large. */
      probablyTooLarge: boolean;
      actions: ('retry' | 'skip' | 'delete')[];
    };

/** What to show on start given the leftover marker. Never launches anything by itself. */
export function startupPrompt(marker: SessionMarker | null): StartupPrompt {
  if (!marker) return { kind: 'none' };
  if (marker.phase === 'importing' || marker.gameId === '') return { kind: 'import-interrupted' };
  const crashes = marker.crashes + 1;
  return {
    kind: 'closed-unexpectedly',
    gameId: marker.gameId,
    crashes,
    probablyTooLarge: crashes >= TOO_LARGE_AFTER,
    actions: ['retry', 'skip', 'delete'],
  };
}

export const probablyTooLarge = (crashes: number): boolean => crashes >= TOO_LARGE_AFTER;

/** True when the game stopped sending heartbeats while the page was visible. */
export function isFrozen(now: number, lastBeat: number, visible: boolean): boolean {
  return visible && now - lastBeat > FREEZE_MS;
}

/** Appends a runtime log line, keeping the newest `max`. Long lines are cut. */
export function appendLog(lines: string[], line: string, max = LOG_LINES): string[] {
  const next = [...lines, line.slice(0, 500)];
  return next.length > max ? next.slice(next.length - max) : next;
}
