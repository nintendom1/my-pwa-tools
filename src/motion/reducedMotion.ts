/** Motion is reduced if the app setting OR the system asks for it. Both are live. */
import { computed, signal } from '@preact/signals';
import { settings } from '../shell/settings';

const query =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export const systemReducedMotion = signal(query?.matches ?? false);
query?.addEventListener('change', (e) => (systemReducedMotion.value = e.matches));

export const reducedMotion = computed(
  () => settings.value.reducedMotion || systemReducedMotion.value,
);
