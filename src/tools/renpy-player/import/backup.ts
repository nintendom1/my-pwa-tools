// Pure save-backup format: a store-only zip with backup.json (manifest), saves.json (index with
// mode and timestamp per entry) and the files under saves/. No personal data is written.
import { isSafePath, readEntryBlob, readZipEntries, ZipError, type ZipLimits } from './zip';
import { writeZip, type ZipFile } from './zipWrite';

export const BACKUP_FORMAT = 1;

export interface SaveEntry {
  /** Absolute path inside the game's save filesystem, e.g. /home/web_user/.renpy/<game>/persistent. */
  path: string;
  mode: number;
  /** Modification time, ms since epoch. */
  timestamp: number;
  /** Absent for directories. */
  contents?: Uint8Array;
}

export interface BackupManifest {
  format: number;
  gameId: string;
  title: string;
  engineVersion: string;
  /** ISO time. */
  exportedAt: string;
}

export interface BackupError {
  code: 'not-a-backup' | 'unsafe-path' | 'wrong-format' | 'too-large';
  message: string;
}

export const BACKUP_LIMITS: ZipLimits = {
  maxEntries: 20_000,
  maxTotalBytes: 512 * 1024 ** 2,
  maxRatio: 1000,
  maxCentralDirBytes: 8 * 1024 ** 2,
};

const MANIFEST = 'backup.json';
const INDEX = 'saves.json';
const PREFIX = 'saves/';

const isDir = (e: SaveEntry) => e.contents === undefined;

export function buildBackup(manifest: BackupManifest, entries: SaveEntry[]): Blob {
  const enc = new TextEncoder();
  const index = entries.map((e) => ({
    path: e.path,
    mode: e.mode,
    timestamp: e.timestamp,
    dir: isDir(e),
  }));
  const files: ZipFile[] = [
    { name: MANIFEST, data: enc.encode(JSON.stringify(manifest)) },
    { name: INDEX, data: enc.encode(JSON.stringify(index)) },
  ];
  for (const e of entries)
    files.push(
      isDir(e)
        ? { name: `${PREFIX}${e.path.slice(1)}/` }
        : { name: `${PREFIX}${e.path.slice(1)}`, data: e.contents },
    );
  return writeZip(files);
}

const str = (v: unknown) => typeof v === 'string';

export async function readBackup(
  blob: Blob,
): Promise<{ manifest: BackupManifest; entries: SaveEntry[] } | BackupError> {
  try {
    const zip = await readZipEntries(blob, BACKUP_LIMITS);
    const byName = new Map(zip.map((z) => [z.name, z]));
    const mEntry = byName.get(MANIFEST);
    const iEntry = byName.get(INDEX);
    if (!mEntry || !iEntry) return { code: 'not-a-backup', message: 'This is not a saves backup.' };
    let m: Partial<BackupManifest>;
    let idx: unknown;
    try {
      m = JSON.parse(await (await readEntryBlob(blob, mEntry)).text()) as Partial<BackupManifest>;
      idx = JSON.parse(await (await readEntryBlob(blob, iEntry)).text());
    } catch (e) {
      if (e instanceof ZipError) throw e;
      return { code: 'not-a-backup', message: 'This is not a saves backup.' };
    }
    if (
      !m ||
      m.format !== BACKUP_FORMAT ||
      !str(m.gameId) ||
      !str(m.title) ||
      !str(m.engineVersion) ||
      !str(m.exportedAt) ||
      !Array.isArray(idx)
    )
      return { code: 'wrong-format', message: 'This backup was made by a different version.' };
    const entries: SaveEntry[] = [];
    for (const raw of idx as Record<string, unknown>[]) {
      const path = raw?.path;
      if (
        typeof path !== 'string' ||
        !path.startsWith('/') ||
        !isSafePath(path.slice(1)) ||
        path.endsWith('/') ||
        typeof raw.mode !== 'number' ||
        typeof raw.timestamp !== 'number'
      )
        return { code: 'unsafe-path', message: 'The backup contains an unsafe or invalid path.' };
      const base = { path, mode: raw.mode, timestamp: raw.timestamp };
      if (raw.dir === true) {
        entries.push(base);
        continue;
      }
      const z = byName.get(PREFIX + path.slice(1));
      if (!z || z.isDirectory)
        return { code: 'not-a-backup', message: 'The backup is missing a file.' };
      entries.push({
        ...base,
        contents: new Uint8Array(await (await readEntryBlob(blob, z)).arrayBuffer()),
      });
    }
    return { manifest: m as BackupManifest, entries };
  } catch (e) {
    if (e instanceof ZipError) {
      if (e.code === 'unsafe-path') return { code: 'unsafe-path', message: e.message };
      if (e.code === 'too-large-expansion' || e.code === 'too-many-entries')
        return { code: 'too-large', message: 'The backup is too large to restore.' };
    }
    return { code: 'not-a-backup', message: 'This is not a saves backup.' };
  }
}

/** File name for a backup download: the title with anything unsafe removed. */
export function backupFileName(title: string): string {
  const base =
    title
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .slice(0, 60)
      .trim() || 'game';
  return `${base} saves.zip`;
}
