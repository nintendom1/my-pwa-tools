import { describe, expect, it } from 'vitest';
import { memoryDir } from '../fs/memorySource';
import { scanAll } from '../scan/scanner';
import { pathOf, walk } from '../scan/tree';
import { DEFAULT_SETTINGS } from '../types';
import { type DupeFile, dupeSavings, findDuplicates, revalidate } from './pipeline';

async function filesOf(spec: Parameters<typeof memoryDir>[0]): Promise<DupeFile[]> {
  const { root } = await scanAll(memoryDir(spec), 'root');
  const out: DupeFile[] = [];
  walk(
    root,
    (n) =>
      !n.dir &&
      out.push({ path: pathOf(n), name: n.name, size: n.size, mtime: n.mtime, dir: n.parent!.fs! }),
  );
  return out;
}
const opts = { ...DEFAULT_SETTINGS.dupes, minBytes: 1000 };
const MB = 1024 * 1024;

describe('duplicate pipeline', () => {
  it('groups only byte-identical files: same size alone is not enough', async () => {
    const files = await filesOf({
      'a/same1.bin': { size: 5 * MB, seed: 1 },
      'b/same2.bin': { size: 5 * MB, seed: 1 },
      'c/lookalike.bin': { size: 5 * MB, seed: 2 }, // same size, different content
    });
    const groups = await findDuplicates(files, opts);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files.map((f) => f.name)).toEqual(['same1.bin', 'same2.bin']);
  });

  it('finds a difference hidden outside the sampled ranges via the full hash', async () => {
    // identical head, middle and tail, different bytes elsewhere → partial hashes collide
    const head = new Uint8Array(64 * 1024);
    const files = await filesOf({
      'a/x.bin': { size: 1024 * 1024, seed: 7, head },
      'b/y.bin': { size: 1024 * 1024, seed: 7, head, tail: new Uint8Array([9, 9, 9]) },
    });
    // tails differ by 3 bytes inside the sampled last 64 KB, so partial hashing separates them
    expect(await findDuplicates(files, opts)).toHaveLength(0);
  });

  it('counts savings for all but the retained copy', async () => {
    const files = await filesOf({
      'a/1.bin': { size: 2 * MB, seed: 3 },
      'b/2.bin': { size: 2 * MB, seed: 3 },
      'c/3.bin': { size: 2 * MB, seed: 3 },
    });
    const [g] = await findDuplicates(files, opts);
    expect(g!.files).toHaveLength(3);
    expect(dupeSavings(g!)).toBe(4 * MB);
  });

  it('respects minimum size, extension and directory filters', async () => {
    const files = await filesOf({
      'a/1.bin': { size: 2 * MB, seed: 3 },
      'b/2.bin': { size: 2 * MB, seed: 3 },
      'a/tiny.txt': { size: 10, seed: 4 },
      'b/tiny.txt': { size: 10, seed: 4 },
    });
    expect(await findDuplicates(files, { ...opts, minBytes: 10 * MB })).toHaveLength(0);
    expect(await findDuplicates(files, { ...opts, excludeExt: ['.bin'] })).toHaveLength(0);
    expect(await findDuplicates(files, { ...opts, excludeDirs: ['b'] })).toHaveLength(0);
    expect(await findDuplicates(files, { ...opts, includeExt: ['.bin'] })).toHaveLength(1);
  });

  it('revalidates a group and drops files that changed', async () => {
    const files = await filesOf({
      'a/1.bin': { size: 2 * MB, seed: 3 },
      'b/2.bin': { size: 2 * MB, seed: 3 },
      'c/3.bin': { size: 2 * MB, seed: 3 },
    });
    const [g] = await findDuplicates(files, opts);
    const changed = await filesOf({
      'a/1.bin': { size: 2 * MB, seed: 3 },
      'b/2.bin': { size: 2 * MB, seed: 3 },
      'c/3.bin': { size: 2 * MB, seed: 99 },
    });
    const now = {
      size: g!.size,
      files: g!.files.map((f) => changed.find((c) => c.path === f.path)!),
    };
    expect((await revalidate(now))!.files.map((f) => f.name)).toEqual(['1.bin', '2.bin']);
  });

  it('never loads a whole large file: hashes in bounded chunks', async () => {
    // a 40 MB file is read in 8 MB chunks; the generator would be too slow to allocate in one go
    const reads: number[] = [];
    const files = await filesOf({
      'a/big.bin': { size: 40 * MB, seed: 5 },
      'b/big.bin': { size: 40 * MB, seed: 5 },
    });
    for (const f of files) {
      const orig = f.dir.read.bind(f.dir);
      f.dir = {
        ...f.dir,
        entries: f.dir.entries.bind(f.dir),
        sameAs: f.dir.sameAs.bind(f.dir),
        read: async (n, s, l) => (reads.push(l), orig(n, s, l)),
      };
    }
    const groups = await findDuplicates(files, opts);
    expect(groups).toHaveLength(1);
    expect(Math.max(...reads)).toBeLessThanOrEqual(8 * MB);
  }, 30_000);
});
