import { describe, expect, it } from 'vitest';
import { indexAtPoint } from './hit';
import { moveToIndex, swapById } from './order';
import { effectiveSize, nextRotation, toOriginalRect, type Rotation } from './rotate';
import { createHistory } from '../history';
import { cellRects } from './grid';

const rects = cellRects({ w: 4, h: 6 }, 2, 2, 0.1, 0.1);
const ids = (l: { id: string }[]) => l.map((p) => p.id).join('');
const list = ['a', 'b', 'c'].map((id) => ({ id }));

describe('hit testing', () => {
  it('finds the cell under a point and snaps gutter points to the nearest cell', () => {
    expect(indexAtPoint(rects, 0.5, 0.5)).toBe(0);
    expect(indexAtPoint(rects, 3.5, 5.5)).toBe(3);
    const gutterX = rects[0]!.x + rects[0]!.w + 0.02; // inside the gutter, right of cell 0
    expect(indexAtPoint(rects, gutterX, 0.5)).toBe(0);
    expect(indexAtPoint(rects, 20, 20)).toBe(-1);
  });
});

describe('ordering', () => {
  it('swaps and moves photos without touching the originals', () => {
    expect(ids(swapById(list, 'a', 'c'))).toBe('cba');
    expect(ids(moveToIndex(list, 'a', 99))).toBe('bca');
    expect(ids(moveToIndex(list, 'c', 0))).toBe('cab');
    expect(ids(list)).toBe('abc');
  });
});

describe('rotation', () => {
  it('swaps dimensions for quarter turns and cycles through four rotations', () => {
    expect(effectiveSize(400, 300, 90)).toEqual({ w: 300, h: 400 });
    expect(effectiveSize(400, 300, 180)).toEqual({ w: 400, h: 300 });
    expect(nextRotation(270)).toBe(0);
  });

  it('maps a rotated-view rectangle back onto the original, and round-trips a point', () => {
    const W = 400;
    const H = 300;
    // Forward map of a corner pixel under a clockwise turn: original (x,y) -> rotated.
    const fwd = (x: number, y: number, rot: Rotation) =>
      ({ 0: [x, y], 90: [H - y, x], 180: [W - x, H - y], 270: [y, W - x] })[rot] as [
        number,
        number,
      ];
    for (const rot of [0, 90, 180, 270] as Rotation[]) {
      const [rx, ry] = fwd(50, 20, rot);
      const r = toOriginalRect({ x: rx, y: ry, w: 1, h: 1 }, W, H, rot);
      // A 1x1 rect starting at the rotated point covers the original point's neighbourhood.
      expect(r.x).toBeLessThanOrEqual(50);
      expect(r.x + r.w).toBeGreaterThanOrEqual(50);
      expect(r.y).toBeLessThanOrEqual(20);
      expect(r.y + r.h).toBeGreaterThanOrEqual(20);
    }
    // Whole rotated image maps onto the whole original.
    expect(toOriginalRect({ x: 0, y: 0, w: 300, h: 400 }, 400, 300, 90)).toEqual({
      x: 0,
      y: 0,
      w: 400,
      h: 300,
    });
  });
});

describe('history', () => {
  const make = () => {
    let state = 'a';
    const h = createHistory(
      () => state,
      (v) => (state = v),
      3,
    );
    const set = (v: string) => {
      h.record();
      state = v;
    };
    return { h, set, get: () => state };
  };

  it('undoes, redoes, and drops redo after a new change', () => {
    const { h, set, get } = make();
    set('b');
    set('c');
    h.undo();
    expect(get()).toBe('b');
    h.redo();
    expect(get()).toBe('c');
    h.undo();
    set('d');
    expect(h.canRedo.value).toBe(false);
    expect(get()).toBe('d');
  });

  it('keeps at most `cap` entries', () => {
    const { h, set, get } = make();
    for (const v of ['b', 'c', 'd', 'e', 'f']) set(v);
    while (h.undo());
    expect(get()).toBe('c'); // only the last 3 steps can be undone
  });
});

describe('heic detection', () => {
  const file = (head: string) => new Blob([new Uint8Array([0, 0, 0, 24]), head, new Uint8Array(8)]);

  it('recognises HEIC/HEIF brands by file header, whatever the file name or type', async () => {
    const { looksLikeHeic } = await import('../heic/heic');
    expect(await looksLikeHeic(file('ftypheic'))).toBe(true);
    expect(await looksLikeHeic(file('ftypmif1'))).toBe(true);
    expect(await looksLikeHeic(file('ftypavif'))).toBe(false); // AVIF decodes natively
    expect(await looksLikeHeic(new Blob(['\xff\xd8\xff\xe0 not heic at all']))).toBe(false);
    expect(await looksLikeHeic(new Blob([]))).toBe(false);
  });
});
