// The crash report behind "Copy log": what the game was doing, kept across a killed page. Pure.
import type { GameRecord } from './types';

/** The last session's log as stored; it stays until the next game starts. */
export interface StoredLog {
  /** '' for a log written before games were recorded. */
  gameId: string;
  /** Why it ended; missing when the page was closed or killed without a word. */
  reason?: string;
  lines: string[];
}

export function parseStoredLog(raw: string | null): StoredLog | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v)) return v.length ? { gameId: '', lines: v.map(String) } : null;
    const o = v as Partial<StoredLog> | null;
    if (!o || typeof o.gameId !== 'string' || !Array.isArray(o.lines)) return null;
    return {
      gameId: o.gameId,
      lines: o.lines.map(String),
      ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
    };
  } catch {
    return null;
  }
}

/** Drops the terminal colours the engine puts in its tracebacks. */
export const plain = (line: string): string =>
  // eslint-disable-next-line no-control-regex
  line.replace(/\u001b\[[0-9;]*m/g, '').trimEnd();

/** Prefixes a line with the time since the game was started, as m:ss. */
export function stamp(line: string, elapsedMs: number): string {
  const s = Math.max(0, Math.floor(elapsedMs / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${line}`;
}

export interface ReportContext {
  app: string;
  engine: string;
  device: string;
  screen: string;
}

export function buildReport(
  game: Pick<GameRecord, 'name' | 'title' | 'size' | 'engineVersion'> | undefined,
  log: StoredLog,
  ctx: ReportContext,
): string {
  return [
    `Game: ${game ? `${game.title ?? game.name} (${Math.round(game.size / 1e6)} MB, Ren'Py ${game.engineVersion})` : 'unknown'}`,
    `Ended: ${log.reason ?? 'no error was reported (the page was closed or killed, or is still open)'}`,
    `App: ${ctx.app}, engine ${ctx.engine}`,
    `Device: ${ctx.device}`,
    `Screen: ${ctx.screen}`,
    '',
    ...log.lines,
  ].join('\n');
}
