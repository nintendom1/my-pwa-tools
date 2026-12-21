/**
 * Behaviour of the pull-out menu (GlassMorph + GesturePull): a finger drives the width directly,
 * a tap or release uses a spring, and the rows materialise once per entrance.
 */
import type { Clock } from './clock';
import { cascadeMs } from './holo';
import { CLOSED_PX, maxGlassWidth, openFraction } from './menuGeometry';
import { springSettled, springStep } from './spring';
import type { MotionTokens } from './tokens';
import { shouldOpen } from './release';

export interface MenuFrame {
  expanded: boolean;
  width: number;
  height: number;
  fullWidth: number;
  /** ms since the entrance began, or null once the rows are settled */
  elapsed: number | null;
}

export interface MenuMotion {
  open: () => void;
  close: () => void;
  dragStart: () => void;
  /** `dx`: finger travel since the drag started */
  dragMove: (dx: number) => void;
  /** `velocity`: px/ms, positive = rightward */
  dragEnd: (velocity: number) => void;
  dragCancel: () => void;
  /** Repaint after a resize, token change or reduced-motion change. */
  refresh: () => void;
  isOpen: () => boolean;
  dispose: () => void;
}

export function createMenuMotion(opts: {
  clock: Clock;
  tokens: () => MotionTokens;
  reduced: () => boolean;
  size: () => { width: number; height: number };
  rows: () => number;
  paint: (frame: MenuFrame) => void;
  onOpenChange: (open: boolean) => void;
}): MenuMotion {
  const { clock } = opts;
  let wantOpen = false;
  let expanded = false;
  let width = CLOSED_PX;
  let velocity = 0;
  let entrance: number | null = null;
  // Height has its own spring, independent of how far the finger has pulled.
  let height = CLOSED_PX;
  let heightVelocity = 0;
  let drag: { startWidth: number; wasOpen: boolean } | null = null;
  let last = 0;
  let unsubscribe: (() => void) | null = null;

  const menu = () => opts.tokens().menu;
  const maxWidth = () => maxGlassWidth(opts.size().width, menu());
  const goal = () => (wantOpen ? maxWidth() : CLOSED_PX);

  const fullHeight = () => Math.max(CLOSED_PX, opts.size().height);
  const heightGoal = () => (wantOpen || drag ? fullHeight() : CLOSED_PX);

  const stop = () => {
    unsubscribe?.();
    unsubscribe = null;
  };

  const paint = () => {
    const m = menu();
    const reduced = opts.reduced();
    const since = entrance === null ? Infinity : clock.now() - entrance;
    opts.paint({
      expanded,
      width: expanded ? width : CLOSED_PX,
      height: expanded ? height : CLOSED_PX,
      fullWidth: maxWidth(),
      elapsed: !reduced && expanded && since < cascadeMs(opts.rows(), m) ? since : null,
    });
  };

  const finishClose = () => {
    expanded = false;
    entrance = null;
    height = CLOSED_PX;
    heightVelocity = 0;
    width = CLOSED_PX;
    velocity = 0;
  };

  const tick = () => {
    const now = clock.now();
    const dt = now - last;
    last = now;
    const m = menu();
    let moving = false;
    if (!drag) {
      const s = springStep(
        { x: width, v: velocity },
        goal(),
        dt,
        m.springStiffness,
        m.springDamping,
      );
      if (springSettled(s, goal())) {
        width = goal();
        velocity = 0;
      } else {
        width = Math.min(maxWidth(), Math.max(CLOSED_PX, s.x));
        velocity = s.v;
        moving = true;
      }
    }
    let resizing = false;
    if (expanded) {
      const to = heightGoal();
      const s = springStep(
        { x: height, v: heightVelocity },
        to,
        dt,
        m.heightSpringStiffness,
        m.heightSpringDamping,
      );
      resizing = !springSettled(s, to);
      height = resizing ? Math.max(CLOSED_PX, s.x) : to;
      heightVelocity = resizing ? s.v : 0;
    }
    // Closed only once both directions have come to rest.
    if (!drag && !wantOpen && !moving && !resizing) finishClose();
    const entering =
      !opts.reduced() &&
      expanded &&
      entrance !== null &&
      now - entrance < cascadeMs(opts.rows(), m);
    paint();
    if (!moving && !entering && !resizing) stop();
  };

  const run = () => {
    if (!unsubscribe) {
      last = clock.now();
      unsubscribe = clock.subscribe(tick);
    }
  };

  /** Jump to where the motion would end up. Only for changes with no gesture to animate. */
  const snap = () => {
    stop();
    velocity = 0;
    if (expanded) {
      height = heightGoal();
      heightVelocity = 0;
    }
    if (!drag) {
      if (wantOpen) width = maxWidth();
      else finishClose();
    }
    paint();
  };

  const begin = () => {
    if (expanded) return; // still on screen (maybe retracting): don't replay the entrance
    expanded = true;
    entrance = clock.now();
  };

  const setOpen = (open: boolean) => {
    const changed = open !== wantOpen;
    wantOpen = open;
    if (open) begin();
    if (changed) opts.onOpenChange(open);
    paint();
    if (expanded) run();
  };

  return {
    open() {
      drag = null;
      setOpen(true);
    },
    close() {
      drag = null;
      setOpen(false);
    },
    dragStart() {
      drag = { startWidth: width, wasOpen: wantOpen };
      velocity = 0;
      begin();
      run();
    },
    dragMove(dx) {
      if (!drag) return;
      width = Math.min(maxWidth(), Math.max(CLOSED_PX, drag.startWidth + dx));
      run(); // the frame clock paints it, at most once per frame
    },
    dragEnd(v) {
      if (!drag) return;
      const open = shouldOpen(openFraction(width, maxWidth()), v, drag.wasOpen);
      drag = null;
      velocity = v * 1000;
      setOpen(open);
    },
    dragCancel() {
      if (!drag) return;
      const { wasOpen } = drag;
      drag = null;
      setOpen(wasOpen);
    },
    refresh() {
      if (opts.reduced()) return snap();
      paint();
      if (expanded) run();
    },
    isOpen: () => wantOpen,
    dispose: stop,
  };
}
