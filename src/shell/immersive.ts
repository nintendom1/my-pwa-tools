/**
 * Lets a tool fill the screen: the shell hides its header bar and, in split view, the other side.
 * The menu button, the edge swipe and the leave guard stay.
 */
import { signal } from '@preact/signals';
import type { Pane } from './panes';

/** The pane that fills the screen. */
export const immersive = signal<Pane | null>(null);

/** The tool sets it while its content wants the whole screen and clears it on unmount. */
export function setImmersive(on: boolean, pane: Pane | null): void {
  if (on) immersive.value = pane;
  else if (immersive.peek() === pane) immersive.value = null;
}
