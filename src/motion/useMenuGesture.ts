import { DragGesture } from '@use-gesture/vanilla';
import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import type { Side } from '../shell/strip';
import type { MenuMotion } from './menuMotion';

const EDGE_PX = 20;
/** Nothing else is in the strip, so all of it counts as the edge. */
const STRIP_PX = 84;

/**
 * Swipe anywhere to pull the menu out. Areas marked `data-gesture="capture"` keep their own
 * drags, except within 20px of the menu's edge, which always opens the menu. That is the left edge,
 * unless `strip` says that the menu button is in a strip on the right.
 */
export function useMenuGesture(
  root: RefObject<HTMLElement | null>,
  getMotion: () => MenuMotion | null,
  enabled: () => boolean,
  strip: () => Side | null = () => null,
): void {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let dragging = false;

    // Where touch exists, the library follows only fingers, and its click filter (`filterTaps`)
    // blocks every click it saw no tap for: all mouse clicks. There, block only the click that
    // may follow pulling the menu.
    const touch = 'ontouchstart' in window;
    let pulled = false;
    const onDown = () => (pulled = false);
    const onClick = (e: MouseEvent) => {
      if (!pulled || e.detail === 0) return; // 0: from the keyboard
      e.preventDefault();
      e.stopPropagation();
    };
    if (touch) {
      el.addEventListener('pointerdown', onDown, true);
      el.addEventListener('click', onClick, true);
    }

    const gesture = new DragGesture(
      el,
      ({
        first,
        last,
        movement: [moved = 0],
        velocity: [vx = 0],
        direction: [direction = 0],
        event,
        cancel,
        xy,
      }) => {
        const motion = getMotion();
        if (!motion || !enabled()) return cancel();
        const side = strip();
        const inward = side === 'right' ? -1 : 1;
        const mx = moved * inward;
        if (first) {
          dragging = false;
          const target = event.target as HTMLElement | null;
          const box = el.getBoundingClientRect();
          const from = xy[0] - moved;
          const depth = side === 'right' ? box.right - from : from - box.left;
          const fromEdge = depth <= (side ? STRIP_PX : EDGE_PX);
          const captured = target?.closest('[data-gesture="capture"]');
          // Only captures inside this shell count: a preview shell may itself sit in one.
          if (!fromEdge && captured && el.contains(captured)) return cancel();
        }
        if (!dragging) {
          if (last || (!motion.isOpen() && mx <= 0)) return; // nothing to pull
          dragging = pulled = true;
          motion.dragStart();
        }
        motion.dragMove(mx);
        if (last) {
          dragging = false;
          if (/cancel|lostpointercapture/.test(event.type)) motion.dragCancel();
          else motion.dragEnd(vx * direction * inward);
        }
      },
      {
        axis: 'x',
        filterTaps: !touch,
        threshold: 10,
        pointer: { touch: true },
        eventOptions: { passive: true },
      },
    );

    return () => {
      gesture.destroy();
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('click', onClick, true);
    };
  }, []);
}
