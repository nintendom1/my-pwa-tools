/** BlurThrough: blur the old workspace, swap underneath, resolve. */
import { ramp } from './math';
import type { MotionTokens } from './tokens';

type Loading = MotionTokens['loading'];

/** Apply blur amount `f` (0 sharp, 1 fully blurred) to the workspace and its overlay. */
export function paintBlur(work: HTMLElement, overlay: HTMLElement, f: number, l: Loading): void {
  work.style.filter = f > 0 ? `blur(${f * l.blurPx}px)` : '';
  overlay.style.opacity = String(f);
  overlay.style.setProperty('--overlay-alpha', String(l.overlayOpacityPercent / 100));
}

/** A whole load as a function of time, used by the isolated preview. */
export function blurTimeline(
  t: number,
  latency: number,
  l: Loading,
): { f: number; swapped: boolean; showing: boolean } {
  if (latency <= l.delayMs) return { f: 0, swapped: t >= latency, showing: false };
  if (t < latency) {
    const f = t < l.delayMs ? 0 : ramp(t - l.delayMs, l.enterMs);
    return { f, swapped: false, showing: t >= l.delayMs };
  }
  const peak = ramp(latency - l.delayMs, l.enterMs);
  const f = peak * (1 - ramp(t - latency, l.resolveMs));
  return { f, swapped: true, showing: f > 0 };
}
