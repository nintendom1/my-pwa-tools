// IndexedDB persistence (Dexie). Everything stays on this device.
import Dexie, { type Table } from 'dexie';
import {
  DEFAULT_SETTINGS,
  type DirRec,
  type ExtStat,
  type FileRec,
  type Finding,
  type ReviewStatus,
  type ScanMeta,
  type Settings,
  type Snapshot,
} from '../types';

export interface RootRec {
  id?: number;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAt: number;
}
export interface Decision {
  /** Finding key: stable across rescans. */
  key: string;
  status?: ReviewStatus;
  note?: string;
  updatedAt: number;
}

class DiskDB extends Dexie {
  roots!: Table<RootRec, number>;
  scans!: Table<ScanMeta, number>;
  dirs!: Table<DirRec & { scanId: number }, [number, string]>;
  files!: Table<FileRec & { scanId: number }, [number, string]>;
  findings!: Table<Finding & { scanId: number }, [number, string]>;
  exts!: Table<{ scanId: number; list: ExtStat[] }, number>;
  decisions!: Table<Decision, string>;
  prefs!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super('disk-analyzer');
    this.version(1).stores({
      roots: '++id,name',
      scans: '++id,rootName,startedAt',
      dirs: '[scanId+p],scanId',
      files: '[scanId+p],scanId',
      findings: '[scanId+key],scanId',
      exts: 'scanId',
      decisions: 'key',
      prefs: 'key',
    });
  }
}

let db = new DiskDB();
const KEEP_SCANS = 8;
const BATCH = 5000;

export const dbAvailable = () => typeof indexedDB !== 'undefined';

// --- settings ----------------------------------------------------------------------------------

export async function loadSettings(): Promise<Settings> {
  const saved = (await db.prefs.get('settings'))?.value as Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...saved, dupes: { ...DEFAULT_SETTINGS.dupes, ...saved?.dupes } };
}
export const saveSettings = (s: Settings) => db.prefs.put({ key: 'settings', value: s });

export async function getPref<T>(key: string): Promise<T | undefined> {
  return (await db.prefs.get(key))?.value as T | undefined;
}
export const setPref = (key: string, value: unknown) => db.prefs.put({ key, value });

// --- roots (remembered folder handles) ---------------------------------------------------------

export const listRoots = () => db.roots.toArray();
export const addRoot = (name: string, handle: FileSystemDirectoryHandle) =>
  db.roots.add({ name, handle, addedAt: Date.now() });
export const removeRoot = (id: number) => db.roots.delete(id);

// --- scans -------------------------------------------------------------------------------------

export async function saveSnapshot(s: Snapshot): Promise<number> {
  const id = await db.scans.add({ ...s.meta, id: undefined as unknown as number });
  const scanId = id as number;
  for (let i = 0; i < s.dirs.length; i += BATCH)
    await db.dirs.bulkPut(s.dirs.slice(i, i + BATCH).map((d) => ({ ...d, scanId })));
  for (let i = 0; i < s.files.length; i += BATCH)
    await db.files.bulkPut(s.files.slice(i, i + BATCH).map((f) => ({ ...f, scanId })));
  await db.findings.bulkPut(s.findings.map((f) => ({ ...f, scanId })));
  await db.exts.put({ scanId, list: s.exts });
  await db.scans.update(scanId, { id: scanId });
  await prune(s.meta.rootName);
  return scanId;
}

async function prune(rootName: string) {
  const all = await db.scans.where('rootName').equals(rootName).sortBy('startedAt');
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_SCANS))) await deleteScan(old.id);
}

export async function deleteScan(id: number) {
  await Promise.all([
    db.scans.delete(id),
    db.dirs.where('scanId').equals(id).delete(),
    db.files.where('scanId').equals(id).delete(),
    db.findings.where('scanId').equals(id).delete(),
    db.exts.delete(id),
  ]);
}

export const listScans = async () =>
  (await db.scans.toArray()).sort((a, b) => b.startedAt - a.startedAt);

export async function loadSnapshot(id: number): Promise<Snapshot | null> {
  const meta = await db.scans.get(id);
  if (!meta) return null;
  const strip = <T extends { scanId: number }>(r: T): Omit<T, 'scanId'> => {
    const { scanId: _s, ...rest } = r;
    void _s;
    return rest;
  };
  const [dirs, files, findings, exts] = await Promise.all([
    db.dirs.where('scanId').equals(id).toArray(),
    db.files.where('scanId').equals(id).toArray(),
    db.findings.where('scanId').equals(id).toArray(),
    db.exts.get(id),
  ]);
  return {
    meta,
    dirs: dirs.map((d) => strip(d) as DirRec),
    files: files.map((f) => strip(f) as FileRec),
    findings: findings.map((f) => strip(f) as Finding),
    exts: exts?.list ?? [],
  };
}

// --- review decisions (survive rescans) --------------------------------------------------------

export const loadDecisions = () => db.decisions.toArray();
export const putDecision = (d: Decision) =>
  d.status || d.note ? db.decisions.put(d) : db.decisions.delete(d.key);
export const putDecisions = (ds: Decision[]) => db.decisions.bulkPut(ds);

// --- erase everything --------------------------------------------------------------------------

export async function eraseAll(): Promise<void> {
  db.close();
  await Dexie.delete('disk-analyzer');
  db = new DiskDB();
  await db.open();
}
