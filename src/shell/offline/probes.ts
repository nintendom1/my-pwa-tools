// Thin, feature-detected wrappers around browser storage APIs. Every probe catches its own
// failure (Safari lacks or restricts several of them) and answers null / 'unknown' instead.
import { del, entries as idbEntries, keys as idbKeys } from 'idb-keyval';
import { matchesStorage } from './report';
import type { OfflineExtra, RawEntry, ToolOffline } from './types';

async function safe<T>(fn: () => Promise<T> | T, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

export const isOnline = (): boolean => (typeof navigator === 'undefined' ? true : navigator.onLine);

export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Safari (desktop and iOS) reports rounded, capped storage numbers. */
export const isSafari = (): boolean =>
  /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

export interface StorageEstimate {
  usage: number;
  quota: number;
}

export const estimateStorage = (): Promise<StorageEstimate | null> =>
  safe(async () => {
    const e = await navigator.storage.estimate();
    return e.usage === undefined || e.quota === undefined
      ? null
      : { usage: e.usage, quota: e.quota };
  }, null);

export const isPersisted = (): Promise<boolean | null> =>
  safe(() => navigator.storage.persisted(), null);

export const requestPersist = (): Promise<boolean | null> =>
  safe(() => navigator.storage.persist(), null);

async function responseBytes(res: Response): Promise<number> {
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > 0) return len;
  return (await res.clone().blob()).size;
}

/** Size of one Cache Storage cache, or null when it does not exist. */
async function cacheBytes(name: string): Promise<number | null> {
  if (!(await caches.has(name))) return null;
  const cache = await caches.open(name);
  let total = 0;
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (res) total += await responseBytes(res);
  }
  return total;
}

/** A real file: not an error page and not the SPA's index.html that a dev server falls back to. */
export const isUsableResponse = (res: Response): boolean =>
  res.ok && !(res.headers.get('content-type') ?? '').toLowerCase().includes('text/html');

/** Whether a service worker is active for this page; `null` when they are unsupported. */
export const serviceWorkerActive = (): Promise<boolean | null> =>
  safe(async () => {
    if (!('serviceWorker' in navigator)) return null;
    return Boolean((await navigator.serviceWorker.getRegistration())?.active);
  }, null);

async function precacheNames(): Promise<string[]> {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg?.active) return [];
  return (await caches.keys()).filter((n) => n.includes('precache') && n.includes(reg.scope));
}

/** Size of this app's own precache (the shared "App" segment); null when it cannot be read. */
export const precacheBytes = (): Promise<number | null> =>
  safe(async () => {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return null;
    const names = await precacheNames();
    if (names.length === 0) return null;
    let total = 0;
    for (const n of names) total += (await cacheBytes(n)) ?? 0;
    return total;
  }, null);

/**
 * The Workbox precache is complete once its worker finished installing (install fails otherwise).
 * Still checked against this app's own cache: Workbox names it after the worker's scope, and the
 * shared origin may hold other apps' caches. The page's own scripts and styles must be in it.
 */
export const precacheComplete = (): Promise<boolean | null> =>
  safe(async () => {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return null;
    const names = await precacheNames();
    if (names.length === 0) return false;
    const own = [
      ...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'),
      ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'),
    ].map((el) => ('src' in el ? el.src : el.href));
    if (own.length === 0) return false;
    for (const n of names) {
      const cache = await caches.open(n);
      let all = true;
      for (const u of own) if (!(await cache.match(u, { ignoreSearch: true }))) all = false;
      if (all) return true;
    }
    return false;
  }, null);

/** Extras (by id) whose every URL is in their cache; `null` when Cache Storage is unavailable. */
export const cachedExtras = (extras: OfflineExtra[]): Promise<Set<string> | null> =>
  safe(async () => {
    if (!('caches' in window)) return null;
    const found = new Set<string>();
    for (const extra of extras) {
      const ok = await safe(async () => {
        const urls = await extra.urls();
        if (urls.length === 0 || !(await caches.has(extra.cacheName))) return false;
        const cache = await caches.open(extra.cacheName);
        let all = true;
        for (const u of urls) {
          const res = await cache.match(u);
          if (res && isUsableResponse(res)) continue;
          // Junk cached earlier (for example an HTML fallback) heals to "needs download".
          if (res) await safe(() => cache.delete(u), false);
          all = false;
        }
        return all;
      }, false);
      if (ok) found.add(extra.id);
    }
    return found;
  }, null);

/** "Download now": fetch every URL of an extra into its cache. */
export async function downloadExtra(extra: OfflineExtra): Promise<void> {
  const urls = await extra.urls();
  if (urls.length === 0) throw new Error('Nothing to download');
  const cache = await caches.open(extra.cacheName);
  for (const url of urls) {
    const res = await fetch(url);
    if (!isUsableResponse(res)) {
      await safe(() => cache.delete(url), false);
      throw new Error('The server did not return the file');
    }
    await cache.put(url, res);
  }
}

async function opfsDirBytes(dir: FileSystemDirectoryHandle): Promise<number> {
  let total = 0;
  // The async iterator is not in every TS lib.
  const it = (
    dir as unknown as { values(): AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle> }
  ).values();
  for await (const h of it) {
    total +=
      h.kind === 'file'
        ? (await h.getFile()).size
        : await opfsDirBytes(h as FileSystemDirectoryHandle);
  }
  return total;
}

function valueBytes(v: unknown): number {
  if (v instanceof Blob) return v.size;
  if (v instanceof ArrayBuffer) return v.byteLength;
  try {
    return JSON.stringify(v)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Raw sizes of everything the given tools declared; `null` if any needed API failed. */
export async function readEntries(tools: { offline?: ToolOffline }[]): Promise<RawEntry[] | null> {
  const storages = tools.flatMap((t) => (t.offline?.storage ? [t.offline.storage] : []));
  const out: RawEntry[] = [];
  let failed = false;
  const attempt = async (fn: () => Promise<void> | void) => {
    try {
      await fn();
    } catch {
      failed = true;
    }
  };

  if (storages.some((s) => s.idbKeyPrefixes?.length)) {
    await attempt(async () => {
      for (const [k, v] of await idbEntries()) {
        out.push({ kind: 'idb', key: String(k), bytes: valueBytes(v) });
      }
    });
  }
  const cacheNames = new Set([
    ...storages.flatMap((s) => s.cacheNames ?? []),
    ...tools.flatMap((t) => t.offline?.extras?.map((e) => e.cacheName) ?? []),
  ]);
  for (const name of cacheNames) {
    await attempt(async () => {
      const bytes = await cacheBytes(name);
      if (bytes !== null) out.push({ kind: 'cache', key: name, bytes });
    });
  }
  const dirs = new Set(storages.flatMap((s) => s.opfsDirs ?? []));
  if (dirs.size > 0) {
    await attempt(async () => {
      const root = await navigator.storage.getDirectory();
      for (const name of dirs) {
        try {
          out.push({
            kind: 'opfs',
            key: name,
            bytes: await opfsDirBytes(await root.getDirectoryHandle(name)),
          });
        } catch (e) {
          if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
        }
      }
    });
  }
  for (const key of new Set(storages.flatMap((s) => s.localStorageKeys ?? []))) {
    await attempt(() => {
      const v = localStorage.getItem(key);
      if (v !== null) out.push({ kind: 'localStorage', key, bytes: (key.length + v.length) * 2 });
    });
  }
  const dbPrefixes = storages.flatMap((s) => s.idbDatabasePrefixes ?? []);
  if (dbPrefixes.length > 0 && typeof indexedDB.databases === 'function') {
    await attempt(async () => {
      for (const db of await indexedDB.databases()) {
        if (db.name && dbPrefixes.some((p) => db.name!.startsWith(p)))
          out.push({ kind: 'idbDatabase', key: db.name, bytes: await databaseBytes(db.name) });
      }
    });
  }
  return failed ? null : out;
}

/** Approximate size of a raw IndexedDB database: its stored values summed. Never throws. */
async function databaseBytes(name: string): Promise<number> {
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      let total = 0;
      const stores = [...db.objectStoreNames];
      if (stores.length === 0) return 0;
      const tx = db.transaction(stores, 'readonly');
      await Promise.all(
        stores.map(
          (s) =>
            new Promise<void>((resolve, reject) => {
              const req = tx.objectStore(s).getAll();
              req.onsuccess = () => {
                for (const v of req.result) total += valueBytes(v?.contents ?? v);
                resolve();
              };
              req.onerror = () => reject(req.error);
            }),
        ),
      );
      return total;
    } finally {
      db.close();
    }
  } catch {
    return 0;
  }
}

/** Deletes exactly what the tool declared, nothing else. */
export async function clearToolStorage(
  storage: NonNullable<ToolOffline['storage']>,
): Promise<void> {
  const errors: unknown[] = [];
  const attempt = async (fn: () => Promise<unknown> | void) => {
    try {
      await fn();
    } catch (e) {
      errors.push(e);
    }
  };
  const prefixes = storage.idbKeyPrefixes ?? [];
  if (prefixes.length > 0) {
    await attempt(async () => {
      for (const k of await idbKeys()) {
        if (matchesStorage(storage, { kind: 'idb', key: String(k), bytes: 0 })) await del(k);
      }
    });
  }
  for (const name of storage.cacheNames ?? []) await attempt(() => caches.delete(name));
  for (const name of storage.opfsDirs ?? []) {
    await attempt(async () => {
      const root = await navigator.storage.getDirectory();
      try {
        await root.removeEntry(name, { recursive: true });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
      }
    });
  }
  for (const key of storage.localStorageKeys ?? [])
    await attempt(() => localStorage.removeItem(key));
  const dbPrefixes = storage.idbDatabasePrefixes ?? [];
  if (dbPrefixes.length > 0 && typeof indexedDB.databases === 'function') {
    await attempt(async () => {
      for (const db of await indexedDB.databases()) {
        if (!db.name || !dbPrefixes.some((p) => db.name!.startsWith(p))) continue;
        const name = db.name;
        await new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = req.onerror = req.onblocked = () => resolve();
        });
      }
    });
  }
  if (errors.length > 0) throw new Error('Some data could not be cleared');
}
