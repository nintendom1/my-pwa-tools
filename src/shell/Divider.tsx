import type { RefObject } from 'preact';
import { useRef } from 'preact/hooks';
import { at, settle, size, type Axis } from './panes';

const DOUBLE_MS = 350;
const STEP = 0.05;

/**
 * The line between the two sides. While dragging, the position is set on the element directly, so
 * the shells don't re-render for every move.
 */
export function Divider({
  axis,
  panes,
  onClose,
}: {
  axis: Axis;
  panes: RefObject<HTMLElement | null>;
  onClose: (side: 'first' | 'second') => void;
}) {
  const drag = useRef<number | null>(null);
  const lastTap = useRef(0);
  const length = axis === 'row' ? size.value.width : size.value.height;

  const show = (share: number) => {
    const el = panes.current;
    if (!el) return;
    el.style.setProperty('--at', `${share * 100}%`);
    const end = settle(share, length, axis);
    el.dataset.closing = typeof end === 'string' ? end : '';
  };
  const finish = (share: number | null) => {
    drag.current = null;
    const end = share === null ? at.peek() : settle(share, length, axis);
    // Closing may be declined, so go back to where the line was first.
    if (typeof end === 'number') at.value = end;
    show(at.peek());
    if (typeof end === 'string') onClose(end);
  };

  return (
    <div
      class="divider"
      role="separator"
      tabIndex={0}
      aria-label="Resize the two sides"
      aria-orientation={axis === 'row' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(at.value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = null;
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const share = (axis === 'row' ? e.clientX : e.clientY) / length;
        // A tap that trembles is not a drag.
        if (drag.current === null && Math.abs(share - at.peek()) * length < 6) return;
        drag.current = Math.min(1, Math.max(0, share));
        show(drag.current);
      }}
      onPointerUp={(e) => {
        if (drag.current !== null) return finish(drag.current);
        const double = e.timeStamp - lastTap.current < DOUBLE_MS;
        lastTap.current = double ? 0 : e.timeStamp;
        if (double) finish(1 / 2);
      }}
      onPointerCancel={() => finish(null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!step && e.key !== 'Enter') return;
        e.preventDefault();
        const next = step ? at.peek() + step * STEP : 1 / 2;
        const end = settle(next, length, axis);
        // Past a snap point, or a step would be pulled back to it.
        finish(typeof end === 'number' && step && end === at.peek() ? next + step * STEP : next);
      }}
    />
  );
}
