import { describe, expect, it } from 'vitest';
import { analyzeSpec, byPath, inCategory, NOW } from '../testing';
import { DAY } from '../format';

const OLD = NOW - 400 * DAY;

describe('detection rules', () => {
  it('does not trust a folder name without a manifest (false-positive prevention)', async () => {
    const { findings } = await analyzeSpec({
      'stuff/node_modules/a.js': 500,
      'stuff/build/x.o': 500,
    });
    for (const path of ['root/stuff/node_modules', 'root/stuff/build']) {
      const f = byPath(findings, path)!;
      expect(f.confidence).toBe('low');
      expect(f.verdict).toBe('call');
    }
  });

  it('finds the manifest and lockfile of a monorepo package one level up', async () => {
    const { findings } = await analyzeSpec({
      'mono/package-lock.json': 10,
      'mono/package.json': 10,
      'mono/web/node_modules/x/i.js': 400,
    });
    const f = byPath(findings, 'root/mono/web/node_modules')!;
    expect(f.confidence).toBe('high');
    expect(f.evidence.join(' ')).toMatch(/parent folder/);
    expect(f.evidence.join(' ')).toMatch(/package-lock\.json/);
  });

  it('handles nested projects and never reports nested node_modules separately', async () => {
    const { findings, projects } = await analyzeSpec({
      'app/package.json': 10,
      'app/node_modules/dep/package.json': 10,
      'app/node_modules/dep/node_modules/inner/i.js': 100,
      'app/packages/ui/package.json': 10,
      'app/packages/ui/node_modules/z/i.js': 100,
    });
    expect(
      findings
        .filter((f) => f.category === 'dependencies')
        .map((f) => f.path)
        .sort(),
    ).toEqual(['root/app/node_modules', 'root/app/packages/ui/node_modules']);
    expect(projects.map((p) => p.path)).toContain('root/app/packages/ui');
    expect(byPath(findings, 'root/app/packages/ui/node_modules')!.project).toBe('ui');
  });

  it('only calls generated folders safe while the project is not in active use', async () => {
    const old = await analyzeSpec({
      'p/package.json': { size: 10, mtime: OLD },
      'p/node_modules/a.js': { size: 99, mtime: OLD },
    });
    expect(byPath(old.findings, 'root/p/node_modules')!.verdict).toBe('safe');
    const fresh = await analyzeSpec({
      'p/package.json': { size: 10, mtime: NOW - DAY },
      'p/src/a.ts': { size: 5, mtime: NOW - DAY },
      'p/node_modules/a.js': 99,
    });
    const f = byPath(fresh.findings, 'root/p/node_modules')!;
    expect(f.verdict).toBe('probably');
    expect(f.evidence.join(' ')).toMatch(/active use/);
  });

  it('keeps confidence independent from risk: Docker disks are certain but protected', async () => {
    const { findings } = await analyzeSpec({
      'Docker/DockerDesktopWSL/data/docker_data.vhdx': 60_000_000_000,
    });
    const f = findings.find((x) => x.name === 'docker_data.vhdx')!;
    expect(f.confidence).toBe('high');
    expect(f.risk).toBe('protected');
    expect(f.verdict).toBe('keep');
    expect(f.reclaimable).toBe(0);
  });

  it('protects git history and worktrees, but still offers generated folders inside a worktree', async () => {
    const { findings } = await analyzeSpec({
      'repo/.git/HEAD': 10,
      'repo/wt/feature/.git': 40, // worktree pointer file
      'repo/wt/feature/package.json': 10,
      'repo/wt/feature/node_modules/a.js': 900,
    });
    expect(byPath(findings, 'root/repo/.git')!.verdict).toBe('keep');
    expect(byPath(findings, 'root/repo/wt/feature')!.verdict).toBe('keep');
    expect(byPath(findings, 'root/repo/wt/feature/node_modules')!.verdict).not.toBe('keep');
  });

  it('applies the user’s protected paths over every other rule', async () => {
    const { findings } = await analyzeSpec(
      { 'p/package.json': 10, 'p/node_modules/a.js': 900 },
      { settings: { protectedPaths: ['p'] } },
    );
    expect(byPath(findings, 'root/p/node_modules')!.verdict).toBe('keep');
    expect(findings.some((f) => f.category === 'protected' && f.path === 'root/p')).toBe(true);
  });

  it('copes with missing metadata (no mtime) without flagging by age', async () => {
    const { findings } = await analyzeSpec({ 'Downloads/old.pdf': { size: 100, mtime: 0 } });
    expect(inCategory(findings, 'old-downloads')).toEqual([]);
  });

  it('groups screen recordings by month and never calls them safe', async () => {
    const { findings } = await analyzeSpec({
      'V/2026-11-08_19-51-25.mp4': { size: 100, mtime: '2026-11-08' },
      'V/2026-11-09_10-00-00.mp4': { size: 50, mtime: '2026-11-09' },
      'V/2026-12-01_10-00-00.mp4': { size: 5, mtime: '2026-12-01' },
    });
    const g = inCategory(findings, 'screen-recordings');
    expect(g.map((x) => [x.path, x.size, x.itemCount])).toEqual([
      ['root/V#2026-11', 150, 2],
      ['root/V#2026-12', 5, 1],
    ]);
    expect(g.every((x) => x.verdict === 'call')).toBe(true);
  });

  it('tells similarly named files apart from verified duplicates', async () => {
    const { findings } = await analyzeSpec({
      'Downloads/report (1).pdf': { size: 5_000_000, mtime: '2020-01-01' },
    });
    expect(inCategory(findings, 'duplicates')).toEqual([]);
  });
});
