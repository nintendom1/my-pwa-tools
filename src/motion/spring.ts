export interface SpringState {
  x: number;
  v: number;
}

/** One semi-implicit Euler step of a mass-1 spring. dt is capped so a stalled tab can't explode. */
export function springStep(
  s: SpringState,
  goal: number,
  dtMs: number,
  stiffness: number,
  damping: number,
): SpringState {
  const d = Math.min(Math.max(dtMs, 0), 32) / 1000;
  const v = s.v + (stiffness * (goal - s.x) - damping * s.v) * d;
  return { x: s.x + v * d, v };
}

export const springSettled = (s: SpringState, goal: number): boolean =>
  Math.abs(s.x - goal) < 0.4 && Math.abs(s.v) < 6;

/** Roughly how long a spring takes to come to rest after moving `distance`. */
export function springSettleMs(distance: number, stiffness: number, damping: number): number {
  let s = { x: 0, v: 0 };
  let t = 0;
  while (t < 5000 && !springSettled(s, distance)) {
    s = springStep(s, distance, 8, stiffness, damping);
    t += 8;
  }
  return t;
}

/** Position after `t` ms starting at rest; fixed steps make it deterministic for scrubbing. */
export function springAt(
  t: number,
  from: number,
  to: number,
  stiffness: number,
  damping: number,
): number {
  let s = { x: from, v: 0 };
  for (let done = 0; done < t; done += 4) {
    s = springStep(s, to, Math.min(4, t - done), stiffness, damping);
    if (springSettled(s, to)) return to;
  }
  return s.x;
}
