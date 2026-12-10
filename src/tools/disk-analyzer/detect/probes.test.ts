import { describe, expect, it } from 'vitest';
import { DAY } from '../format';
import { memoryDir } from '../fs/memorySource';
import { scanAll } from '../scan/scanner';
import { find } from '../scan/tree';
import { assessProject } from './inactivity';
import {
  lastCommitFromReflog,
  parseModelName,
  parseSafetensorsHeader,
  parseZipTail,
  summarizeSafetensors,
} from './probes';

/** A minimal zip central directory + EOCD (entries declare sizes; no data needed for listing). */
function zipDirectory(entries: { name: string; size: number }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  let cdSize = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const b = new Uint8Array(46 + name.length);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint32(24, e.size, true);
    dv.setUint16(28, name.length, true);
    b.set(name, 46);
    parts.push(b);
    cdSize += b.length;
  }
  const eocd = new Uint8Array(22);
  const dv = new DataView(eocd.buffer);
  dv.setUint32(0, 0x06054b50, true);
  dv.setUint16(10, entries.length, true);
  dv.setUint32(12, cdSize, true);
  dv.setUint32(16, 0, true);
  return Uint8Array.from([...parts.flatMap((p) => [...p]), ...eocd]);
}

describe('content probes', () => {
  it('lists a zip from its central directory', () => {
    const list = parseZipTail(
      zipDirectory([
        { name: 'a/x.txt', size: 10 },
        { name: 'a/', size: 0 },
        { name: 'a/y.bin', size: 90 },
      ]),
    );
    expect(list).toEqual([
      { name: 'a/x.txt', size: 10 },
      { name: 'a/y.bin', size: 90 },
    ]);
    expect(parseZipTail(new Uint8Array(50))).toBeNull();
  });

  it('reads a safetensors header and counts parameters', () => {
    const json = JSON.stringify({
      __metadata__: { format: 'pt' },
      w: { dtype: 'BF16', shape: [4, 8], data_offsets: [0, 64] },
      b: { dtype: 'BF16', shape: [8], data_offsets: [64, 80] },
    });
    expect(summarizeSafetensors(json)).toMatchObject({ tensors: 2, params: 40, dtypes: ['BF16'] });
    const head = new Uint8Array(8);
    new DataView(head.buffer).setUint32(0, json.length, true);
    expect(parseSafetensorsHeader(head)).toEqual({ headerLen: json.length });
    expect(
      parseSafetensorsHeader(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255])),
    ).toBeNull();
  });

  it('derives model family, parameters and quantization from names; quantizations share a family', () => {
    const a = parseModelName('llama-3-8b-Q4_K_M.gguf');
    const b = parseModelName('llama-3-8b-Q8_0.gguf');
    expect(a).toMatchObject({ params: '8B', quant: 'Q4_K_M' });
    expect(b.quant).toBe('Q8_0');
    expect(a.family).toBe(b.family);
  });

  it('reads the last commit time from a reflog', () => {
    const log =
      'a b Dev <d@x> 1700000000 +0000\tcommit: one\nb c Dev <d@x> 1700086400 +0100\tcommit: two\n';
    expect(lastCommitFromReflog(log)).toBe(1700086400 * 1000);
    expect(lastCommitFromReflog('')).toBeNull();
  });
});

describe('inactivity assessment', () => {
  const now = Date.parse('2026-12-09T00:00:00Z');
  const project = async (spec: Parameters<typeof memoryDir>[0]) => {
    const { root } = await scanAll(memoryDir(spec), 'root');
    return find(root, 'root/p')!;
  };

  it('ignores dependency folders and lockfiles when measuring source activity', async () => {
    const p = await project({
      'p/package.json': { size: 10, mtime: now - 400 * DAY },
      'p/src/a.ts': { size: 10, mtime: now - 300 * DAY },
      'p/node_modules/x/i.js': { size: 10, mtime: now - 1 * DAY },
      'p/package-lock.json': { size: 10, mtime: now - 2 * DAY },
    });
    const a = assessProject({ project: p, now, thresholdDays: 180 });
    expect(a.inactiveDays).toBe(300);
    expect(a.known).toBe(true);
  });

  it('treats missing signals as unknown, not as inactivity', async () => {
    const p = await project({ 'p/node_modules/x/i.js': { size: 10, mtime: now - 900 * DAY } });
    const a = assessProject({ project: p, now, thresholdDays: 180 });
    expect(a.known).toBe(false);
    expect(a.inactiveDays).toBeNull();
    expect(a.signals.find((s) => s.name === 'Last git commit')!.at).toBeNull();
  });

  it('uses the most recent signal when source and git disagree', async () => {
    const p = await project({ 'p/a.ts': { size: 1, mtime: now - 60 * DAY } });
    const a = assessProject({ project: p, now, lastCommit: now - 1000 * DAY, thresholdDays: 180 });
    expect(a.inactiveDays).toBe(60);
    expect(a.strongSignals).toBe(2);
  });

  it('adds weak name evidence without deciding on it', async () => {
    const { root } = await scanAll(
      memoryDir({ 'old-site/a.ts': { size: 1, mtime: now - 400 * DAY } }),
      'root',
    );
    const a = assessProject({ project: find(root, 'root/old-site')!, now, thresholdDays: 180 });
    expect(a.weakNames).toEqual(['old-site']);
    expect(a.score).toBeLessThanOrEqual(100);
  });
});
