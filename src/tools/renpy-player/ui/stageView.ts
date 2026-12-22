// Small pure helpers for the stage: engine progress parsing and the Escape key bridge.
import type { HostMessage, ShellMessage } from '../types';
import type { Progress } from './playerTypes';

/** The progress message as loading-screen state; a fraction is clamped to 0..1. */
export function parseProgress(m: HostMessage): Progress | null {
  if (m.type !== 'progress' || typeof m.text !== 'string') return null;
  const text = m.text.slice(0, 200);
  const v = m.value;
  return typeof v === 'number' && Number.isFinite(v)
    ? { text, value: Math.min(1, Math.max(0, v)) }
    : { text };
}

/** Asks the host page to press Escape in the game, which opens Ren'Py's game menu. */
export function sendEscape(
  frame: { contentWindow: Pick<Window, 'postMessage'> | null } | null,
  origin: string,
): boolean {
  const w = frame?.contentWindow;
  if (!w) return false;
  const msg: ShellMessage = { type: 'key', key: 'Escape' };
  w.postMessage(msg, origin);
  return true;
}
