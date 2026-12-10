/**
 * Navigation state, kept apart from how it is animated. It loads the target while the current
 * workspace stays in place, and a request that has been superseded or cancelled can never
 * commit, fail or show anything.
 */
import { signal, type ReadonlySignal } from '@preact/signals';

export type NavStatus =
  /** nothing happening */
  | 'idle'
  /** loading, still inside the delay: nothing is shown */
  | 'pending'
  /** loading, indicator shown */
  | 'loading'
  | 'error'
  /** new workspace is in, blur is lifting */
  | 'resolving'
  /** abandoned, blur is lifting off the old workspace */
  | 'canceled';

export interface Workspace<M> {
  id: string;
  module: M;
}

export interface NavState<M> {
  status: NavStatus;
  current: Workspace<M> | null;
  target: string | null;
  requestId: number;
  /** 0..1, only when the loader can really measure it */
  progress: number | null;
  /** how many times loading the target has failed */
  failures: number;
}

export interface LoadContext {
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
}

export interface Navigator<M> {
  state: ReadonlySignal<NavState<M>>;
  request: (id: string) => void;
  cancel: () => boolean;
  retry: () => void;
  /** The presentation calls this once the blur has lifted. */
  settle: () => void;
  clearCache: () => void;
  dispose: () => void;
}

export const isPending = (s: NavStatus): boolean =>
  s === 'pending' || s === 'loading' || s === 'error';

export function createNavigator<M>(opts: {
  load: (id: string, ctx: LoadContext) => Promise<M>;
  delayMs: () => number;
}): Navigator<M> {
  const cache = new Map<string, M>();
  const failures = new Map<string, number>();
  const state = signal<NavState<M>>({
    status: 'idle',
    current: null,
    target: null,
    requestId: 0,
    progress: null,
    failures: 0,
  });
  let abort: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const set = (patch: Partial<NavState<M>>) => (state.value = { ...state.peek(), ...patch });
  const overlayShown = () => {
    const s = state.peek().status;
    return s === 'loading' || s === 'error' || s === 'resolving' || s === 'canceled';
  };
  const stop = () => {
    abort?.abort();
    abort = null;
    clearTimeout(timer);
  };

  const commit = (id: string, module: M) => {
    const shown = overlayShown();
    clearTimeout(timer);
    abort = null;
    set({
      status: shown ? 'resolving' : 'idle',
      current: { id, module },
      target: shown ? id : null,
      progress: null,
      failures: 0,
    });
  };

  const start = (id: string) => {
    const shown = overlayShown();
    stop();
    const requestId = state.peek().requestId + 1;
    const cached = cache.get(id);
    if (cached !== undefined) {
      set({ requestId });
      commit(id, cached);
      return;
    }
    const controller = new AbortController();
    abort = controller;
    const stale = () => state.peek().requestId !== requestId;
    set({
      status: shown ? 'loading' : 'pending',
      target: id,
      requestId,
      progress: null,
      failures: failures.get(id) ?? 0,
    });
    if (!shown) {
      timer = setTimeout(() => {
        if (!stale() && state.peek().status === 'pending') set({ status: 'loading' });
      }, opts.delayMs());
    }
    const onProgress = (p: number) => {
      if (!stale()) set({ progress: Math.min(1, Math.max(0, p)) });
    };
    opts.load(id, { signal: controller.signal, onProgress }).then(
      (module) => {
        // A late result is still worth keeping for next time, it just never activates.
        cache.set(id, module);
        failures.delete(id);
        if (!stale()) commit(id, module);
      },
      (error: unknown) => {
        if (stale()) return;
        console.error(`Could not load "${id}"`, error);
        clearTimeout(timer);
        const count = (failures.get(id) ?? 0) + 1;
        failures.set(id, count);
        set({ status: 'error', failures: count, progress: null });
      },
    );
  };

  const cancel = (): boolean => {
    const s = state.peek();
    if (!isPending(s.status)) return false;
    const shown = s.status !== 'pending';
    stop();
    set({
      status: shown ? 'canceled' : 'idle',
      target: shown ? s.target : null,
      requestId: s.requestId + 1,
      progress: null,
    });
    return true;
  };

  return {
    state,
    request(id) {
      const s = state.peek();
      if (s.current?.id === id) {
        cancel(); // going back to where we are abandons whatever was pending
        return;
      }
      if (s.target === id && (s.status === 'pending' || s.status === 'loading')) return;
      start(id);
    },
    cancel,
    retry() {
      const s = state.peek();
      if (s.status === 'error' && s.target) start(s.target);
    },
    settle() {
      const s = state.peek().status;
      if (s === 'resolving' || s === 'canceled') set({ status: 'idle', target: null });
    },
    clearCache() {
      cache.clear();
      failures.clear();
    },
    dispose: stop,
  };
}
