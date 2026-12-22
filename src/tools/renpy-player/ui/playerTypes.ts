import type { Dispatch, StateUpdater } from 'preact/hooks';

export type Stage =
  | { kind: 'preparing' }
  | { kind: 'running'; frozen: boolean; webgl: boolean }
  | { kind: 'blocked'; message: string; offline?: boolean }
  | { kind: 'stopped'; reason: string; clean: boolean };

/** Mutable bits shared by the session and message hooks (not rendered, so a ref). */
export interface LiveState {
  lastBeat: number;
  log: string[];
  /** When this attempt began, for the times in the log. */
  startedAt: number;
  crashes: number;
}

/** Engine status text and fraction (0..1, when known) shown on the loading screen. */
export interface Progress {
  text: string;
  value?: number;
}

/** What the two Player hooks share; every member is stable across renders. */
export interface PlayerShared {
  live: { current: LiveState };
  setStage: Dispatch<StateUpdater<Stage>>;
  setLog: Dispatch<StateUpdater<string[]>>;
  setProgress: Dispatch<StateUpdater<Progress | null>>;
  /** True once the game's first frame is up (the host page's `started`). */
  setStarted: Dispatch<StateUpdater<boolean>>;
}
