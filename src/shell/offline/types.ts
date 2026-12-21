// Contract for the offline info pane (issue #20). Type-only: registry.ts imports this in the initial bundle.

/** A piece a tool fetches on first use (e.g. a decoder); it is not in the precache. */
export interface OfflineExtra {
  id: string;
  /** Shown in the pane, e.g. "HEIC decoder". */
  label: string;
  /** Cache Storage name the service worker stores it in. */
  cacheName: string;
  /** Absolute URLs to fetch for "Download now" and to check for in `cacheName`. */
  urls: () => Promise<string[]>;
  /** Rough download size, shown before fetching. */
  approxBytes?: number;
}

/** Where a tool keeps data, so the pane can size it and "Clear" can delete exactly that. */
export interface ToolStorage {
  /** idb-keyval keys starting with any of these. */
  idbKeyPrefixes?: string[];
  cacheNames?: string[];
  /** Top-level OPFS directory names. */
  opfsDirs?: string[];
  localStorageKeys?: string[];
  /** Names of raw IndexedDB databases (not idb-keyval keys) starting with any of these. */
  idbDatabasePrefixes?: string[];
}

export interface ToolOffline {
  extras?: OfflineExtra[];
  storage?: ToolStorage;
}

/** One cached or stored item, as read by a probe. */
export interface RawEntry {
  kind: 'idb' | 'cache' | 'opfs' | 'localStorage' | 'idbDatabase';
  /** idb key, cache name, directory name, localStorage key or IndexedDB database name. */
  key: string;
  bytes: number;
}

/** `unknown` means the API is missing or threw, never a guess. */
export type Size = number | 'unknown';

/**
 * `unavailable`: no active service worker, so offline cannot work in this session (dev, or the
 * worker is still installing). `needs-download`: a worker is active but something is missing.
 */
export type ToolReadiness = 'ready' | 'needs-download' | 'unavailable' | 'unknown';

export interface ToolReport {
  toolId: string;
  readiness: ToolReadiness;
  /** Labels of extras not yet cached. */
  missingExtras: string[];
  dataBytes: Size;
  /** Declared data plus the caches of the tool's extras. */
  offlineBytes: Size;
}

/** One slice of the stacked size bar. `fraction` is 0..1 of the total. */
export interface SizeSegment {
  id: string;
  label: string;
  bytes: number;
  fraction: number;
}
