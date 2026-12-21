// State for "this tool's on-demand pieces are not downloaded yet" prompts inside a tool.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { tools } from '../../tools/registry';
import { cachedExtras, downloadExtra, isOnline, serviceWorkerActive } from './probes';
import type { OfflineExtra } from './types';

export interface ExtrasState {
  /** Declared extras of the tool that are not (validly) in their cache; empty until known. */
  missing: OfflineExtra[];
  /** Whether a service worker is active (`null` unknown). Without one, caching helps nothing. */
  sw: boolean | null;
  online: boolean;
  busy: boolean;
  error: string | null;
  /** True once the first cache check finished. */
  known: boolean;
  refresh: () => Promise<void>;
  download: () => Promise<void>;
}

/** `onDone` runs after every missing extra was downloaded successfully. */
export function useExtras(toolId: string, onDone?: () => void): ExtrasState {
  const [missing, setMissing] = useState<OfflineExtra[]>([]);
  const [sw, setSw] = useState<boolean | null>(null);
  const [online, setOnline] = useState(isOnline);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const extras = tools.find((t) => t.id === toolId)?.offline?.extras ?? [];
    const [cached, active] = await Promise.all([cachedExtras(extras), serviceWorkerActive()]);
    if (!alive.current) return;
    // Unknown cache state (no Cache Storage) offers nothing: a download could not be kept.
    setMissing(cached ? extras.filter((e) => !cached.has(e.id)) : []);
    setSw(active);
    setKnown(true);
  }, [toolId]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const sync = () => setOnline(isOnline());
    addEventListener('online', sync);
    addEventListener('offline', sync);
    return () => {
      alive.current = false;
      removeEventListener('online', sync);
      removeEventListener('offline', sync);
    };
  }, [refresh]);

  const download = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      for (const extra of missing) await downloadExtra(extra);
      await refresh();
      done.current?.();
    } catch (e) {
      if (alive.current)
        setError(
          e instanceof Error && e.message ? e.message : 'The download failed. Try again later.',
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [missing, refresh]);

  return { missing, sw, online, busy, error, known, refresh, download };
}
