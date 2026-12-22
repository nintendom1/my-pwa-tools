/**
 * Split view's state: one or two panes, each a whole shell with its own navigation. The address and
 * Back belong to `main`; `other` is only noted at the end of the address, so a reload finds it.
 */
import { computed, signal, type Signal } from '@preact/signals';
import { createContext, type ComponentType } from 'preact';
import { useContext } from 'preact/hooks';
import type { Navigator } from './navigation';
import { hashFor } from './routes';
import { insets } from './strip';

export interface Pane {
  key: number;
  nav: Navigator<ComponentType>;
  /** the open card, if it shows a board */
  card: Signal<string | null>;
}

let keys = 0;
export const createPane = (nav: Navigator<ComponentType>): Pane => ({
  key: ++keys,
  nav,
  card: signal(null),
});

export const main = signal<Pane | null>(null);
export const other = signal<Pane | null>(null);
/** `main` is on the right, or at the bottom. */
export const flipped = signal(false);
/** Where the divider is, as a share of the window. */
export const at = signal(0.5);
/** The side used last. Shortcuts go there, and it stays when there is only room for one. */
export const active = signal<Pane | null>(null);
export const isSplit = computed(() => other.value !== null);

const PaneContext = createContext<Pane | null>(null);
export const PaneProvider = PaneContext.Provider;
/** The pane a component is in; null in a preview. */
export const usePane = (): Pane | null => useContext(PaneContext);

/** What a pane shows or is about to show. */
export const shownIn = (pane: Pane | null): string | null => {
  const s = pane?.nav.state.value;
  return s?.current?.id ?? s?.target ?? null;
};

/** Also true while it is still loading that, or failed to: it must not open on the other side too. */
export const holds = (pane: Pane | null, id: string): boolean => {
  const s = pane?.nav.state.peek();
  return !!s && (s.current?.id === id || s.target === id);
};

/** The end of the address: `~/tools/<id>` or `~/boards/<uid>`, with `~~` when the sides are swapped. */
export const suffix = (): string => {
  const id = shownIn(other.value);
  return id ? `${flipped.value ? '~~' : '~'}${hashFor(id).slice(1)}` : '';
};

/** Is this window-wide event (a key, a paste, a drop) meant for the pane? */
export function isFor(pane: Pane | null, e: Event): boolean {
  if (!pane || !other.peek()) return true;
  const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-pane]');
  return el ? el.dataset.pane === String(pane.key) : active.peek() === pane;
}

// --- room -------------------------------------------------------------------

export type Axis = 'row' | 'column';
export const size = signal({ width: 0, height: 0 });
/** Side by side in a wide window, one above the other in a tall one. */
export const axis = computed((): Axis => (size.value.width > size.value.height ? 'row' : 'column'));

const SIDE_PX = 320;
export function hasRoom(
  { width, height }: { width: number; height: number },
  { left, right }: { left: number; right: number },
): boolean {
  if (width > height) return width / 2 - Math.max(left, right) >= SIDE_PX;
  return width >= 600 && height / 2 >= SIDE_PX;
}
export const canSplit = computed(() => hasRoom(size.value, insets.value));

const MIN_PX = { row: 300, column: 240 };
const SNAPS = [1 / 2, 1 / 3, 2 / 3];
/**
 * Where the divider ends up when it is let go: at a share, or closing the side it was dragged onto.
 */
export function settle(share: number, length: number, axis: Axis): number | 'first' | 'second' {
  const min = MIN_PX[axis] / length;
  if (share < min / 2) return 'first';
  if (1 - share < min / 2) return 'second';
  const snap = SNAPS.find((s) => Math.abs(s - share) < 0.05 && s >= min && 1 - s >= min);
  return snap ?? Math.min(1 - min, Math.max(min, share));
}
