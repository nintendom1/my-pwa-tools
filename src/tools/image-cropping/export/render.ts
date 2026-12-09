import { computeDraw } from '../layout/fit';
import { cutLines, type Rect } from '../layout/grid';

export interface RenderInput {
  sheet: { w: number; h: number };
  rects: Rect[];
  rows: number;
  cols: number;
  margin: number;
  gutter: number;
  color: string;
  cutMarks: boolean;
  items: {
    source: CanvasImageSource;
    w: number;
    h: number;
    placement: Parameters<typeof computeDraw>[0];
  }[];
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

type Item = RenderInput['items'][number];

export function drawBackground(ctx: Ctx, input: RenderInput, ppi: number): void {
  ctx.fillStyle = input.color;
  ctx.fillRect(0, 0, input.sheet.w * ppi, input.sheet.h * ppi);
}

/** Draws one photo into cell `i`. `source` may be a downscaled preview of the `w` x `h` original. */
export function drawItem(ctx: Ctx, input: RenderInput, i: number, it: Item, ppi: number): void {
  const r = input.rects[i];
  if (!r) return;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const d = computeDraw(it.placement, it.w, it.h, r.w * ppi, r.h * ppi);
  const src = it.source as { width: number; height: number };
  const k = src.width / it.w;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x * ppi, r.y * ppi, r.w * ppi, r.h * ppi);
  ctx.clip();
  ctx.drawImage(
    it.source,
    d.sx * k,
    d.sy * k,
    d.sw * k,
    d.sh * k,
    r.x * ppi + d.dx,
    r.y * ppi + d.dy,
    d.dw,
    d.dh,
  );
  ctx.restore();
}

export function drawCutMarks(ctx: Ctx, input: RenderInput, ppi: number): void {
  if (!input.cutMarks) return;
  const { sheet } = input;
  ctx.strokeStyle = '#8a8a8a';
  ctx.lineWidth = Math.max(1, ppi / 144); // ~0.5pt
  ctx.setLineDash([ppi / 24, ppi / 36]);
  for (const x of cutLines(sheet.w, input.cols, input.margin, input.gutter)) {
    ctx.beginPath();
    ctx.moveTo(x * ppi, 0);
    ctx.lineTo(x * ppi, sheet.h * ppi);
    ctx.stroke();
  }
  for (const y of cutLines(sheet.h, input.rows, input.margin, input.gutter)) {
    ctx.beginPath();
    ctx.moveTo(0, y * ppi);
    ctx.lineTo(sheet.w * ppi, y * ppi);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** Draws the whole sheet at `ppi` pixels per inch. */
export function renderSheet(ctx: Ctx, input: RenderInput, ppi: number): void {
  drawBackground(ctx, input, ppi);
  input.items.forEach((it, i) => drawItem(ctx, input, i, it, ppi));
  drawCutMarks(ctx, input, ppi);
}
