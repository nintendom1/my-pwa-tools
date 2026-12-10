import type { FsDir } from '../fs/source';
import { aggregate, ancestors, newNode, pathOf, type TNode } from './tree';

export interface ScanOptions {
  /** Folder names (any depth) or `/`-paths to skip. */
  exclude: string[];
  /** Directories listed at once. */
  concurrency: number;
  maxDepth?: number;
  onProgress?: (p: { files: number; dirs: number; bytes: number; current: string }) => void;
}

export interface ScanState {
  root: TNode;
  inaccessible: { path: string; reason: string }[];
  loops: string[];
  excluded: string[];
  complete: boolean;
}

const STAT_BATCH = 24;

/**
 * Walks a directory tree with bounded concurrency. Resumable: when aborted, unfinished
 * directories stay in the queue and `run()` continues from there. Never reads file contents.
 */
export class Scanner {
  readonly root: TNode;
  readonly inaccessible: { path: string; reason: string }[] = [];
  readonly loops: string[] = [];
  readonly excluded: string[] = [];
  private queue: TNode[] = [];
  private files = 0;
  private dirs = 0;
  private bytes = 0;
  private lastEmit = 0;
  private readonly excludeNames: Set<string>;
  private readonly excludePaths: string[];

  constructor(
    rootFs: FsDir,
    rootName: string,
    private readonly opts: ScanOptions,
  ) {
    this.root = newNode(rootName, true, null);
    this.root.fs = rootFs;
    this.queue.push(this.root);
    const ex = opts.exclude.map((e) => e.trim().toLowerCase()).filter(Boolean);
    this.excludeNames = new Set(ex.filter((e) => !e.includes('/')));
    this.excludePaths = ex.filter((e) => e.includes('/'));
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Runs until the queue is empty or the signal aborts. Returns true when fully traversed. */
  async run(signal?: AbortSignal): Promise<boolean> {
    const width = Math.max(1, this.opts.concurrency);
    while (this.queue.length && !signal?.aborted) {
      const batch = this.queue.splice(-width);
      await Promise.all(batch.map((n) => this.scanDir(n, signal)));
    }
    aggregate(this.root);
    return this.queue.length === 0;
  }

  state(): ScanState {
    return {
      root: this.root,
      inaccessible: this.inaccessible,
      loops: this.loops,
      excluded: this.excluded,
      complete: this.queue.length === 0,
    };
  }

  private isExcluded(name: string, path: string): boolean {
    const l = name.toLowerCase();
    if (this.excludeNames.has(l)) return true;
    const pl = path.toLowerCase();
    return this.excludePaths.some((x) => pl === x || pl.startsWith(`${x}/`));
  }

  private emit(current: string, force = false) {
    const now = Date.now();
    if (!force && now - this.lastEmit < 120) return;
    this.lastEmit = now;
    this.opts.onProgress?.({ files: this.files, dirs: this.dirs, bytes: this.bytes, current });
  }

  private async scanDir(node: TNode, signal?: AbortSignal): Promise<void> {
    const fs = node.fs!;
    const path = pathOf(node);
    const children: TNode[] = [];
    const pendingFiles: { n: TNode; stat: () => Promise<{ size: number; mtime: number }> }[] = [];
    const subdirs: TNode[] = [];
    const anc = ancestors(node);
    try {
      for await (const e of fs.entries()) {
        if (signal?.aborted) {
          this.queue.push(node); // unfinished: redo on resume
          return;
        }
        if (e.kind === 'file') {
          const n = newNode(e.name, false, node);
          children.push(n);
          pendingFiles.push({ n, stat: e.stat });
          continue;
        }
        const n = newNode(e.name, true, node);
        if (this.isExcluded(e.name, `${path}/${e.name}`)) {
          n.denied = false;
          this.excluded.push(`${path}/${e.name}`);
          n.uncertain = true; // known to be missing from totals
          children.push(n);
          continue;
        }
        if (n.depth > (this.opts.maxDepth ?? 64)) {
          this.inaccessible.push({ path: `${path}/${e.name}`, reason: 'nested too deeply' });
          n.denied = true;
          children.push(n);
          continue;
        }
        // Loop guard: a link back to an ancestor. Only directories whose name repeats an
        // ancestor's name are compared (isSameEntry is an IPC round trip per call).
        const l = e.name.toLowerCase();
        const same = anc.concat(node).filter((a) => a.name.toLowerCase() === l);
        let loop = false;
        for (const a of same) {
          if (a.fs && (await e.dir.sameAs(a.fs))) {
            loop = true;
            break;
          }
        }
        if (loop) {
          n.loop = true;
          this.loops.push(`${path}/${e.name}`);
          children.push(n);
          continue;
        }
        n.fs = e.dir;
        children.push(n);
        subdirs.push(n);
      }
    } catch (err) {
      node.denied = true;
      this.inaccessible.push({ path, reason: (err as Error).name || 'unreadable' });
      node.children = [];
      this.dirs++;
      return;
    }

    for (let i = 0; i < pendingFiles.length; i += STAT_BATCH) {
      if (signal?.aborted) {
        this.queue.push(node);
        return;
      }
      await Promise.all(
        pendingFiles.slice(i, i + STAT_BATCH).map(async ({ n, stat }) => {
          try {
            const s = await stat();
            n.size = s.size;
            n.mtime = s.mtime;
          } catch {
            this.inaccessible.push({ path: `${path}/${n.name}`, reason: 'file unreadable' });
            n.uncertain = true;
          }
        }),
      );
    }
    for (const f of pendingFiles) {
      this.files++;
      this.bytes += f.n.size;
    }
    node.children = children;
    this.dirs++;
    this.queue.push(...subdirs);
    this.emit(path);
  }
}

export async function scanAll(
  rootFs: FsDir,
  rootName: string,
  opts: Partial<ScanOptions> = {},
): Promise<ScanState> {
  const s = new Scanner(rootFs, rootName, { exclude: [], concurrency: 8, ...opts });
  await s.run();
  return s.state();
}
