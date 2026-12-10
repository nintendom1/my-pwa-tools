import { signal } from '@preact/signals';

/** Desktop (>=1024px) only: whether the pinned sidebar is collapsed. */
export const sidebarCollapsed = signal(false);

const desktop = matchMedia('(min-width: 1024px)');
export const isDesktop = signal(desktop.matches);
desktop.addEventListener('change', (e) => (isDesktop.value = e.matches));
