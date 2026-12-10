// Shared types for the Disk Analyzer. Everything here is plain data (structured-cloneable) so it
// can cross the worker boundary and be stored in IndexedDB.

/** How dangerous it would be to remove something. Independent from confidence. */
export type Risk = 'low' | 'conditional' | 'manual' | 'high' | 'protected';
/** How sure the engine is about what the thing IS. Independent from risk. */
export type Confidence = 'high' | 'medium' | 'low';
export type Recoverability =
  | 'auto'
  | 'rebuildable'
  | 'reinstallable'
  | 'redownloadable'
  | 'effort'
  | 'unknown'
  | 'irreplaceable';
/** The one-word answer shown first: derived from confidence, risk and recoverability. */
export type Verdict = 'safe' | 'probably' | 'call' | 'keep';
export type ReviewStatus = 'selected' | 'ignored' | 'protected' | 'later';

export interface FindingItem {
  path: string;
  size: number;
}

export interface Finding {
  /** `${category}|${path}`: stable across rescans, so decisions and notes survive. */
  key: string;
  /** `ruleId@version` that produced it. */
  ruleId: string;
  category: string;
  path: string;
  name: string;
  kind: 'dir' | 'file' | 'group';
  ecosystem?: string;
  project?: string;
  /** Path of the project root folder, when the finding belongs to a project. */
  projectPath?: string;
  /** Logical size in bytes (never allocated size: browsers can't see that). */
  size: number;
  /** Estimated reclaimable bytes: 0 for protected or derived findings. */
  reclaimable: number;
  confidence: Confidence;
  risk: Risk;
  recoverability: Recoverability;
  verdict: Verdict;
  explanation: string;
  evidence: string[];
  cleanup: string;
  recovery: string;
  /** Newest modification time inside (ms since epoch), 0 if unknown. */
  mtime: number;
  /** Size relationships (links, hard links, placeholders) could not be verified. */
  uncertain?: boolean;
  /** Informational summary (e.g. an inactive project): never counted in totals. */
  derived?: boolean;
  /** Members of a group / duplicate set (capped). */
  items?: FindingItem[];
  itemCount?: number;
  /** Key of the finding that contains this one (so it is not counted twice). */
  nestedIn?: string;
}

export interface DirRec {
  /** Path from the scan root, starting with the root name. */
  p: string;
  /** Aggregated logical size. */
  s: number;
  /** Number of files below. */
  n: number;
  /** Newest modification time below. */
  m: number;
  /** Size is uncertain (links or unreadable entries below). */
  u?: 1;
  /** A link back into an ancestor: not followed. */
  l?: 1;
}
export interface FileRec {
  p: string;
  s: number;
  m: number;
}
export interface ExtStat {
  e: string;
  s: number;
  n: number;
}

export type ScanStatus = 'complete' | 'incomplete' | 'cancelled';

export interface ScanMeta {
  id: number;
  rootName: string;
  source: 'fsa' | 'input' | 'demo' | 'agent';
  startedAt: number;
  finishedAt: number;
  status: ScanStatus;
  /** Plain-language reasons the scan is not complete or not exact. */
  reasons: string[];
  files: number;
  dirs: number;
  /** Total logical bytes scanned. Never drive capacity. */
  bytes: number;
  inaccessible: { path: string; reason: string }[];
  loops: string[];
  demo?: boolean;
}

export interface Snapshot {
  meta: ScanMeta;
  dirs: DirRec[];
  /** Files at or above BIG_FILE plus every file a finding refers to. */
  files: FileRec[];
  exts: ExtStat[];
  findings: Finding[];
}

export interface Progress {
  stage: 'scan' | 'detect' | 'probe' | 'hash' | 'save';
  files: number;
  dirs: number;
  bytes: number;
  current: string;
  /** Free text for the stage, e.g. "Hashing 12 candidates". */
  note?: string;
}

export interface Settings {
  exclusions: string[];
  protectedPaths: string[];
  concurrency: number;
  inactiveDays: 30 | 90 | 180 | 365;
  screenshotDays: number;
  installerDays: number;
  downloadDays: number;
  dupes: {
    enabled: boolean;
    minBytes: number;
    includeExt: string[];
    excludeExt: string[];
    excludeDirs: string[];
    concurrency: number;
  };
  customRules: string;
}

export const DEFAULT_SETTINGS: Settings = {
  exclusions: ['$Recycle.Bin', 'System Volume Information', '.Trash', 'lost+found'],
  protectedPaths: [],
  concurrency: 8,
  inactiveDays: 180,
  screenshotDays: 90,
  installerDays: 60,
  downloadDays: 180,
  dupes: {
    enabled: true,
    minBytes: 1024 * 1024,
    includeExt: [],
    excludeExt: [],
    excludeDirs: [],
    concurrency: 3,
  },
  customRules: '',
};

/** Files at least this big are kept in snapshots (history, largest-files, treemap leaves). */
export const BIG_FILE = 256 * 1024;
