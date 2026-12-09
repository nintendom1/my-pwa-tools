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

/** Draws the sheet. `ppi` pixels per inch. Source pixel size is `w`/`h` (original photo size). */
export function renderSheet(ctx: Ctx, input: RenderInput, ppi: number): void {
  const { sheet, rects, color } = input;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, sheet.w * ppi, sheet.h * ppi);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  input.items.forEach((it, i) => {
    const r = rects[i];
    if (!r) return;
    const d = computeDraw(it.placement, it.w, it.h, r.w * ppi, r.h * ppi);
    // `source` may be a downscaled preview: map photo-pixel source rect onto its own size.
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
  });

  if (input.cutMarks) {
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
}
