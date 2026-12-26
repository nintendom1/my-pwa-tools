/**
 * The pencil look. Everything is drawn three times, each a little different, and the drawings take
 * turns twice a second. The writing does it with three copies of the font
 * (scripts/make-pencil-font.py), and CSS shows the drawing named by `data-drawing`. An SVG filter
 * would need no copies, but each redraw blocked iOS Safari for about 330 ms.
 */
import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import { reducedMotion } from '../../motion/reducedMotion';

const REDRAW_MS = 500;
const DRAWINGS = [1, 2, 3];

/** Loads every copy of the font, or the writing would vanish while the next one is fetched. */
export async function loadPencil(): Promise<void> {
  await Promise.allSettled(DRAWINGS.map((n) => document.fonts.load(`700 1em "Gaegu Pencil ${n}"`)));
}

/** Keeps the drawings inside `root` taking turns. Nothing renders again. */
export function useWobble(root: RefObject<HTMLElement | null>): void {
  const still = reducedMotion.value;
  useEffect(() => {
    if (still) return;
    let turn = 0;
    const timer = setInterval(() => {
      if (document.hidden || !root.current) return;
      turn = (turn + 1) % DRAWINGS.length;
      root.current.dataset.drawing = String(DRAWINGS[turn]);
    }, REDRAW_MS);
    return () => clearInterval(timer);
  }, [still]);
}

/** A box drawn by hand, in a 100 by 100 square that stretches to its button. */
function box(drawing: number): string {
  // Any fixed numbers do, as long as each drawing has its own.
  const stray = (i: number, size: number) => Math.sin(i * 12.9898 + drawing * 78.233) * size;
  const corners = [
    [2, 5],
    [98, 4],
    [97, 95],
    [3, 96],
  ] as const;
  const points = corners.flatMap(([x, y], side) => {
    const [toX, toY] = corners[(side + 1) % corners.length]!;
    return [0, 0.03, 0.25, 0.5, 0.75, 0.97].map((t, i) => {
      const n = side * 6 + i;
      return [x + (toX - x) * t + stray(n, 0.6), y + (toY - y) * t + stray(n + 40, 1.8)] as const;
    });
  });
  const at = (i: number) => points[i % points.length]!;
  const between = (i: number) =>
    `${((at(i)[0] + at(i + 1)[0]) / 2).toFixed(2)} ${((at(i)[1] + at(i + 1)[1]) / 2).toFixed(2)}`;
  const curves = points.map(
    (_, i) => `Q${at(i + 1)[0].toFixed(2)} ${at(i + 1)[1].toFixed(2)} ${between(i + 1)}`,
  );
  return `M${between(0)}${curves.join('')}Z`;
}
const boxes = DRAWINGS.map(box);

/** The outline of a button or card. */
export function PencilBox() {
  return (
    <svg class="fitb-box" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {boxes.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
