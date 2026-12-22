import { buildReport } from '../report';
import { RUNTIME_VERSION } from '../runtime';
import type { GameRecord } from '../types';
import { readLog } from './persist';

/** Copies the last session's report; false when there is none or the clipboard is blocked. */
export async function copyReport(game: GameRecord | undefined): Promise<boolean> {
  const log = readLog();
  if (!log) return false;
  try {
    await navigator.clipboard.writeText(
      buildReport(game, log, {
        app: `${__APP_VERSION__}${__COMMIT_SHA__ ? ` (${__COMMIT_SHA__})` : ''}`,
        engine: RUNTIME_VERSION,
        device: navigator.userAgent,
        screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}x`,
      }),
    );
    return true;
  } catch {
    return false;
  }
}
