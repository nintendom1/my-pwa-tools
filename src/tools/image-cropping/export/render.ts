import { computeDraw, type Placement } from '../layout/fit';
import { effectiveSize, toOriginalRect, type Rotation } from '../layout/rotate';
import { cutLines, type Rect } from '../layout/grid';

export interface RenderItem {
  source: CanvasImageSource;
  /** Original photo size in pixels (before rotation). */
  w: number;
  h: number;
  rotation: Rotation;
  placement: Placement;
  /** Draw a faint placeholder instead of the photo (while it is lifted). */
  hidden?: boolean;
}

export interface RenderInput {
  sheet: { w: number; h: number };
  rects: Rect[];
  rows: number;
  cols: number;
  margin: number;
  gutter: number;
  color: string;
  cutMarks: boolean;
  /** One entry per cell, null where a photo is not available yet. */
  items: (RenderItem | null)[];
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function drawBackground(ctx: Ctx, input: RenderInput, ppi: number): void {
  ctx.fillStyle = input.color;
  ctx.fillRect(0, 0, input.sheet.w * ppi, input.sheet.h * ppi);
}

/** Draws one photo into cell `i`. `source` may be a downscaled preview of the `w` x `h` original. */
export function drawItem(
  ctx: Ctx,
  input: Pick<RenderInput, 'rects'>,
  i: number,
  it: RenderItem,
  ppi: number,
): void {
  const r = input.rects[i];
  if (!r) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x * ppi, r.y * ppi, r.w * ppi, r.h * ppi);
  ctx.clip();
  if (it.hidden) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(r.x * ppi, r.y * ppi, r.w * ppi, r.h * ppi);
    ctx.restore();
    return;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const eff = effectiveSize(it.w, it.h, it.rotation);
  // The draw rectangle is computed in the rotated frame, then mapped back onto the original.
  const d = computeDraw(it.placement, eff.w, eff.h, r.w * ppi, r.h * ppi);
  const o = toOriginalRect({ x: d.sx, y: d.sy, w: d.sw, h: d.sh }, it.w, it.h, it.rotation);
  const k = (it.source as { width: number }).width / it.w;
  const quarter = it.rotation === 90 || it.rotation === 270;
  const dw = quarter ? d.dh : d.dw; // destination size before the canvas rotation
  const dh = quarter ? d.dw : d.dh;
  ctx.translate(r.x * ppi + d.dx + d.dw / 2, r.y * ppi + d.dy + d.dh / 2);
  ctx.rotate((it.rotation * Math.PI) / 180);
  ctx.drawImage(it.source, o.x * k, o.y * k, o.w * k, o.h * k, -dw / 2, -dh / 2, dw, dh);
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
  input.items.forEach((it, i) => it && drawItem(ctx, input, i, it, ppi));
  drawCutMarks(ctx, input, ppi);
}
