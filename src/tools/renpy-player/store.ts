// Game storage: OPFS (renpy-player/<id>/) with an IndexedDB (idb-keyval) fallback. The record is
// written last, so a payload without a record is an orphan from an interrupted import and is
// removed on start. Ids are content hashes of game.zip.
import { del, get, getMany, keys, set, update } from 'idb-keyval';
import type { GameRecord } from './types';

export const OPFS_DIR = 'renpy-player';
const REC = 'renpy-player/game/';
const BLOB = 'renpy-player/blob/';

export class StoreError extends Error {
  constructor(
    readonly code: 'storage-full' | 'removed' | 'unknown',
    message: string,
  ) {
    super(message);
  }
}

/** Save databases are raw IndexedDB databases named per game (docs/renpy-spike.md, section 3). */
export const saveDbName = (id: string): string => `renpy-player-game-${id}:/home/web_user/.renpy`;

const opfsOk = (): boolean =>
  typeof navigator !== 'undefined' &&
  !!navigator.storage?.getDirectory &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createWritable' in FileSystemFileHandle.prototype;

async function root(create: boolean): Promise<FileSystemDirectoryHandle> {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(OPFS_DIR, { create });
}

const isQuota = (e: unknown): boolean =>
  e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);

/**
 * Content id: SHA-256 of the whole archive up to 128 MiB (read once, in memory), above that of the
 * first and last MiB plus the size ("sampled"). Hex, first 32 chars.
 */
export async function hashBlob(blob: Blob): Promise<string> {
  const MiB = 1024 ** 2;
  const part =
    blob.size <= 128 * MiB
      ? blob
      : new Blob([
          blob.slice(0, MiB),
          blob.slice(blob.size - MiB),
          new TextEncoder().encode(`size:${blob.size}`),
        ]);
  const digest = await crypto.subtle.digest('SHA-256', await part.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/** Throws storage-full when the browser says there is clearly not enough room. */
export async function checkSpace(bytes: number): Promise<void> {
  try {
    const e = await navigator.storage.estimate();
    if (e.quota !== undefined && e.usage !== undefined && e.quota - e.usage < bytes * 1.1 + 5e6)
      throw new StoreError('storage-full', 'Not enough free storage on this device.');
  } catch (e) {
    if (e instanceof StoreError) throw e;
  }
}

export interface Payload {
  /** game.zip first, then remote files in the order of `record.remoteFiles`. */
  game: Blob;
  remote: Blob[];
}

export const listGames = async (): Promise<GameRecord[]> => {
  const recKeys = (await keys()).filter((k) => typeof k === 'string' && k.startsWith(REC));
  const records = await getMany<GameRecord>(recKeys);
  return records.filter((r): r is GameRecord => !!r).sort((a, b) => b.importedAt - a.importedAt);
};

export const getGame = (id: string): Promise<GameRecord | undefined> => get<GameRecord>(REC + id);

/** Merges `patch` into the stored record; no-op when the game is gone. */
export async function updateGame(
  id: string,
  patch: Partial<Omit<GameRecord, 'id'>>,
): Promise<GameRecord | undefined> {
  let next: GameRecord | undefined;
  // One transaction: nothing can slip in between the read and the write, and a removed game is
  // never brought back as a record without files.
  await update<GameRecord | undefined>(REC + id, (rec) => (next = rec && { ...rec, ...patch }));
  return next;
}

// Covers sit beside the payload: OPFS renpy-player/<id>/cover, IDB renpy-player/blob/<id>/cover.
// Both live under the payload's own folder and key prefix, so removeFiles, removePayload and
// cleanOrphans remove them with it, and a cover without a record is an orphan like any payload.
const coverKey = (id: string) => `${BLOB}${id}/cover`;

export async function saveCover(id: string, blob: Blob): Promise<void> {
  if (opfsOk()) {
    try {
      const dir = await (await root(false)).getDirectoryHandle(id);
      await writeOpfsFile(dir, 'cover', blob);
      await del(coverKey(id));
      return;
    } catch {
      /* no OPFS folder for this game: use IndexedDB */
    }
  }
  await putBlob(coverKey(id), blob);
}

export async function loadCover(id: string): Promise<Blob | undefined> {
  if (opfsOk()) {
    try {
      const dir = await (await root(false)).getDirectoryHandle(id);
      return await (await dir.getFileHandle('cover')).getFile();
    } catch {
      /* not in OPFS */
    }
  }
  return getBlob(coverKey(id));
}

export async function removeCover(id: string): Promise<void> {
  if (opfsOk()) {
    try {
      await (await (await root(false)).getDirectoryHandle(id)).removeEntry('cover');
    } catch {
      /* none */
    }
  }
  await del(coverKey(id));
}

async function writeOpfsFile(dir: FileSystemDirectoryHandle, name: string, data: Blob) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await w.write(data);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => undefined);
    throw e;
  }
}

async function writeOpfs(record: GameRecord, payload: Payload): Promise<void> {
  const dir = await (await root(true)).getDirectoryHandle(record.id, { create: true });
  await writeOpfsFile(dir, 'game.zip', payload.game);
  for (let i = 0; i < payload.remote.length; i++)
    await writeOpfsFile(dir, `r${i}`, payload.remote[i]!);
}

/** Some engines cannot store a Blob in IndexedDB (WebKit builds); an ArrayBuffer always works. */
async function putBlob(key: string, blob: Blob): Promise<void> {
  try {
    await set(key, blob);
  } catch (e) {
    if (isQuota(e)) throw e;
    await set(key, await blob.arrayBuffer());
  }
}

async function getBlob(key: string): Promise<Blob | undefined> {
  const v = await get<Blob | ArrayBuffer>(key);
  return v instanceof ArrayBuffer ? new Blob([v]) : v;
}

async function writeIdb(record: GameRecord, payload: Payload): Promise<void> {
  await putBlob(`${BLOB}${record.id}/game`, payload.game);
  for (let i = 0; i < payload.remote.length; i++)
    await putBlob(`${BLOB}${record.id}/r${i}`, payload.remote[i]!);
}

/** Writes the payload, then the record. Cleans up after any failure. */
export async function saveGame(record: GameRecord, payload: Payload): Promise<void> {
  try {
    let done = false;
    if (opfsOk()) {
      try {
        await writeOpfs(record, payload);
        done = true;
      } catch (e) {
        if (isQuota(e)) throw e;
        // Some browsers expose OPFS writes but fail them (WebKit): fall back to IndexedDB.
        await removePayload(record.id);
      }
    }
    if (!done) await writeIdb(record, payload);
    await set(REC + record.id, record);
  } catch (e) {
    await removePayload(record.id);
    if (isQuota(e)) throw new StoreError('storage-full', 'Not enough free storage on this device.');
    throw e;
  }
}

/** The stored files; throws StoreError('removed') when the browser dropped them. */
export async function loadPayload(record: GameRecord): Promise<Payload> {
  try {
    if (opfsOk()) {
      const dir = await (await root(false)).getDirectoryHandle(record.id);
      const game = await (await dir.getFileHandle('game.zip')).getFile();
      const remote: Blob[] = [];
      for (let i = 0; i < record.remoteFiles.length; i++)
        remote.push(await (await dir.getFileHandle(`r${i}`)).getFile());
      return { game, remote };
    }
  } catch {
    /* not in OPFS: try IndexedDB */
  }
  const game = await getBlob(`${BLOB}${record.id}/game`);
  if (!game) throw new StoreError('removed', 'The browser removed this game. Import it again.');
  const remote: Blob[] = [];
  for (let i = 0; i < record.remoteFiles.length; i++) {
    const b = await getBlob(`${BLOB}${record.id}/r${i}`);
    if (!b) throw new StoreError('removed', 'The browser removed this game. Import it again.');
    remote.push(b);
  }
  return { game, remote };
}

async function removePayload(id: string): Promise<void> {
  try {
    await (await root(false)).removeEntry(id, { recursive: true });
  } catch {
    /* not there */
  }
  for (const k of await keys().catch(() => [])) {
    if (typeof k === 'string' && k.startsWith(`${BLOB}${id}/`)) await del(k).catch(() => undefined);
  }
}

const isNotFound = (e: unknown): boolean => e instanceof DOMException && e.name === 'NotFoundError';

/** True when the OPFS folder for `id` does not exist (any other error counts as "still there"). */
async function opfsGone(id: string): Promise<boolean> {
  try {
    await (await root(false)).getDirectoryHandle(id);
    return false;
  } catch (e) {
    return isNotFound(e);
  }
}

/** False where OPFS exists but cannot be opened at all (private browsing, some WebKit builds). */
async function opfsUsable(): Promise<boolean> {
  if (!opfsOk()) return false;
  try {
    await navigator.storage.getDirectory();
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes the stored files and confirms they are gone; only a missing entry is ignored. Where OPFS
 * cannot be opened nothing was ever written there (imports fell back to IndexedDB), so it is skipped.
 */
async function removeFiles(id: string): Promise<boolean> {
  try {
    if (await opfsUsable()) {
      try {
        await (await root(false)).removeEntry(id, { recursive: true });
      } catch (e) {
        if (!isNotFound(e)) return false;
      }
      if (!(await opfsGone(id))) return false;
    }
    const prefix = `${BLOB}${id}/`;
    for (const k of await keys()) if (typeof k === 'string' && k.startsWith(prefix)) await del(k);
    return !(await keys()).some((k) => typeof k === 'string' && k.startsWith(prefix));
  } catch {
    return false;
  }
}

/** True once the save database is deleted; false when blocked by another tab or on error. */
export async function deleteSaveDatabase(id: string): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return true;
  return new Promise<boolean>((resolve) => {
    const req = indexedDB.deleteDatabase(saveDbName(id));
    req.onsuccess = () => resolve(true);
    req.onerror = req.onblocked = () => resolve(false);
  });
}

/** What a removal really did: `saves` is null when saves were not requested. */
export interface RemoveResult {
  files: boolean;
  saves: boolean | null;
}

/**
 * Optionally deletes the game's saves, then removes the stored files, and drops the list record
 * last, only when both worked (otherwise the entry stays so it can be retried).
 */
export async function deleteGame(id: string, opts: { saves: boolean }): Promise<RemoveResult> {
  // Saves first: if they cannot be deleted (another tab has the game open) nothing else is
  // touched, so the entry stays and the owner can simply try again.
  const saves = opts.saves ? await deleteSaveDatabase(id) : null;
  if (saves === false) return { files: false, saves };
  const files = await removeFiles(id);
  if (!files) return { files, saves };
  await del(REC + id);
  return { files, saves };
}

/** Status line for a finished removal. */
export function removeSummary(name: string, r: RemoveResult): { ok: boolean; text: string } {
  const retry = 'Close other tabs using this app and try again.';
  if (r.saves === false)
    return {
      ok: false,
      text: `Nothing was removed: the saves of "${name}" could not be deleted. ${retry}`,
    };
  if (!r.files)
    return {
      ok: false,
      text: `"${name}" could not be removed, so it was kept.${r.saves ? ' Its saves were deleted.' : ''} ${retry}`,
    };
  return { ok: true, text: r.saves ? `Removed ${name} and its saves.` : `Removed ${name}.` };
}

/** Removes payloads that never got a record (interrupted imports). */
export async function cleanOrphans(): Promise<void> {
  const known = new Set((await listGames()).map((g) => g.id));
  try {
    const dir = await root(false);
    const names: string[] = [];
    for await (const [name] of dir as unknown as AsyncIterable<[string, unknown]>) names.push(name);
    for (const n of names) if (!known.has(n)) await dir.removeEntry(n, { recursive: true });
  } catch {
    /* no directory yet */
  }
  const ids = new Set<string>();
  for (const k of await keys()) {
    if (typeof k === 'string' && k.startsWith(BLOB))
      ids.add(k.slice(BLOB.length).split('/')[0] ?? '');
  }
  for (const id of ids) if (!known.has(id)) await removePayload(id);
}
