import { clamp } from './math';
import type { MotionTokens } from './tokens';

type Menu = MotionTokens['menu'];

/** Diameter of the closed button the glass grows out of. */
export const CLOSED_PX = 44;

export const maxGlassWidth = (containerWidth: number, m: Menu): number =>
  Math.max(CLOSED_PX, Math.min(m.maxWidthPx, containerWidth - 24));

/** The full-width content hangs off the moving right edge, so the left side is what gets cut. */
export const contentX = (glassWidth: number, fullWidth: number): number => glassWidth - fullWidth;

export const openFraction = (width: number, maxWidth: number): number =>
  maxWidth <= CLOSED_PX ? 0 : clamp((width - CLOSED_PX) / (maxWidth - CLOSED_PX));

/** The menu button fades back in over the last 120px of closing, in whichever direction lags. */
export const buttonOpacity = (width: number, height: number): number =>
  clamp(1 - (Math.max(width, height) - CLOSED_PX) / 120);
