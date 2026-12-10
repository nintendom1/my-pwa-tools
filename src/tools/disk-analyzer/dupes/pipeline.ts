// Progressive duplicate detection (never by file name):
//   1. group by exact size   2. drop singletons   3. hash three 64 KB ranges
//   4. stream a full hash for what is left   5. revalidate before any future destructive action
import { createBLAKE3, createXXHash64 } from 'hash-wasm';
import type { FsDir } from '../fs/source';
import type { Settings } from '../types';

export interface DupeFile {
  path: string;
  name: string;
  size: number;
  mtime: number;
  dir: FsDir;
}

export interface DupeGroup {
  size: number;
  files: DupeFile[];
}

type DupeSettings = Settings['dupes'];

export interface DupeOptions extends DupeSettings {
  /** Paths already covered by other findings (dependencies, protected folders…). */
  exclude?: (path: string) => boolean;
  signal?: AbortSignal;
  onProgress?: (note: string) => void;
}

const RANGE = 64 * 1024;
const CHUNK = 8 * 1024 * 1024;

export async function pool<T>(
  items: T[],
  width: number,
  fn: (x: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let i = 0;
  const run = async () => {
    while (i < items.length && !signal?.aborted) await fn(items[i++]!);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, items.length)) }, run));
}

const lower = (s: string) => s.toLowerCase();

export function candidateFiles(files: DupeFile[], o: DupeOptions): DupeFile[] {
  const inc = o.includeExt.map(lower);
  const exc = o.excludeExt.map(lower);
  const dirs = o.excludeDirs.map(lower).filter(Boolean);
  return files.filter((f) => {
    if (f.size < Math.max(1, o.minBytes)) return false;
    const ext = f.name.includes('.') ? lower(f.name.slice(f.name.lastIndexOf('.'))) : '';
    if (inc.length && !inc.includes(ext)) return false;
    if (exc.includes(ext)) return false;
    const p = lower(f.path);
    if (dirs.some((d) => p.includes(`/${d}/`))) return false;
    return !o.exclude?.(f.path);
  });
}

/** Hash of the first, middle and last 64 KB. Files this small are hashed whole in the full step. */
export async function partialHash(f: DupeFile): Promise<string> {
  const h = await createXXHash64();
  h.init();
  const offsets = [0, Math.max(0, Math.floor(f.size / 2 - RANGE / 2)), Math.max(0, f.size - RANGE)];
  for (const at of [...new Set(offsets)]) h.update(await f.dir.read(f.name, at, RANGE));
  return h.digest();
}

/** Streaming full-content hash; never holds more than one chunk in memory. */
export async function fullHash(f: DupeFile, signal?: AbortSignal): Promise<string | null> {
  const h = await createBLAKE3();
  h.init();
  for (let at = 0; at < f.size; at += CHUNK) {
    if (signal?.aborted) return null;
    h.update(await f.dir.read(f.name, at, Math.min(CHUNK, f.size - at)));
  }
  return h.digest();
}

async function regroup(
  files: DupeFile[],
  keyOf: (f: DupeFile) => Promise<string | null>,
  width: number,
  signal?: AbortSignal,
) {
  const keys = new Map<DupeFile, string>();
  await pool(
    files,
    width,
    async (f) => {
      try {
        const k = await keyOf(f);
        if (k) keys.set(f, k);
      } catch {
        /* unreadable (permissions, in use): can't be verified, so not reported */
      }
    },
    signal,
  );
  const out = new Map<string, DupeFile[]>();
  for (const [f, k] of keys) {
    const arr = out.get(`${f.size}:${k}`) ?? [];
    arr.push(f);
    out.set(`${f.size}:${k}`, arr);
  }
  return [...out.values()].filter((g) => g.length > 1);
}

export async function findDuplicates(all: DupeFile[], o: DupeOptions): Promise<DupeGroup[]> {
  const cand = candidateFiles(all, o);
  const bySize = new Map<number, DupeFile[]>();
  for (const f of cand) bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]);
  const sameSize = [...bySize.values()].filter((g) => g.length > 1);
  o.onProgress?.(
    `${sameSize.reduce((s, g) => s + g.length, 0)} files share a size with another file`,
  );

  let groups: DupeFile[][] = sameSize;
  const partial: DupeFile[][] = [];
  for (const g of groups) partial.push(...(await regroup(g, partialHash, o.concurrency, o.signal)));
  groups = partial;
  o.onProgress?.(
    `${groups.reduce((s, g) => s + g.length, 0)} files match on sampled content: hashing fully`,
  );

  const full: DupeFile[][] = [];
  for (const g of groups) {
    if (o.signal?.aborted) break;
    full.push(...(await regroup(g, (f) => fullHash(f, o.signal), o.concurrency, o.signal)));
  }
  return full.map((files) => ({
    size: files[0]!.size,
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
  }));
}

/** Re-hashes a group right before any future action; returns only the files still identical. */
export async function revalidate(group: DupeGroup): Promise<DupeGroup | null> {
  const still = await regroup(group.files, (f) => fullHash(f), 2);
  const best = still.sort((a, b) => b.length - a.length)[0];
  return best ? { size: group.size, files: best } : null;
}

/** Reclaimable bytes if redundant copies were removed: the retained original is never counted. */
export const dupeSavings = (g: DupeGroup) => g.size * (g.files.length - 1);
