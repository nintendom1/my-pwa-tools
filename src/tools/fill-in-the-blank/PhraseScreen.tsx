import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { reducedMotion } from '../../motion/reducedMotion';
import { isFor, usePane } from '../../shell/panes';
import { PencilBox } from './pencil';
import { parsePhrase, step, type Category } from './phrases';

const FIRST_NUDGE_MS = 500;
const IDLE_NUDGE_MS = 5000;
/** Pulling the tape this far takes it off, as a tap does. */
const PULL_PX = 14;

/** Two small tugs to the right. They start and end at the tape's own tilt in the CSS. */
function nudge(tape: HTMLElement) {
  const rest = 'translateX(0) rotate(-1.5deg)';
  const pulled = 'translateX(12px) rotate(0deg)';
  tape.animate(
    { transform: [rest, pulled, 'translateX(2px) rotate(-1.5deg)', pulled, rest] },
    { duration: 600, easing: 'ease-in-out' },
  );
}

export function PhraseScreen({
  category: { name, phrases },
  hint,
  onReveal,
  onBack,
}: {
  category: Category;
  /** nobody took a tape off yet: say what it is for */
  hint: boolean;
  onReveal: () => void;
  onBack: () => void;
}) {
  // `turn` tells two visits to the same phrase apart, so the tape is new each time.
  const [{ index, turn, revealed }, setState] = useState({ index: 0, turn: 0, revealed: false });
  const { before, hidden, after } = parsePhrase(phrases[index]!);
  const pane = usePane();
  const reduced = reducedMotion.value;
  const screen = useRef<HTMLDivElement>(null);
  const tape = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const pullFrom = useRef<number | null>(null);

  // The card that opened this screen is gone, and focus with it.
  useLayoutEffect(() => screen.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    if (revealed || reduced) return;
    const pull = () => !document.hidden && tape.current && nudge(tape.current);
    const first = hint ? setTimeout(pull, FIRST_NUDGE_MS) : undefined;
    let idle = setInterval(pull, IDLE_NUDGE_MS);
    const restart = (e: Event) => {
      if (!isFor(pane, e)) return;
      clearInterval(idle);
      idle = setInterval(pull, IDLE_NUDGE_MS);
    };
    window.addEventListener('pointerdown', restart, true);
    window.addEventListener('keydown', restart, true);
    return () => {
      clearTimeout(first);
      clearInterval(idle);
      window.removeEventListener('pointerdown', restart, true);
      window.removeEventListener('keydown', restart, true);
    };
  }, [turn, revealed, reduced]);

  const go = (by: number) =>
    setState((s) => ({
      index: step(s.index, by, phrases.length),
      turn: s.turn + 1,
      revealed: false,
    }));

  const reveal = () => {
    if (revealed) return;
    // The tape stops being a button, so focus moves on.
    if (document.activeElement === tape.current) next.current?.focus({ preventScroll: true });
    setState((s) => ({ ...s, revealed: true }));
    onReveal();
  };

  return (
    <div ref={screen} class="fitb-page" role="group" aria-label={name} tabIndex={-1}>
      <div class="fitb-top">
        <button type="button" onClick={onBack}>
          <span aria-hidden="true">&lt;</span> Categories
        </button>
        <span aria-label={`Phrase ${index + 1} of ${phrases.length}`} role="img">
          {index + 1} / {phrases.length}
        </span>
      </div>

      {/* What screen readers get, in one piece; the drawn words below are for the eyes. */}
      <p class="sr-only" role="status">
        {before}
        {revealed ? hidden : '(hidden words)'}
        {after}
      </p>
      <div class="fitb-middle">
        <p key={turn} class="fitb-phrase">
          <span aria-hidden="true">{before}</span>
          <span class="fitb-blank">
            <span
              class={revealed ? undefined : 'fitb-covered'}

              aria-hidden={revealed ? 'true' : undefined}
            >
              {hidden}
            </span>
            <button
              ref={tape}
              type="button"
              class="fitb-tape"
              data-gesture="capture"
              disabled={revealed}
              aria-hidden={revealed ? 'true' : undefined}
              aria-label={hint ? 'remove me, tape over hidden words' : 'Tape over hidden words'}
              onClick={reveal}
              onPointerDown={(e) => {
                pullFrom.current = e.clientX;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (pullFrom.current === null) return;
                if (Math.abs(e.clientX - pullFrom.current) > PULL_PX) reveal();
              }}
              onPointerUp={() => (pullFrom.current = null)}
              onPointerCancel={() => (pullFrom.current = null)}
            >
              {hint && 'remove me'}
            </button>
          </span>
          <span aria-hidden="true">{after}</span>
        </p>
      </div>

      <div class="fitb-buttons">
        <button type="button" onClick={() => go(-1)}>
          <PencilBox />
          Previous
        </button>
        <button ref={next} type="button" onClick={() => go(1)}>
          <PencilBox />
          Next
        </button>
      </div>
    </div>
  );
}
