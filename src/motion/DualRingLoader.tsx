import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Clock } from './clock';
import type { MotionTokens } from './tokens';

const CIRCUMFERENCE = 2 * Math.PI * 48;

/**
 * Outer ring: measured progress, only drawn when `progress` is a real number.
 * Inner ring: activity spinner.
 */
export function DualRingLoader({
  progress,
  tokens,
  clock,
  reduced,
  spinning = true,
  label,
}: {
  progress: number | null;
  tokens: MotionTokens;
  clock: Clock;
  reduced: boolean;
  spinning?: boolean;
  label: string;
}) {
  const spinner = useRef<SVGGElement>(null);
  const { spinPeriodMs, diameterPx } = tokens.loading;

  useLayoutEffect(() => {
    const turn = (t: number) =>
      spinner.current?.setAttribute(
        'transform',
        `rotate(${((t / spinPeriodMs) * 360) % 360} 56 56)`,
      );
    if (reduced) return turn(0);
    if (!spinning) return;
    turn(clock.now());
    return clock.subscribe(turn);
  }, [reduced, spinning, spinPeriodMs, clock]);

  const percent = progress === null ? null : Math.round(progress * 100);
  return (
    <svg
      class="ring"
      viewBox="0 0 112 112"
      width={diameterPx}
      height={diameterPx}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      <circle
        cx="56"
        cy="56"
        r="48"
        fill="none"
        stroke="currentColor"
        stroke-opacity="0.1"
        stroke-width="4"
      />
      {progress !== null && progress > 0 && (
        <circle
          cx="56"
          cy="56"
          r="48"
          fill="none"
          stroke="var(--accent)"
          stroke-width="4"
          stroke-linecap="round"
          stroke-dasharray={`${progress * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          transform="rotate(-90 56 56)"
        />
      )}
      {(progress ?? 0) < 1 && (
        <g ref={spinner}>
          <circle
            cx="56"
            cy="56"
            r="35"
            fill="none"
            stroke="var(--accent)"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-dasharray="50 220"
          />
        </g>
      )}
      {percent !== null && (
        <text
          x="56"
          y="62"
          fill="currentColor"
          font-size="17"
          font-weight="600"
          text-anchor="middle"
        >
          {percent}%
        </text>
      )}
    </svg>
  );
}
