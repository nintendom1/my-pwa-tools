import { describe, expect, it } from 'vitest';
import { memoryDir } from '../fs/memorySource';
import { Scanner, scanAll } from './scanner';
import { find } from './tree';

describe('scanner', () => {
  it('aggregates sizes, counts and newest mtime bottom-up', async () => {
    const dir = memoryDir({
      'a/x.bin': { size: 100, mtime: 1000 },
      'a/b/y.bin': { size: 50, mtime: 2000 },
      'c.txt': { size: 5, mtime: 9000 },
    });
    const { root } = await scanAll(dir, 'root');
    expect(root.size).toBe(155);
    expect(root.count).toBe(3);
    expect(find(root, 'root/a')!.size).toBe(150);
    expect(root.mtime).toBe(9000);
  });

  it('handles deeply nested directories', async () => {
    const path = Array.from({ length: 40 }, (_, i) => `d${i}`).join('/');
    const { root } = await scanAll(memoryDir({ [`${path}/leaf.bin`]: 7 }), 'root');
    expect(root.size).toBe(7);
  });

  it('counts a junction loop once and reports it', async () => {
    // wt/x/work is a junction back to work (the shape that inflated sizes ~5x on a real disk)
    const dir = memoryDir(
      { 'work/a.bin': 100, 'work/wt/x/readme.md': 1 },
      { links: { 'work/wt/x/work': 'work' } },
    );
    const s = await scanAll(dir, 'root');
    expect(s.root.size).toBe(101);
    expect(s.loops).toEqual(['root/work/wt/x/work']);
    expect(find(s.root, 'root/work')!.uncertain).toBe(true);
  });

  it('records unreadable folders and keeps going', async () => {
    const dir = memoryDir({ 'ok/a.bin': 10, 'locked/b.bin': 99 }, { denied: ['locked/vault'] });
    const s = await scanAll(dir, 'root');
    expect(s.inaccessible.map((i) => i.path)).toEqual(['root/locked/vault']);
    expect(s.root.size).toBe(109);
    expect(find(s.root, 'root/locked')!.uncertain).toBe(true);
  });

  it('survives permission being revoked mid-scan', async () => {
    const spec: Record<string, number> = {};
    for (let i = 0; i < 20; i++) spec[`d${i}/f.bin`] = 10;
    const s = await scanAll(memoryDir(spec, { revokeAfter: 5 }), 'root', { concurrency: 1 });
    expect(s.inaccessible.length).toBeGreaterThan(0);
    expect(s.root.size).toBeLessThan(200);
  });

  it('can be cancelled and then resumed to the same totals', async () => {
    const spec: Record<string, number> = {};
    for (let i = 0; i < 30; i++) spec[`d${i}/sub/f.bin`] = 10;
    const sc = new Scanner(memoryDir(spec), 'root', { exclude: [], concurrency: 2 });
    const stop = new AbortController();
    stop.abort();
    expect(await sc.run(stop.signal)).toBe(false);
    expect(sc.pending).toBeGreaterThan(0);
    expect(await sc.run()).toBe(true);
    expect(sc.root.size).toBe(300);
  });

  it('skips excluded folders and marks totals as approximate', async () => {
    const s = await scanAll(memoryDir({ 'keep/a.bin': 5, '$Recycle.Bin/b.bin': 500 }), 'root', {
      exclude: ['$recycle.bin'],
    });
    expect(s.root.size).toBe(5);
    expect(s.excluded).toEqual(['root/$Recycle.Bin']);
  });
});
