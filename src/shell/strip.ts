/**
 * iPhone Duo keeps a strip beside its camera clear of apps' content: closed, and open in
 * landscape. An installed web app may draw in it, so the shell puts its buttons there. It shows up
 * as a wide safe area on one side only; an ordinary iPhone in landscape has a narrower one on both.
 */
import { computed, signal } from '@preact/signals';

export type Side = 'left' | 'right';

export function stripSide(left: number, right: number): Side | null {
  if (Math.max(left, right) < 72 || Math.min(left, right) > 20) return null;
  return left > right ? 'left' : 'right';
}

/** Safe area at the sides of the window, in px. */
export const insets = signal({ left: 0, right: 0 });
export const strip = computed(() => stripSide(insets.value.left, insets.value.right));

/** The safe area has no event of its own, so watch something that is as wide as it is. */
export function watchInsets(): () => void {
  const probes = (['left', 'right'] as const).map((side) => {
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;visibility:hidden;width:env(safe-area-inset-${side},0px)`;
    document.body.append(el);
    return el;
  });
  const read = () => {
    const [left = 0, right = 0] = probes.map((el) => el.offsetWidth);
    insets.value = { left, right };
  };
  read();
  const observer = new ResizeObserver(read);
  probes.forEach((el) => observer.observe(el));
  return () => {
    observer.disconnect();
    probes.forEach((el) => el.remove());
  };
}
