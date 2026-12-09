import type { Rect } from './grid';

/**
 * Index of the cell under a point (inches). Points in a gutter or margin snap to the nearest
 * cell within `tolerance`; otherwise -1.
 */
export function indexAtPoint(rects: Rect[], x: number, y: number, tolerance = 0.25): number {
  let best = -1;
  let bestDist = tolerance;
  rects.forEach((r, i) => {
    const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
    const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
    const d = Math.hypot(dx, dy);
    if (d === 0 ? bestDist > -1 : d < bestDist) {
      best = i;
      bestDist = d === 0 ? -1 : d;
    }
  });
  return best;
}
