/** True when keyboard/paste input belongs to a text field rather than the collage. */
export const inTextField = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('input[type=text], textarea, [contenteditable]');

/**
 * Re-derives which cell the pointer is over once the layout has settled. CSS :hover and
 * pointerenter don't fire after a drag or drop ends without the pointer moving, which left a
 * cell without its floating buttons.
 */
export function refreshHover(x: number, y: number, set: (id: string | null) => void): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('.cell');
      set(cell?.dataset.photoId ?? null);
    }),
  );
}
