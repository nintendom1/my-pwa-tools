export type Rotation = 0 | 90 | 180 | 270;

export interface RectPx {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const nextRotation = (r: Rotation): Rotation => ((r + 90) % 360) as Rotation;

/** Photo size as the user sees it after rotating clockwise by `rot`. */
export function effectiveSize(w: number, h: number, rot: Rotation): { w: number; h: number } {
  return rot === 90 || rot === 270 ? { w: h, h: w } : { w, h };
}

/**
 * Maps a rectangle given in the rotated image's coordinates back to the original image,
 * where the original is W x H and the rotated image is the original turned clockwise by `rot`.
 */
export function toOriginalRect(r: RectPx, W: number, H: number, rot: Rotation): RectPx {
  switch (rot) {
    case 90:
      return { x: r.y, y: H - r.x - r.w, w: r.h, h: r.w };
    case 180:
      return { x: W - r.x - r.w, y: H - r.y - r.h, w: r.w, h: r.h };
    case 270:
      return { x: W - r.y - r.h, y: r.x, w: r.h, h: r.w };
    default:
      return r;
  }
}
