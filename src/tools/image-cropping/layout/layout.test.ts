import { describe, expect, it } from 'vitest';
import { cellRects, chooseGrid, cutLines, sheetSize } from './grid';
import { clampPlacement, computeDraw, defaultPlacement } from './fit';

const sheet = sheetSize('4x6', false);

describe('grid', () => {
  it('picks a 2x2 grid for four photos on a portrait sheet of squares', () => {
    expect(chooseGrid(4, [1, 1, 1, 1], sheet)).toEqual({ rows: 2, cols: 2 });
  });

  it('stacks two landscape photos vertically on a portrait sheet', () => {
    expect(chooseGrid(2, [1.5, 1.5], sheet)).toEqual({ rows: 2, cols: 1 });
  });

  it('cells never overlap and stay inside the margins', () => {
    const rects = cellRects(sheet, 3, 2, 0.1, 0.05);
    expect(rects).toHaveLength(6);
    const last = rects[5]!;
    expect(last.x + last.w).toBeCloseTo(4 - 0.1);
    expect(last.y + last.h).toBeCloseTo(6 - 0.1);
    expect(rects[1]!.x - (rects[0]!.x + rects[0]!.w)).toBeCloseTo(0.05);
  });

  it('only draws cut lines where there is room', () => {
    expect(cutLines(4, 2, 0, 0)).toEqual([]);
    expect(cutLines(4, 2, 0, 0.1)).toEqual([2]);
    expect(cutLines(4, 2, 0.2, 0)).toEqual([0.1, 3.9]);
  });
});

describe('fit', () => {
  it('fill covers the whole cell and clamps panning to the photo', () => {
    const d = computeDraw({ ...defaultPlacement(), cx: 0, cy: 0 }, 4000, 3000, 100, 100);
    expect(d.sx).toBeGreaterThanOrEqual(0);
    expect(d.sy).toBeGreaterThanOrEqual(0);
    expect(d.sw / d.sh).toBeCloseTo(1);
    expect([d.dx, d.dy, d.dw, d.dh]).toEqual([0, 0, 100, 100]);
  });

  it('zooming in shrinks the used source area', () => {
    const base = computeDraw(defaultPlacement(), 4000, 3000, 100, 100);
    const zoomed = computeDraw({ ...defaultPlacement(), zoom: 2 }, 4000, 3000, 100, 100);
    expect(zoomed.sw).toBeCloseTo(base.sw / 2);
  });

  it('fit letterboxes the whole photo', () => {
    const d = computeDraw({ ...defaultPlacement(), mode: 'fit' }, 4000, 2000, 100, 100);
    expect(d.sw).toBe(4000);
    expect(d.dw).toBe(100);
    expect(d.dh).toBe(50);
    expect(d.dy).toBe(25);
  });

  it('clamps zoom to 1..8', () => {
    expect(clampPlacement({ ...defaultPlacement(), zoom: 20 }, 100, 100, 50, 50).zoom).toBe(8);
    expect(clampPlacement({ ...defaultPlacement(), zoom: 0.2 }, 100, 100, 50, 50).zoom).toBe(1);
  });
});
