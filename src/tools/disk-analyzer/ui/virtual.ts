import { useEffect, useRef, useState } from 'preact/hooks';

/** Dependency-free fixed-row-height virtualization: only the visible rows are rendered. */
export function useVirtual(count: number, rowHeight: number, overscan = 8) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ top, height }, set] = useState({ top: 0, height: 600 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => set({ top: el.scrollTop, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const start = Math.max(0, Math.floor(top / rowHeight) - overscan);
  const end = Math.min(count, Math.ceil((top + height) / rowHeight) + overscan);
  return {
    ref,
    onScroll: (e: Event) =>
      set({
        top: (e.currentTarget as HTMLElement).scrollTop,
        height: (e.currentTarget as HTMLElement).clientHeight,
      }),
    start,
    end,
    padTop: start * rowHeight,
    padBottom: Math.max(0, (count - end) * rowHeight),
    scrollTo(index: number) {
      const el = ref.current;
      if (!el) return;
      const y = index * rowHeight;
      if (y < el.scrollTop) el.scrollTop = y;
      else if (y + rowHeight > el.scrollTop + el.clientHeight)
        el.scrollTop = y + rowHeight - el.clientHeight;
    },
  };
}
