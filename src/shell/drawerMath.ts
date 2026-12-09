/** Fraction of drawer width travelled (0 closed, 1 open) clamped to [0, 1]. */
export function progressFrom(startOpen: boolean, dx: number, width: number): number {
  const p = (startOpen ? 1 : 0) + dx / width;
  return Math.min(1, Math.max(0, p));
}

/** Decide where the drawer settles on release. velocityX: px/ms, positive = rightward. */
export function shouldOpen(progress: number, velocityX: number, wasOpen: boolean): boolean {
  if (Math.abs(velocityX) > 0.5) return velocityX > 0; // a flick wins over position
  return wasOpen ? progress > 0.6 : progress > 0.4;
}
