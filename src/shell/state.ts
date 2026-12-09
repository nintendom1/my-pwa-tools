import { signal } from '@preact/signals';

export const drawerOpen = signal(false);
/** Desktop (>=1024px) only: whether the pinned sidebar is collapsed. */
export const sidebarCollapsed = signal(false);
