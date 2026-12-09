/** True when keyboard/paste input belongs to a text field rather than the collage. */
export const inTextField = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('input[type=text], textarea, [contenteditable]');
