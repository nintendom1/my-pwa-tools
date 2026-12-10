// Compare two scan snapshots. Everything here is about *logical* size observed by the browser:
// a drop between scans is never claimed to be verified physical disk space reclaimed.
import { parentPath } from '../format';
import type { Finding, Snapshot } from '../types';

export interface DirChange {
  path: string;
  /** Change in this folder's own files, not counting changes inside its sub-folders. */
  delta: number;
  before: number;
  after: number;
}
export interface FileChange {
  path: string;
  size: number;
}

export interface Comparison {
  sameRoot: boolean;
  before: Snapshot['meta'];
  after: Snapshot['meta'];
  /** after − before, in logical bytes scanned. */
  bytesDelta: number;
  /** Observed reduction in scanned logical size (0 if it grew). Not verified disk reclamation. */
  observedReduction: number;
  growing: DirChange[];
  shrinking: DirChange[];
  newFiles: { count: number; bytes: number; top: FileChange[] };
  removedFiles: { count: number; bytes: number; top: FileChange[] };
  newFindings: Finding[];
  resolvedFindings: Finding[];
  /** Files below the tracked size threshold are not listed individually. */
  note: string;
}

const TOP = 15;

export function compareSnapshots(a: Snapshot, b: Snapshot): Comparison {
  const sizeA = new Map(a.dirs.map((d) => [d.p, d.s]));
  const sizeB = new Map(b.dirs.map((d) => [d.p, d.s]));
  const paths = new Set([...sizeA.keys(), ...sizeB.keys()]);
  const delta = new Map<string, number>();
  for (const p of paths) delta.set(p, (sizeB.get(p) ?? 0) - (sizeA.get(p) ?? 0));
  // Residual change of a folder = its total change minus the change explained by its sub-folders.
  const childSum = new Map<string, number>();
  for (const p of paths) {
    const par = parentPath(p);
    if (par && paths.has(par)) childSum.set(par, (childSum.get(par) ?? 0) + (delta.get(p) ?? 0));
  }
  const changes: DirChange[] = [];
  for (const p of paths) {
    const own = (delta.get(p) ?? 0) - (childSum.get(p) ?? 0);
    if (own !== 0)
      changes.push({ path: p, delta: own, before: sizeA.get(p) ?? 0, after: sizeB.get(p) ?? 0 });
  }
  const growing = changes
    .filter((c) => c.delta > 0)
    .sort((x, y) => y.delta - x.delta)
    .slice(0, TOP);
  const shrinking = changes
    .filter((c) => c.delta < 0)
    .sort((x, y) => x.delta - y.delta)
    .slice(0, TOP);

  const fa = new Map(a.files.map((f) => [f.p, f.s]));
  const fb = new Map(b.files.map((f) => [f.p, f.s]));
  const added: FileChange[] = [];
  const removed: FileChange[] = [];
  for (const [p, s] of fb) if (!fa.has(p)) added.push({ path: p, size: s });
  for (const [p, s] of fa) if (!fb.has(p)) removed.push({ path: p, size: s });
  const sum = (l: FileChange[]) => l.reduce((t, f) => t + f.size, 0);
  const top = (l: FileChange[]) => [...l].sort((x, y) => y.size - x.size).slice(0, TOP);

  const keysA = new Set(a.findings.map((f) => f.key));
  const keysB = new Set(b.findings.map((f) => f.key));
  const real = (f: Finding) => !f.derived && f.verdict !== 'keep';
  const bytesDelta = b.meta.bytes - a.meta.bytes;
  return {
    sameRoot: a.meta.rootName === b.meta.rootName,
    before: a.meta,
    after: b.meta,
    bytesDelta,
    observedReduction: Math.max(0, -bytesDelta),
    growing,
    shrinking,
    newFiles: { count: added.length, bytes: sum(added), top: top(added) },
    removedFiles: { count: removed.length, bytes: sum(removed), top: top(removed) },
    newFindings: b.findings
      .filter((f) => real(f) && !keysA.has(f.key))
      .sort((x, y) => y.reclaimable - x.reclaimable)
      .slice(0, TOP),
    resolvedFindings: a.findings
      .filter((f) => real(f) && !keysB.has(f.key))
      .sort((x, y) => y.reclaimable - x.reclaimable)
      .slice(0, TOP),
    note: 'File lists include files of 256 KB or more; folder totals include everything.',
  };
}
