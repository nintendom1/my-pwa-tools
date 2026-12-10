// The scanner's read-only filesystem interface, backed by Node. Links and junctions are never
// followed, so a scan can't wander outside the folder it was given.
import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { FsDir, FsEntry } from '../src/tools/disk-analyzer/fs/source';

export class NodeDir implements FsDir {
  constructor(readonly path: string) {}

  async *entries(): AsyncIterable<FsEntry> {
    for (const e of await readdir(this.path, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      const full = join(this.path, e.name);
      if (e.isDirectory()) yield { kind: 'dir', name: e.name, dir: new NodeDir(full) };
      else if (e.isFile())
        yield {
          kind: 'file',
          name: e.name,
          stat: async () => {
            const s = await stat(full);
            return { size: s.size, mtime: Math.round(s.mtimeMs) };
          },
        };
    }
  }

  async read(name: string, start: number, length: number): Promise<Uint8Array> {
    const file = await open(join(this.path, name), 'r');
    try {
      const buf = new Uint8Array(length);
      const { bytesRead } = await file.read(buf, 0, length, start);
      return buf.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }

  sameAs(other: FsDir): Promise<boolean> {
    return Promise.resolve(other instanceof NodeDir && other.path === this.path);
  }
}
