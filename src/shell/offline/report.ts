/* eslint-disable @typescript-eslint/no-unused-vars -- stub signatures until A1 */
// Pure logic for the offline info pane. Bodies are implemented in A1.
import type { OfflineExtra, RawEntry, Size, ToolOffline, ToolReadiness, ToolReport } from './types';

const todo = (): never => {
  throw new Error('not implemented');
};

/** "1.5 MB", "12 KB"; `'unknown'` becomes "Unknown". */
export function formatBytes(_bytes: Size): string {
  return todo();
}

/**
 * Ready when the precache is complete and every extra is cached.
 * `precacheComplete` and `cachedExtraIds` are `null` when they could not be probed.
 */
export function toolReadiness(
  _precacheComplete: boolean | null,
  _extras: OfflineExtra[],
  _cachedExtraIds: ReadonlySet<string> | null,
): ToolReadiness {
  return todo();
}

/** Total of the entries matching the tool's declared storage; `'unknown'` if `entries` is null. */
export function toolDataBytes(_storage: ToolOffline['storage'], _entries: RawEntry[] | null): Size {
  return todo();
}

/** Builds one report per tool from probe results. */
export function buildToolReports(
  _tools: { id: string; offline?: ToolOffline }[],
  _precacheComplete: boolean | null,
  _cachedExtraIds: ReadonlyMap<string, ReadonlySet<string>> | null,
  _entries: RawEntry[] | null,
): ToolReport[] {
  return todo();
}
