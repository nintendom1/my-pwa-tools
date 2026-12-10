import { describe, expect, it } from 'vitest';
import { analyze } from '../scan/analyze';
import { memoryDir } from '../fs/memorySource';
import { DEFAULT_SETTINGS, type Snapshot } from '../types';
import { NOW } from '../testing';
import { compareSnapshots } from './history';
import {
  buildPlan,
  buildReport,
  findingsToCsv,
  parseReport,
  planToCsv,
  planToJson,
} from './report';
import { parseHelperReport } from './importAdapter';
import type { ReviewStatus } from '../types';

const snap = async (spec: Parameters<typeof memoryDir>[0], at: number): Promise<Snapshot> =>
  (
    await analyze({
      fs: memoryDir(spec),
      rootName: 'root',
      source: 'demo',
      settings: { ...DEFAULT_SETTINGS, dupes: { ...DEFAULT_SETTINGS.dupes, enabled: false } },
      now: at,
    })
  ).snapshot;

const decisions = (m: Record<string, { status?: ReviewStatus; note?: string }>) => ({
  get: (k: string) => m[k],
});

describe('history comparison', () => {
  it('reports growth, shrinkage, new files and observed (not verified) reduction', async () => {
    const a = await snap(
      { 'proj/a.bin': 5_000_000, 'proj/old/b.bin': 3_000_000, 'logs/x.bin': 1_000_000 },
      NOW - 7 * 86_400_000,
    );
    const b = await snap(
      { 'proj/a.bin': 5_000_000, 'proj/new/c.bin': 2_000_000, 'logs/x.bin': 9_000_000 },
      NOW,
    );
    const c = compareSnapshots(a, b);
    expect(c.growing[0]!.path).toBe('root/logs');
    expect(c.growing[0]!.delta).toBe(8_000_000);
    expect(c.removedFiles.top[0]!.path).toBe('root/proj/old/b.bin');
    expect(c.newFiles.top.map((f) => f.path)).toContain('root/proj/new/c.bin');
    expect(c.bytesDelta).toBe(b.meta.bytes - a.meta.bytes);
    expect(c.observedReduction).toBe(Math.max(0, a.meta.bytes - b.meta.bytes));
  });

  it('lists findings that appeared between scans', async () => {
    const a = await snap({ 'p/package.json': 10 }, NOW - 86_400_000);
    const b = await snap({ 'p/package.json': 10, 'p/node_modules/a.js': 900 }, NOW);
    expect(compareSnapshots(a, b).newFindings.map((f) => f.path)).toEqual(['root/p/node_modules']);
  });
});

describe('reports', () => {
  it('builds a plan only from selected findings and round-trips through JSON', async () => {
    const s = await snap(
      {
        'p/package.json': 10,
        'p/node_modules/a.js': 900,
        'q/package.json': 10,
        'q/node_modules/b.js': 50,
      },
      NOW,
    );
    const nm = s.findings.find((f) => f.path === 'root/p/node_modules')!;
    const plan = buildPlan(
      s,
      decisions({ [nm.key]: { status: 'selected', note: 'ok, "quoted", note' } }),
      NOW,
    );
    expect(plan.items.map((i) => i.path)).toEqual(['root/p/node_modules']);
    expect(plan.estimatedReclaimableBytes).toBe(nm.reclaimable);
    expect(plan.readOnlyNotice).toMatch(/Nothing has been deleted/);
    expect(JSON.parse(planToJson(plan)).items[0].note).toBe('ok, "quoted", note');
    expect(planToCsv(plan).split('\r\n')[1]).toContain('"ok, ""quoted"", note"');
  });

  it('exports and re-imports a full report, rejecting foreign files', async () => {
    const s = await snap({ 'p/package.json': 10, 'p/node_modules/a.js': 900 }, NOW);
    const back = parseReport(JSON.stringify(buildReport(s, [{ key: 'k', status: 'later' }])));
    expect(back.snapshot.findings).toHaveLength(s.findings.length);
    expect(back.decisions[0]!.status).toBe('later');
    expect(() => parseReport('{"schema":"other"}')).toThrow(/Not a Disk Analyzer report/);
    expect(() => parseReport('nope')).toThrow(/not valid JSON/);
    expect(findingsToCsv(s.findings, decisions({})).split('\r\n')[0]).toContain(
      'reclaimable_bytes',
    );
  });

  it('validates a future helper report without trusting it', () => {
    const r = parseHelperReport(
      JSON.stringify({
        schema: 'disk-analyzer-helper/1',
        generatedAt: 'x',
        drives: [
          { letter: 'C', totalBytes: 10, freeBytes: 4 },
          { letter: 'D', totalBytes: -1, freeBytes: 0 },
        ],
      }),
    );
    expect(r.drives).toHaveLength(1);
    expect(() => parseHelperReport('{"schema":"x"}')).toThrow();
  });
});
