/** ContentEcho: expanding afterimages of a menu row's icon and label. */
import type { Clock } from './clock';
import { ramp } from './math';
import type { MotionTokens } from './tokens';

type Echo = MotionTokens['echo'];

export const echoTotalMs = (e: Echo): number => e.durationMs + (e.count - 1) * e.intervalMs;

/** State of copy `i` at `elapsed` ms, or null before it starts / after it has finished. */
export function echoFrame(
  i: number,
  elapsed: number,
  e: Echo,
): { scale: number; opacity: number } | null {
  const t = elapsed - i * e.intervalMs;
  if (t < 0 || t >= e.durationMs) return null;
  const k = 1 - (1 - ramp(t, e.durationMs)) ** 3;
  const initial = (e.initialOpacityPercent / 100) * (i ? e.secondaryOpacityMultiplier : 1);
  return { scale: 1 + (e.scalePercent / 100 - 1) * k, opacity: initial * (1 - k) };
}

export function createEchoCopies(source: HTMLElement, layer: HTMLElement, e: Echo): HTMLElement[] {
  const from = source.getBoundingClientRect();
  const to = layer.getBoundingClientRect();
  const style = getComputedStyle(source);
  return Array.from({ length: e.count }, () => {
    const copy = source.cloneNode(true) as HTMLElement;
    copy.className = 'holo-content echo-copy';
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll<HTMLElement>('.glyph').forEach((g) => (g.style.opacity = ''));
    Object.assign(copy.style, {
      left: `${from.left - to.left}px`,
      top: `${from.top - to.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      font: style.font,
      fontWeight: style.fontWeight,
      color: style.color,
      opacity: '0',
    });
    layer.append(copy);
    return copy;
  });
}

export function paintEcho(copies: HTMLElement[], elapsed: number, e: Echo): void {
  copies.forEach((copy, i) => {
    const f = echoFrame(i, elapsed, e);
    copy.style.opacity = String(f?.opacity ?? 0);
    copy.style.transform = `scale(${f?.scale ?? 1})`;
  });
}

/** Fire an echo and forget it: the copies remove themselves. Returns a function that cancels. */
export function emitEcho(
  source: HTMLElement,
  layer: HTMLElement,
  clock: Clock,
  e: Echo,
): () => void {
  const copies = createEchoCopies(source, layer, e);
  const start = clock.now();
  let unsubscribe: (() => void) | null = null;
  const cancel = () => {
    unsubscribe?.();
    unsubscribe = null;
    copies.forEach((c) => c.remove());
  };
  paintEcho(copies, 0, e);
  unsubscribe = clock.subscribe((t) => {
    if (t - start >= echoTotalMs(e)) cancel();
    else paintEcho(copies, t - start, e);
  });
  return cancel;
}
