export type Level = 'ok' | 'warn' | 'low';

export const WARN_BELOW = 200;
export const LOW_BELOW = 150;

/** Effective print DPI: source pixels actually used divided by printed inches (worst axis). */
export function effectiveDpi(srcW: number, srcH: number, destWIn: number, destHIn: number): number {
  return Math.min(srcW / destWIn, srcH / destHIn);
}

export function levelFor(dpi: number): Level {
  return dpi >= WARN_BELOW ? 'ok' : dpi >= LOW_BELOW ? 'warn' : 'low';
}
