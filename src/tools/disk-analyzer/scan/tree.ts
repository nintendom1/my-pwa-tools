import type { FsDir } from '../fs/source';

/** In-memory scan tree. Lives only inside the worker (or the demo run): never sent to the UI. */
export interface TNode {
  name: string;
  dir: boolean;
  /** Files: own logical size. Directories: aggregated size of everything below. */
  size: number;
  /** Directories: number of files below. */
  count: number;
  /** Files: own mtime. Directories: newest mtime below. */
  mtime: number;
  parent: TNode | null;
  children: TNode[];
  depth: number;
  fs?: FsDir;
  /** Link back into an ancestor: listed but not followed. */
  loop?: boolean;
  /** Listing failed (permissions, locked). */
  denied?: boolean;
  /** Size is not exact (loops or unreadable entries below). */
  uncertain?: boolean;
  names?: Set<string>;
  p?: string;
}

export function newNode(name: string, dir: boolean, parent: TNode | null): TNode {
  return {
    name,
    dir,
    size: 0,
    count: 0,
    mtime: 0,
    parent,
    children: [],
    depth: parent ? parent.depth + 1 : 0,
  };
}

export function pathOf(n: TNode): string {
  if (n.p !== undefined) return n.p;
  const p = n.parent ? `${pathOf(n.parent)}/${n.name}` : n.name;
  n.p = p;
  return p;
}

/** Lower-cased names of the direct children (cached). */
export function childNames(n: TNode): Set<string> {
  n.names ??= new Set(n.children.map((c) => c.name.toLowerCase()));
  return n.names;
}

export function child(n: TNode, name: string): TNode | undefined {
  const l = name.toLowerCase();
  return n.children.find((c) => c.name.toLowerCase() === l);
}

/** Visits every node (iterative: deep trees can't overflow the stack). */
export function walk(root: TNode, fn: (n: TNode) => void): void {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop()!;
    fn(n);
    for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]!);
  }
}

/** Bottom-up size, file count, newest mtime and uncertainty for every directory. */
export function aggregate(root: TNode): void {
  const order: TNode[] = [];
  walk(root, (n) => n.dir && order.push(n));
  for (let i = order.length - 1; i >= 0; i--) {
    const d = order[i]!;
    let size = 0;
    let count = 0;
    let mtime = 0;
    let uncertain = d.uncertain || d.denied || false;
    for (const c of d.children) {
      size += c.size;
      count += c.dir ? c.count : 1;
      if (c.mtime > mtime) mtime = c.mtime;
      if (c.uncertain || c.loop) uncertain = true;
    }
    d.size = size;
    d.count = count;
    d.mtime = mtime;
    d.uncertain = uncertain || undefined;
  }
}

export function ancestors(n: TNode): TNode[] {
  const out: TNode[] = [];
  for (let p = n.parent; p; p = p.parent) out.push(p);
  return out;
}

/** Looks a node up by `/`-separated path starting with the root's name. */
export function find(root: TNode, path: string): TNode | undefined {
  const segs = path.split('/');
  if (segs[0] !== root.name) return undefined;
  let cur: TNode | undefined = root;
  for (let i = 1; i < segs.length && cur; i++) cur = child(cur, segs[i]!);
  return cur;
}
