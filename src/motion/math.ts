export const clamp = (x: number, min = 0, max = 1): number => Math.min(max, Math.max(min, x));

/** Progress 0..1 of `t` through a span of `ms`; a zero-length span is already done. */
export const ramp = (t: number, ms: number): number => (ms <= 0 ? (t >= 0 ? 1 : 0) : clamp(t / ms));
