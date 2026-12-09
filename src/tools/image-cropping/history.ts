import { signal } from '@preact/signals';

/**
 * Snapshot undo/redo. Snapshots are references (state is replaced immutably), so recording
 * is O(1) and no photo data is copied.
 */
export function createHistory<T>(read: () => T, write: (v: T) => void, cap = 20) {
  const past: T[] = [];
  const future: T[] = [];
  const canUndo = signal(false);
  const canRedo = signal(false);
  const sync = () => {
    canUndo.value = past.length > 0;
    canRedo.value = future.length > 0;
  };
  return {
    canUndo,
    canRedo,
    /** Call right before a change. */
    record(): void {
      past.push(read());
      if (past.length > cap) past.shift();
      future.length = 0;
      sync();
    },
    undo(): boolean {
      const prev = past.pop();
      if (prev === undefined) return false;
      future.push(read());
      write(prev);
      sync();
      return true;
    },
    redo(): boolean {
      const next = future.pop();
      if (next === undefined) return false;
      past.push(read());
      write(next);
      sync();
      return true;
    },
    clear(): void {
      past.length = 0;
      future.length = 0;
      sync();
    },
  };
}
