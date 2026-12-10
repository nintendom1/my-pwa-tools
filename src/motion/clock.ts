/**
 * One requestAnimationFrame-driven playback clock. It only schedules frames while someone is
 * subscribed and time is moving, so idle UI costs nothing.
 */
export interface ClockEnv {
  now: () => number;
  raf: (cb: () => void) => number;
  caf: (id: number) => void;
}

export interface Clock {
  /** Playback time in ms. */
  now: () => number;
  subscribe: (fn: (t: number) => void) => () => void;
  pause: () => void;
  resume: () => void;
  seek: (t: number) => void;
  setSpeed: (speed: number) => void;
  /** Bound playback to `duration` ms (null = endless), optionally repeating. */
  setRange: (duration: number | null, loop?: boolean) => void;
  isPaused: () => boolean;
  dispose: () => void;
}

const browserEnv: ClockEnv = {
  now: () => performance.now(),
  raf: (cb) => requestAnimationFrame(cb),
  caf: (id) => cancelAnimationFrame(id),
};

export function createClock(env: ClockEnv = browserEnv): Clock {
  const subs = new Set<(t: number) => void>();
  let base = 0;
  let since: number | null = null; // real time playback last (re)started; null before first read
  let speed = 1;
  let paused = false;
  let duration: number | null = null;
  let loop = false;
  let frame: number | null = null;

  const raw = () => {
    if (since === null) since = env.now();
    return paused ? base : base + (env.now() - since) * speed;
  };
  const now = () => {
    const t = raw();
    if (duration === null) return t;
    return loop && duration > 0 ? t % duration : Math.min(t, duration);
  };
  /** Re-anchor so a change of speed or pause state doesn't make time jump. */
  const anchor = (t = now()) => {
    base = t;
    since = env.now();
  };
  const finished = () => duration !== null && !loop && raw() >= duration;
  const emit = () => {
    const t = now();
    for (const fn of [...subs]) fn(t);
  };
  const schedule = () => {
    if (frame !== null || paused || subs.size === 0) return;
    frame = env.raf(() => {
      frame = null;
      const done = finished();
      emit();
      if (!done) schedule();
    });
  };
  const stop = () => {
    if (frame !== null) env.caf(frame);
    frame = null;
  };

  return {
    now,
    subscribe(fn) {
      subs.add(fn);
      schedule();
      return () => {
        subs.delete(fn);
        if (subs.size === 0) stop();
      };
    },
    pause() {
      if (paused) return;
      anchor();
      paused = true;
      stop();
    },
    resume() {
      if (!paused) return schedule();
      paused = false;
      since = env.now();
      schedule();
    },
    seek(t) {
      anchor(t);
      emit();
      schedule();
    },
    setSpeed(s) {
      anchor();
      speed = s;
    },
    setRange(d, repeat = false) {
      anchor();
      duration = d;
      loop = repeat;
      schedule();
    },
    isPaused: () => paused,
    dispose() {
      subs.clear();
      stop();
    },
  };
}
