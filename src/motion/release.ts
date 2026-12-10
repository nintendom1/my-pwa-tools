/** Decide where the menu settles on release. velocityX: px/ms, positive = rightward. */
export function shouldOpen(progress: number, velocityX: number, wasOpen: boolean): boolean {
  if (Math.abs(velocityX) > 0.5) return velocityX > 0; // a flick wins over position
  return wasOpen ? progress > 0.6 : progress > 0.4;
}
