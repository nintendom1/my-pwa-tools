import { parentPath } from '../format';
import type { Snapshot } from '../types';

/** The lightweight tree the UI explores: folders plus large files, rebuilt from a snapshot. */
export interface LNode {
  path: string;
  name: string;
  size: number;
  count: number;
  mtime: number;
  dir: boolean;
  uncertain?: boolean;
  loop?: boolean;
  parent: LNode | null;
  children: LNode[];
  /** Bytes in files too small to be listed individually (dirs only). */
  other: number;
}

export function buildLight(snap: Snapshot): { root: LNode | null; byPath: Map<string, LNode> } {
  const byPath = new Map<string, LNode>();
  const mk = (p: string, size: number, count: number, mtime: number, dir: boolean): LNode => ({
    path: p,
    name: p.slice(p.lastIndexOf('/') + 1),
    size,
    count,
    mtime,
    dir,
    parent: null,
    children: [],
    other: 0,
  });
  for (const d of snap.dirs) {
    const n = mk(d.p, d.s, d.n, d.m, true);
    if (d.u) n.uncertain = true;
    if (d.l) n.loop = true;
    byPath.set(d.p, n);
  }
  let root: LNode | null = null;
  for (const n of byPath.values()) {
    const par = byPath.get(parentPath(n.path));
    if (par) {
      n.parent = par;
      par.children.push(n);
    } else if (!root || n.path.length < root.path.length) root = n;
  }
  for (const f of snap.files) {
    const par = byPath.get(parentPath(f.p));
    if (!par) continue;
    const n = mk(f.p, f.s, 1, f.m, false);
    n.parent = par;
    par.children.push(n);
    byPath.set(f.p, n);
  }
  for (const n of byPath.values()) {
    if (!n.dir) continue;
    n.children.sort((a, b) => b.size - a.size);
    n.other = Math.max(0, n.size - n.children.reduce((s, c) => s + c.size, 0));
  }
  return { root, byPath };
}
