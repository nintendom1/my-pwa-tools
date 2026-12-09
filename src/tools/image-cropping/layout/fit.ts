export interface Placement {
  mode: 'fill' | 'fit';
  /** 1 = photo just covers the cell; larger zooms in. Fill mode only. */
  zoom: number;
  /** Centre of the visible area in normalized photo coordinates (0..1). Fill mode only. */
  cx: number;
  cy: number;
}

export const defaultPlacement = (): Placement => ({ mode: 'fill', zoom: 1, cx: 0.5, cy: 0.5 });

export interface Draw {
  /** Source rect in photo pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination rect relative to the cell, in the same units as the cell size passed in. */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function clampPlacement(
  p: Placement,
  iw: number,
  ih: number,
  cw: number,
  ch: number,
): Placement {
  if (p.mode === 'fit') return p;
  const zoom = Math.min(8, Math.max(1, p.zoom));
  const s = Math.max(cw / iw, ch / ih) * zoom;
  const halfW = cw / s / 2 / iw;
  const halfH = ch / s / 2 / ih;
  return {
    ...p,
    zoom,
    cx: Math.min(1 - halfW, Math.max(halfW, p.cx)),
    cy: Math.min(1 - halfH, Math.max(halfH, p.cy)),
  };
}

export function computeDraw(p: Placement, iw: number, ih: number, cw: number, ch: number): Draw {
  if (p.mode === 'fit') {
    const s = Math.min(cw / iw, ch / ih);
    const dw = iw * s;
    const dh = ih * s;
    return { sx: 0, sy: 0, sw: iw, sh: ih, dx: (cw - dw) / 2, dy: (ch - dh) / 2, dw, dh };
  }
  const c = clampPlacement(p, iw, ih, cw, ch);
  const s = Math.max(cw / iw, ch / ih) * c.zoom;
  const sw = cw / s;
  const sh = ch / s;
  return { sx: c.cx * iw - sw / 2, sy: c.cy * ih - sh / 2, sw, sh, dx: 0, dy: 0, dw: cw, dh: ch };
}
