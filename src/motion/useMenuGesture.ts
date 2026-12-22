import { DragGesture } from '@use-gesture/vanilla';
import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import type { MenuMotion } from './menuMotion';

const EDGE_PX = 20;

/**
 * Swipe anywhere to pull the menu out. Areas marked `data-gesture="capture"` keep their own
 * drags, except within 20px of the left edge, which always opens the menu.
 */
export function useMenuGesture(
  root: RefObject<HTMLElement | null>,
  getMotion: () => MenuMotion | null,
  enabled: () => boolean,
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
        movement: [mx = 0],
        velocity: [vx = 0],
        direction: [dx = 0],
        event,
        cancel,
        xy,
      }) => {
        const motion = getMotion();
        if (!motion || !enabled()) return cancel();
        if (first) {
          dragging = false;
          const target = event.target as HTMLElement | null;
          const fromEdge = xy[0] - mx - el.getBoundingClientRect().left <= EDGE_PX;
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
          else motion.dragEnd(vx * dx);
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
