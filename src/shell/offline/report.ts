// Pure logic for the offline info pane: formatting, readiness and per-tool totals. No browser APIs.
import type {
  OfflineExtra,
  RawEntry,
  Size,
  ToolOffline,
  ToolReadiness,
  ToolReport,
  ToolStorage,
} from './types';

/** "1.5 MB", "12 KB"; `'unknown'` becomes "Unknown". */
export function formatBytes(bytes: Size): string {
  if (bytes === 'unknown' || !Number.isFinite(bytes) || bytes < 0) return 'Unknown';
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  const text = value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, '');
  return `${text} ${units[unit]}`;
}

/**
 * Ready when the precache is complete and every extra is cached.
 * `precacheComplete` and `cachedExtraIds` are `null` when they could not be probed.
 */
export function toolReadiness(
  precacheComplete: boolean | null,
  extras: OfflineExtra[],
  cachedExtraIds: ReadonlySet<string> | null,
): ToolReadiness {
  if (precacheComplete === false) return 'needs-download';
  if (extras.length > 0) {
    if (cachedExtraIds === null) return 'unknown';
    if (extras.some((e) => !cachedExtraIds.has(e.id))) return 'needs-download';
  }
  return precacheComplete === null ? 'unknown' : 'ready';
}

/** True when `entry` is one of the items the tool declared as its own. */
export function matchesStorage(storage: ToolStorage | undefined, entry: RawEntry): boolean {
  if (!storage) return false;
  switch (entry.kind) {
    case 'idb':
      return (storage.idbKeyPrefixes ?? []).some((p) => entry.key.startsWith(p));
    case 'cache':
      return (storage.cacheNames ?? []).includes(entry.key);
    case 'opfs':
      return (storage.opfsDirs ?? []).includes(entry.key);
    case 'localStorage':
      return (storage.localStorageKeys ?? []).includes(entry.key);
  }
}

/** Total of the entries matching the tool's declared storage; `'unknown'` if `entries` is null. */
export function toolDataBytes(storage: ToolOffline['storage'], entries: RawEntry[] | null): Size {
  if (entries === null) return 'unknown';
  return entries.reduce((sum, e) => (matchesStorage(storage, e) ? sum + e.bytes : sum), 0);
}

/** Builds one report per tool from probe results. */
export function buildToolReports(
  tools: { id: string; offline?: ToolOffline }[],
  precacheComplete: boolean | null,
  cachedExtraIds: ReadonlyMap<string, ReadonlySet<string>> | null,
  entries: RawEntry[] | null,
): ToolReport[] {
  return tools.map((tool) => {
    const extras = tool.offline?.extras ?? [];
    const cached = cachedExtraIds?.get(tool.id) ?? (cachedExtraIds ? new Set<string>() : null);
    const missing =
      cached === null ? [] : extras.filter((e) => !cached.has(e.id)).map((e) => e.label);
    return {
      toolId: tool.id,
      readiness: toolReadiness(precacheComplete, extras, cached),
      missingExtras: missing,
      dataBytes: toolDataBytes(tool.offline?.storage, entries),
    };
  });
}
