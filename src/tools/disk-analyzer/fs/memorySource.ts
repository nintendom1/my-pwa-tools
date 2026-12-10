// Synthetic in-memory filesystem: used by tests and by the demo dataset. Files have a declared
// size but generate their bytes on demand from a seed, so a "12 GB" file costs nothing and two
// files with the same seed are byte-identical (real duplicates) while others merely share a size.
import type { FsDir, FsEntry } from './source';

export interface FileSpec {
  size: number;
  /** ms since epoch or an ISO date. */
  mtime?: number | string;
  /** Same seed ⇒ identical bytes. Default: derived from the path (unique content). */
  seed?: number;
  head?: Uint8Array | string;
  tail?: Uint8Array;
}

export type Spec = Record<string, number | FileSpec>;

class MemFile {
  constructor(
    readonly size: number,
    readonly mtime: number,
    readonly seed: number,
    readonly head: Uint8Array,
    readonly tail: Uint8Array,
    readonly real?: Blob,
  ) {}

  read(start: number, length: number): Uint8Array {
    const end = Math.min(this.size, start + length);
    const out = new Uint8Array(Math.max(0, end - start));
    for (let i = 0; i < out.length; i++) {
      const at = start + i;
      if (at < this.head.length) out[i] = this.head[at]!;
      else if (at >= this.size - this.tail.length)
        out[i] = this.tail[at - (this.size - this.tail.length)]!;
      else out[i] = byteAt(this.seed, at);
    }
    return out;
  }
}

function byteAt(seed: number, at: number): number {
  let x = (seed ^ Math.imul(at >>> 2, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return (x >>> ((at & 3) * 8)) & 0xff;
}

export class MemDirNode {
  readonly children = new Map<string, MemDirNode | MemFile | MemLink | MemDenied>();
}
export class MemLink {
  constructor(readonly path: string) {}
}
export class MemDenied {}

const enc = new TextEncoder();
const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export class MemDir implements FsDir {
  constructor(
    readonly node: MemDirNode,
    private readonly root: MemDirNode,
    /** Simulates a revoked permission after N entry listings (permission-revocation tests). */
    private readonly budget?: { left: number },
  ) {}

  async *entries(): AsyncIterable<FsEntry> {
    if (this.budget && this.budget.left-- <= 0)
      throw new DOMException('Permission revoked', 'NotAllowedError');
    for (const [name, child] of this.node.children) {
      if (child instanceof MemDenied) continue;
      if (child instanceof MemFile) {
        yield {
          kind: 'file',
          name,
          stat: async () => ({ size: child.size, mtime: child.mtime }),
        };
      } else if (child instanceof MemLink) {
        const target = resolve(this.root, child.path);
        if (target) yield { kind: 'dir', name, dir: new MemDir(target, this.root, this.budget) };
      } else {
        yield { kind: 'dir', name, dir: new MemDir(child, this.root, this.budget) };
      }
    }
    for (const [name, child] of this.node.children) {
      if (child instanceof MemDenied) {
        yield { kind: 'dir', name, dir: new DeniedDir() };
      }
    }
  }

  async read(name: string, start: number, length: number): Promise<Uint8Array> {
    const f = this.node.children.get(name);
    if (!(f instanceof MemFile)) throw new DOMException('Not a file', 'NotFoundError');
    if (f.real) return new Uint8Array(await f.real.slice(start, start + length).arrayBuffer());
    return f.read(start, length);
  }

  async sameAs(other: FsDir): Promise<boolean> {
    return other instanceof MemDir && other.node === this.node;
  }
}

class DeniedDir implements FsDir {
  // eslint-disable-next-line require-yield
  async *entries(): AsyncIterable<FsEntry> {
    throw new DOMException('Access denied', 'NotAllowedError');
  }
  async read(): Promise<Uint8Array> {
    throw new DOMException('Access denied', 'NotAllowedError');
  }
  async sameAs(): Promise<boolean> {
    return false;
  }
}

function resolve(root: MemDirNode, path: string): MemDirNode | null {
  let cur: MemDirNode = root;
  for (const seg of path.split('/').filter(Boolean)) {
    const next = cur.children.get(seg);
    if (!(next instanceof MemDirNode)) return null;
    cur = next;
  }
  return cur;
}

function toMs(m: number | string | undefined, fallback: number): number {
  if (m === undefined) return fallback;
  return typeof m === 'number' ? m : Date.parse(m);
}

export interface BuildOptions {
  /** Default modification time for files that don't give one. */
  mtime?: number;
  /** path → directory it points to (a junction/symlink). */
  links?: Record<string, string>;
  /** Directories that refuse to be listed. */
  denied?: string[];
  /** Revoke permission after this many directory listings. */
  revokeAfter?: number;
}

export function mkdirp(root: MemDirNode, segs: string[]): MemDirNode {
  let cur = root;
  for (const seg of segs) {
    const existing = cur.children.get(seg);
    if (existing instanceof MemDirNode) cur = existing;
    else {
      const made = new MemDirNode();
      cur.children.set(seg, made);
      cur = made;
    }
  }
  return cur;
}

/** Builds a synthetic tree from `{ 'a/b/c.txt': size }`. */
export function memoryDir(spec: Spec, opts: BuildOptions = {}): MemDir {
  const root = new MemDirNode();
  const fallback = opts.mtime ?? Date.now() - 365 * 86_400_000;
  for (const [path, v] of Object.entries(spec)) {
    const segs = path.split('/').filter(Boolean);
    const name = segs.pop();
    if (!name) continue;
    const dir = mkdirp(root, segs);
    const f: FileSpec = typeof v === 'number' ? { size: v } : v;
    const head = typeof f.head === 'string' ? enc.encode(f.head) : (f.head ?? new Uint8Array());
    dir.children.set(
      name,
      new MemFile(
        f.size,
        toMs(f.mtime, fallback),
        f.seed ?? hashStr(path),
        head,
        f.tail ?? new Uint8Array(),
      ),
    );
  }
  for (const [path, target] of Object.entries(opts.links ?? {})) {
    const segs = path.split('/').filter(Boolean);
    const name = segs.pop();
    if (name) mkdirp(root, segs).children.set(name, new MemLink(target));
  }
  for (const path of opts.denied ?? []) {
    const segs = path.split('/').filter(Boolean);
    const name = segs.pop();
    if (name) mkdirp(root, segs).children.set(name, new MemDenied());
  }
  return new MemDir(
    root,
    root,
    opts.revokeAfter === undefined ? undefined : { left: opts.revokeAfter },
  );
}

/** Wraps real `File`s (from <input webkitdirectory>) in the same structure. */
export function fileListDir(files: File[]): MemDir {
  const root = new MemDirNode();
  for (const f of files) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const segs = rel.split('/').filter(Boolean).slice(1); // drop the picked folder's own name
    const name = segs.pop();
    if (!name) continue;
    mkdirp(root, segs).children.set(
      name,
      new MemFile(f.size, f.lastModified, 0, new Uint8Array(), new Uint8Array(), f),
    );
  }
  return new MemDir(root, root);
}
