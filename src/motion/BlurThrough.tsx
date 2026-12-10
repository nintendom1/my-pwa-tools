import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { NavStatus } from '../shell/navigation';
import { paintBlur } from './blur';
import type { Clock } from './clock';
import { ramp } from './math';
import type { MotionTokens } from './tokens';

/**
 * Keeps the workspace mounted and blurs it while the next one loads. `onSettled` fires once the
 * blur has lifted after a load or a cancel.
 */
export function BlurThrough({
  status,
  tokens,
  clock,
  reduced,
  inert,
  onSettled,
  overlay,
  children,
}: {
  status: NavStatus;
  tokens: MotionTokens;
  clock: Clock;
  reduced: boolean;
  inert: boolean;
  onSettled: () => void;
  overlay: ComponentChildren;
  children: ComponentChildren;
}) {
  const work = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const amount = useRef(0);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const l = tokens.loading;

  useLayoutEffect(() => {
    const target = status === 'loading' || status === 'error' ? 1 : 0;
    const lifting = status === 'resolving' || status === 'canceled';
    const duration = reduced ? 0 : status === 'loading' ? l.enterMs : lifting ? l.resolveMs : 0;
    const from = amount.current;
    const paint = (f: number) => {
      amount.current = f;
      if (work.current && cover.current) paintBlur(work.current, cover.current, f, l);
    };
    const done = () => lifting && settled.current();
    if (duration <= 0 || from === target) {
      paint(target);
      done();
      return;
    }
    paint(from);
    const start = clock.now();
    const stop = clock.subscribe((t) => {
      const p = ramp(t - start, duration);
      paint(from + (target - from) * p);
      if (p >= 1) {
        stop();
        done();
      }
    });
    return stop;
  }, [status, reduced, l]);

  const active = status !== 'idle' && status !== 'pending';
  return (
    <div class="blur-through">
      <div ref={work} class="blur-work" inert={inert} aria-busy={inert}>
        {children}
      </div>
      <div ref={cover} class="blur-overlay" data-status={status} hidden={!active}>
        {active && overlay}
      </div>
    </div>
  );
}
