import { useEffect } from 'preact/hooks';

/** Single-key shortcuts that are ignored while typing in a field. */
export function useShortcuts(map: Record<string, (e: KeyboardEvent) => void>, active = true) {
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable);
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing && e.key !== 'Escape') return;
      const fn = map[e.key];
      if (fn) {
        fn(e);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
}
