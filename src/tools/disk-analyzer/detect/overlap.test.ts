import { describe, expect, it } from 'vitest';
import { analyzeSpec, byPath } from '../testing';
import { selectionSavings, totalsOf } from './overlap';
import { verdictOf } from './verdict';

describe('overlap and totals', () => {
  it('does not double count a finding nested in another', async () => {
    const { findings } = await analyzeSpec({
      'p/package.json': 10,
      'p/.venv/pyvenv.cfg': 5,
      'p/.venv/Lib/__pycache__/m.pyc': 1000,
    });
    const venv = byPath(findings, 'root/p/.venv')!;
    const cache = byPath(findings, 'root/p/.venv/Lib/__pycache__');
    // the confident venv match owns its subtree: there is no separate pycache finding at all
    expect(cache).toBeUndefined();
    expect(totalsOf(findings).reclaimable).toBe(venv.reclaimable);
  });

  it('collapses overlapping selections', async () => {
    const { findings } = await analyzeSpec({
      'p/package.json': 10,
      'p/dist/a.js': 100,
      'p/node_modules/b.js': 900,
    });
    const nm = byPath(findings, 'root/p/node_modules')!;
    const dist = byPath(findings, 'root/p/dist');
    const sel = selectionSavings([nm, nm, ...(dist ? [dist] : [])], findings);
    expect(sel.counted.length).toBe(dist ? 2 : 1);
    expect(sel.total).toBe(nm.reclaimable + (dist?.reclaimable ?? 0));
  });

  it('refuses a folder that contains something protected', async () => {
    const { findings } = await analyzeSpec({
      'Downloads/stuff/a.iso': 4_000_000_000,
      'Downloads/stuff/.ssh/id_rsa': 10,
    });
    const ssh = findings.find((f) => f.name === '.ssh')!;
    expect(ssh.verdict).toBe('keep');
    const parent = {
      ...findings.find((f) => f.name === 'a.iso')!,
      kind: 'dir' as const,
      path: 'root/Downloads/stuff',
      name: 'stuff',
    };
    const sel = selectionSavings([parent], [...findings, parent]);
    expect(sel.total).toBe(0);
    expect(sel.blocked[0]!.reason).toMatch(/protected/);
  });

  it('keeps protected totals free of the generated folders inside them', async () => {
    const { findings } = await analyzeSpec({
      'wt/f/.git': 40,
      'wt/f/package.json': 10,
      'wt/f/src/a.ts': 100,
      'wt/f/node_modules/x.js': 900,
    });
    const t = totalsOf(findings, 1050);
    expect(t.protectedBytes).toBe(150); // the worktree without its node_modules
    expect(t.reclaimable).toBe(900);
  });
});

describe('verdict', () => {
  it('maps the three independent fields to one answer', () => {
    expect(verdictOf({ confidence: 'high', risk: 'low', recoverability: 'auto' })).toBe('safe');
    expect(
      verdictOf({ confidence: 'high', risk: 'conditional', recoverability: 'redownloadable' }),
    ).toBe('probably');
    expect(verdictOf({ confidence: 'high', risk: 'manual', recoverability: 'auto' })).toBe('call');
    expect(verdictOf({ confidence: 'low', risk: 'low', recoverability: 'auto' })).toBe('call');
    expect(verdictOf({ confidence: 'high', risk: 'protected', recoverability: 'auto' })).toBe(
      'keep',
    );
    expect(verdictOf({ confidence: 'high', risk: 'low', recoverability: 'irreplaceable' })).toBe(
      'call',
    );
  });
});
