/** HoloWash + GlyphBlink as pure functions of time, so previews can scrub them. */
import { clamp, ramp } from './math';
import type { MotionTokens } from './tokens';

type Menu = MotionTokens['menu'];

export const rowProgress = (elapsed: number, row: number, m: Menu): number =>
  ramp(elapsed - row * m.rowCascadeMs, m.blinkMs);

export const cascadeMs = (rows: number, m: Menu): number =>
  m.blinkMs + Math.max(0, rows - 1) * m.rowCascadeMs;

/** Row-level wash: keyframes of opacity and blur, interpolated linearly. */
export function washFrame(p: number, intensityPercent: number): { opacity: number; blur: number } {
  const a = intensityPercent / 100;
  const A = Math.min(a, 1);
  // [offset, opacity, blurUnit]; blur in px is blurUnit * 2
  const keys: [number, number, number][] = [
    [0, 1 - A, a],
    [0.18, 1 - 0.75 * A, 0.6 * a],
    [0.29, 1, 0.15 * a],
    [0.44, clamp(1 - 0.68 * a), 0.45 * a],
    [0.58, 1, 0.075 * a],
    [0.76, clamp(1 - 0.21 * a), 0],
    [1, 1, 0],
  ];
  const x = clamp(p);
  let i = 1;
  while (i < keys.length - 1 && x > keys[i]![0]) i++;
  const [o0, a0, b0] = keys[i - 1]!;
  const [o1, a1, b1] = keys[i]!;
  const k = (x - o0) / (o1 - o0);
  return { opacity: a0 + (a1 - a0) * k, blur: (b0 + (b1 - b0) * k) * 2 };
}

/**
 * Visibility of one glyph. `j` is its index within the row (the icon is 0). The "randomness" is
 * integer hashing, so the same time always gives the same picture.
 */
export function glyphOpacity(row: number, j: number, elapsed: number, m: Menu): number {
  const b = m.glyphIntensityPercent / 100;
  const p = rowProgress(elapsed, row, m);
  const seed = j * 37 + row * 71;
  const appear = 0.04 + (0.3 * ((j * 19 + row * 11) % 13)) / 13;
  const resolve = 0.48 + (0.52 * ((seed + 13) % 97)) / 97;
  if (!b || p >= resolve) return 1;
  if (p < appear) return 0;
  const step = Math.floor(elapsed / m.glyphIntervalMs);
  const h = ((((step * 17 + seed * 13) % 23) + 23) % 23) / 23;
  return h > 0.15 + b * 0.42 ? 1 : 0.55 * (1 - b);
}

export function segmentGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/** Paint every `.holo-row` under `root`. `elapsed === null` means settled and fully crisp. */
export function paintHolo(root: ParentNode, elapsed: number | null, m: Menu): void {
  root.querySelectorAll<HTMLElement>('.holo-row').forEach((row, i) => {
    const wash =
      elapsed === null ? null : washFrame(rowProgress(elapsed, i, m), m.washIntensityPercent);
    row.style.opacity = wash && wash.opacity < 1 ? String(wash.opacity) : '';
    row.style.filter = wash && wash.blur > 0 ? `blur(${wash.blur}px)` : '';
    row.querySelectorAll<HTMLElement>('.glyph').forEach((el, j) => {
      const o = elapsed === null ? 1 : glyphOpacity(i, j, elapsed, m);
      el.style.opacity = o < 1 ? String(o) : '';
    });
  });
}
