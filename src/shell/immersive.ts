/**
 * Lets a tool ask the shell to hide its header bar (immersive mode). MotionShell adds an
 * `immersive` class on the shell root; the menu button, the edge swipe and the leave guard stay.
 */
import { signal } from '@preact/signals';

export const immersive = signal(false);

/** The tool sets it while its content wants the whole screen and clears it on unmount. */
export function setImmersive(on: boolean): void {
  immersive.value = on;
}
