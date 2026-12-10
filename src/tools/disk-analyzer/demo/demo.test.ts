import { describe, expect, it } from 'vitest';
import { analyze } from '../scan/analyze';
import { totalsOf } from '../detect/overlap';
import { DEFAULT_SETTINGS } from '../types';
import { buildDemo } from './demoTree';

const run = async () => {
  const d = buildDemo(Date.parse('2026-12-09T12:00:00Z'));
  return (
    await analyze({
      fs: d.fs,
      rootName: d.rootName,
      source: 'demo',
      demo: true,
      now: Date.parse('2026-12-09T12:00:00Z'),
      settings: { ...DEFAULT_SETTINGS, exclusions: [] },
    })
  ).snapshot;
};

describe('demo dataset', () => {
  it('exercises the interesting cases end to end', async () => {
    const s = await run();
    const f = (path: string) => s.findings.find((x) => x.path === `Demo drive/${path}`);
    expect(f('Videos/CacheClip')!.verdict).toBe('safe');
    expect(f('Projects/engine/target')!.verdict).toBe('safe');
    expect(f('Docker/wsl/data/ext4.vhdx')!.verdict).toBe('keep');
    expect(f('Documents/.ssh')!.verdict).toBe('keep');
    expect(f('Models/my-finetune/epoch-9.ckpt')!.verdict).toBe('keep');
    // verified from the archive's own directory vs. a mismatching pair
    expect(f('Downloads/app-1.0-web.zip')!.evidence.join(' ')).toMatch(/Verified/);
    expect(f('Downloads/app-0.9-web.zip')!.evidence.join(' ')).toMatch(/differ/);
    expect(f('Downloads/app-0.9-web.zip')!.verdict).toBe('call');
    // the real duplicate is found, the same-size pair is not
    const dupes = s.findings.filter((x) => x.category === 'duplicates');
    expect(dupes.map((d) => d.name)).toEqual(['2 copies of trip-copy.jpg']);
    // inactive project: informational, with the generated folders listed separately
    const inactive = s.findings.find((x) => x.category === 'inactive-projects')!;
    expect(inactive.path).toBe('Demo drive/Projects/old-site');
    expect(inactive.derived).toBe(true);
    // the junction loop is reported once and sizes are flagged approximate
    expect(s.meta.loops).toHaveLength(1);
    expect(s.dirs.find((d) => d.p === 'Demo drive/Projects/engine')!.u).toBe(1);
    // quantizations are flagged as a possible redundancy, not duplicates
    expect(f('Models/llama-3-8b-Q4_K_M.gguf')!.evidence.join(' ')).toMatch(/Other quantizations/);
    const t = totalsOf(s.findings, s.meta.bytes);
    expect(t.reclaimable).toBeGreaterThan(t.review ? 0 : 1);
    expect(t.safe).toBeGreaterThan(60 * 1024 ** 3);
  });
});
