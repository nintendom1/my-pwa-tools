// Pure logic for the offline info pane: formatting, readiness and per-tool totals. No browser APIs.
import type {
  OfflineExtra,
  RawEntry,
  Size,
  SizeSegment,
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
 * With no active service worker (`swActive === false`) offline cannot work this session, so the
 * answer is `unavailable` rather than a download prompt that could not fix it.
 */
export function toolReadiness(
  precacheComplete: boolean | null,
  extras: OfflineExtra[],
  cachedExtraIds: ReadonlySet<string> | null,
  swActive: boolean | null = true,
): ToolReadiness {
  if (swActive === false) return 'unavailable';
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
    case 'idbDatabase':
      return (storage.idbDatabasePrefixes ?? []).some((p) => entry.key.startsWith(p));
  }
}

/** Total of the entries matching the tool's declared storage; `'unknown'` if `entries` is null. */
export function toolDataBytes(storage: ToolOffline['storage'], entries: RawEntry[] | null): Size {
  if (entries === null) return 'unknown';
  return entries.reduce((sum, e) => (matchesStorage(storage, e) ? sum + e.bytes : sum), 0);
}

/** Bytes of the caches behind a tool's extras that its own storage declaration does not cover. */
function extrasBytes(tool: { offline?: ToolOffline }, entries: RawEntry[]): number {
  const names = new Set((tool.offline?.extras ?? []).map((e) => e.cacheName));
  return entries.reduce(
    (sum, e) =>
      e.kind === 'cache' && names.has(e.key) && !matchesStorage(tool.offline?.storage, e)
        ? sum + e.bytes
        : sum,
    0,
  );
}

/** Builds one report per tool from probe results. */
export function buildToolReports(
  tools: { id: string; offline?: ToolOffline }[],
  precacheComplete: boolean | null,
  cachedExtraIds: ReadonlyMap<string, ReadonlySet<string>> | null,
  entries: RawEntry[] | null,
  swActive: boolean | null = true,
): ToolReport[] {
  return tools.map((tool) => {
    const extras = tool.offline?.extras ?? [];
    const cached = cachedExtraIds?.get(tool.id) ?? (cachedExtraIds ? new Set<string>() : null);
    const missing =
      cached === null ? [] : extras.filter((e) => !cached.has(e.id)).map((e) => e.label);
    const dataBytes = toolDataBytes(tool.offline?.storage, entries);
    return {
      toolId: tool.id,
      readiness: toolReadiness(precacheComplete, extras, cached, swActive),
      missingExtras: missing,
      dataBytes,
      offlineBytes:
        entries === null || dataBytes === 'unknown'
          ? 'unknown'
          : dataBytes + extrasBytes(tool, entries),
    };
  });
}

/** Segments smaller than this share of the total merge into "Other". */
const MIN_FRACTION = 0.02;

/**
 * Splits the offline total into bar segments: the app precache plus one per tool, biggest first.
 * Empty and unknown sizes are left out; segments under 2% merge into "Other". Fractions sum to 1.
 */
export function buildSizeSegments(
  reports: Pick<ToolReport, 'toolId' | 'offlineBytes'>[],
  appBytes: Size | null,
  labels: Readonly<Record<string, string>> = {},
): SizeSegment[] {
  const parts: { id: string; label: string; bytes: number }[] = [];
  if (typeof appBytes === 'number' && appBytes > 0) {
    parts.push({ id: 'app', label: 'App', bytes: appBytes });
  }
  for (const r of reports) {
    if (typeof r.offlineBytes === 'number' && r.offlineBytes > 0) {
      parts.push({ id: r.toolId, label: labels[r.toolId] ?? r.toolId, bytes: r.offlineBytes });
    }
  }
  const total = parts.reduce((sum, p) => sum + p.bytes, 0);
  if (total <= 0) return [];
  parts.sort((a, b) => b.bytes - a.bytes);
  const big = parts.filter((p) => p.bytes / total >= MIN_FRACTION);
  const small = parts.filter((p) => p.bytes / total < MIN_FRACTION);
  if (small.length > 0) {
    big.push({ id: 'other', label: 'Other', bytes: small.reduce((s, p) => s + p.bytes, 0) });
  }
  return big.map((p) => ({ ...p, fraction: p.bytes / total }));
}
