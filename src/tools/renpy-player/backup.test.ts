import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, buildBackup, readBackup, type SaveEntry } from './import/backup';
import { readEntryText, readZipEntries } from './import/zip';
import { crc32, writeZip } from './import/zipWrite';

const R = '/home/web_user/.renpy';
const manifest = {
  format: BACKUP_FORMAT,
  gameId: 'abc',
  title: 'Game',
  engineVersion: '8.6.2',
  exportedAt: '2026-01-01T00:00:00.000Z',
};
const entries: SaveEntry[] = [
  { path: `${R}/g`, mode: 0o40777, timestamp: 1700000000123 },
  {
    path: `${R}/g/1-1.save`,
    mode: 0o100644,
    timestamp: 1700000000456,
    contents: Uint8Array.from([1, 2, 3, 255]),
  },
  { path: `${R}/g/empty`, mode: 0o100644, timestamp: 5, contents: new Uint8Array(0) },
];

describe('zip writer', () => {
  it('has the standard CRC-32 and reads back through readZipEntries', async () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const blob = writeZip([
      { name: 'a/' },
      { name: 'a/é.txt', data: new TextEncoder().encode('héllo') },
    ]);
    const list = await readZipEntries(blob);
    expect(list.map((e) => [e.name, e.isDirectory])).toEqual([
      ['a/', true],
      ['a/é.txt', false],
    ]);
    expect(await readEntryText(blob, list[1]!)).toBe('héllo');
  });
});

describe('backup', () => {
  it('round-trips entries with mode, timestamp and bytes', async () => {
    const r = await readBackup(buildBackup(manifest, entries));
    expect('code' in r).toBe(false);
    if ('code' in r) return;
    expect(r.manifest).toEqual(manifest);
    expect(r.entries).toEqual(entries);
  });

  it('refuses a missing or wrong manifest, traversal paths and oversize', async () => {
    const enc = new TextEncoder();
    const j = (v: unknown) => enc.encode(JSON.stringify(v));
    const idx = (path: string) => j([{ path, mode: 1, timestamp: 1, dir: true }]);
    expect(await readBackup(writeZip([{ name: 'saves.json', data: j([]) }]))).toMatchObject({
      code: 'not-a-backup',
    });
    expect(await readBackup(new Blob(['not a zip at all, really not']))).toMatchObject({
      code: 'not-a-backup',
    });
    const bad = writeZip([
      { name: 'backup.json', data: j({ ...manifest, format: 99 }) },
      { name: 'saves.json', data: j([]) },
    ]);
    expect(await readBackup(bad)).toMatchObject({ code: 'wrong-format' });
    for (const p of [`${R}/../x`, 'relative', `${R}//x`]) {
      const z = writeZip([
        { name: 'backup.json', data: j(manifest) },
        { name: 'saves.json', data: idx(p) },
      ]);
      expect(await readBackup(z)).toMatchObject({ code: 'unsafe-path' });
    }
    const zipSlip = writeZip([
      { name: 'backup.json', data: j(manifest) },
      { name: 'saves.json', data: j([]) },
      { name: '../evil', data: j(1) },
    ]);
    expect(await readBackup(zipSlip)).toMatchObject({ code: 'unsafe-path' });
    // CRC and size are not verified by the reader, but a lying size is: truncate the blob.
    const ok = buildBackup(manifest, entries);
    expect(await readBackup(ok.slice(0, ok.size - 40))).toMatchObject({ code: 'not-a-backup' });
  });
});
