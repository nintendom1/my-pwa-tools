import { DragGesture } from '@use-gesture/vanilla';
import { animate } from 'motion';
import { useEffect } from 'preact/hooks';
import { drawerOpen } from './state';
import { progressFrom, shouldOpen } from './drawerMath';

const EDGE_PX = 20;
const desktop = () => window.matchMedia('(min-width: 1024px)').matches;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Els {
  shell: HTMLElement;
  drawer: HTMLElement;
  scrim: HTMLElement;
}

export function useDrawerGesture(get: () => Els | null): void {
  useEffect(() => {
    const els = get();
    if (!els) return;
    const { shell, drawer, scrim } = els;
    let progress = drawerOpen.value ? 1 : 0;
    let dragging = false;
    let startOpen = false;
    let flickVelocity = 0;
    let anim: { stop: () => void } | null = null;

    const paint = (p: number) => {
      progress = p;
      drawer.style.transform = `translate3d(${(p - 1) * 100}%, 0, 0)`;
      scrim.style.opacity = String(p * 0.4);
      scrim.style.pointerEvents = p > 0 ? 'auto' : 'none';
    };

    const settle = (open: boolean, velocity = 0) => {
      anim?.stop();
      const to = open ? 1 : 0;
      if (reduced()) return paint(to);
      anim = animate(progress, to, {
        type: 'spring',
        stiffness: 420,
        damping: 40,
        velocity,
        onUpdate: paint,
      });
    };

    paint(progress);
    const unsub = drawerOpen.subscribe((open) => {
      // An outside change (button, scrim, release) always wins, even if a cancelled drag never ended.
      dragging = false;
      settle(open, flickVelocity);
      flickVelocity = 0;
    });

    const gesture = new DragGesture(
      shell,
      ({
        first,
        last,
        movement: [mx = 0],
        velocity: [vx = 0],
        direction: [dx = 1],
        event,
        cancel,
        xy,
      }) => {
        if (desktop()) return cancel();
        if (first) {
          const target = event.target as HTMLElement | null;
          const fromEdge = xy[0] - mx <= EDGE_PX;
          if (!fromEdge && target?.closest('[data-gesture="capture"]')) return cancel();
          startOpen = drawerOpen.value;
          dragging = true;
          anim?.stop();
        }
        if (!dragging) return;
        const width = drawer.offsetWidth || 300;
        paint(progressFrom(startOpen, mx, width));
        if (last) {
          dragging = false;
          const open = shouldOpen(progress, (vx * dx) / 1, startOpen);
          flickVelocity = (vx * dx * 1000) / width;
          if (open === drawerOpen.value) settle(open, flickVelocity);
          else drawerOpen.value = open;
        }
      },
      {
        axis: 'x',
        filterTaps: true,
        threshold: 10,
        pointer: { touch: true },
        eventOptions: { passive: true },
      },
    );

    return () => {
      unsub();
      gesture.destroy();
      anim?.stop();
    };
  }, []);
}
