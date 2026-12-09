export type SheetKind = '4x6' | '8x10';
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SHEETS: Record<SheetKind, [number, number]> = { '4x6': [4, 6], '8x10': [8, 10] };

/** Sheet size in inches. Portrait by default (short side first). */
export function sheetSize(kind: SheetKind, landscape: boolean): { w: number; h: number } {
  const [w, h] = SHEETS[kind];
  return landscape ? { w: h, h: w } : { w, h };
}

/** Pick rows x cols whose cell shape best matches the photos' median aspect ratio. */
export function chooseGrid(
  n: number,
  aspects: number[],
  sheet: { w: number; h: number },
): { rows: number; cols: number } {
  if (n <= 1) return { rows: 1, cols: 1 };
  const sorted = [...aspects].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 1;
  let best = { rows: 1, cols: n, score: Infinity };
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    const cellAspect = sheet.w / cols / (sheet.h / rows);
    const score = Math.abs(Math.log(cellAspect / median)) + (rows * cols - n) * 0.5;
    if (score < best.score) best = { rows, cols, score };
  }
  return { rows: best.rows, cols: best.cols };
}

/** Cell rectangles (inches), row-major. */
export function cellRects(
  sheet: { w: number; h: number },
  rows: number,
  cols: number,
  margin: number,
  gutter: number,
): Rect[] {
  const cw = (sheet.w - 2 * margin - (cols - 1) * gutter) / cols;
  const ch = (sheet.h - 2 * margin - (rows - 1) * gutter) / rows;
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out.push({ x: margin + c * (cw + gutter), y: margin + r * (ch + gutter), w: cw, h: ch });
    }
  }
  return out;
}

/** Positions (inches) of cut lines along one axis; only where there is white space to draw in. */
export function cutLines(total: number, count: number, margin: number, gutter: number): number[] {
  const MIN = 0.02;
  const lines: number[] = [];
  if (margin >= MIN) lines.push(margin / 2, total - margin / 2);
  if (gutter >= MIN) {
    const cell = (total - 2 * margin - (count - 1) * gutter) / count;
    for (let i = 1; i < count; i++) lines.push(margin + i * cell + (i - 0.5) * gutter);
  }
  return lines.sort((a, b) => a - b);
}
