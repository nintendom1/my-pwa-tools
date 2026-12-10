import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { analyze } from '../src/tools/disk-analyzer/scan/analyze';
import { DEFAULT_SETTINGS } from '../src/tools/disk-analyzer/types';
import { resolveAllowed } from './allow';
import { NodeDir } from './nodeSource';

const base = mkdtempSync(join(tmpdir(), 'mcp-'));
const allowed = join(base, 'allowed');
const project = join(allowed, 'app');
mkdirSync(join(project, 'node_modules', 'dep'), { recursive: true });
mkdirSync(join(base, 'allowed-not'), { recursive: true });
writeFileSync(join(project, 'package.json'), '{}');
writeFileSync(join(project, 'node_modules', 'dep', 'index.js'), 'x'.repeat(5000));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('agent server filesystem access', () => {
  it('only resolves folders inside an allowed folder', async () => {
    await expect(resolveAllowed(project, [allowed])).resolves.toContain('app');
    for (const outside of [base, join(allowed, '..'), join(base, 'allowed-not')])
      await expect(resolveAllowed(outside, [allowed])).rejects.toThrow('Not allowed');
    await expect(resolveAllowed(project, [])).rejects.toThrow('Path scanning is off');
  });

  it('runs the real analysis pipeline over a folder on disk', async () => {
    const { snapshot } = await analyze({
      fs: new NodeDir(allowed),
      rootName: 'allowed',
      source: 'agent',
      settings: DEFAULT_SETTINGS,
    });
    expect(snapshot.meta.bytes).toBe(5002);
    expect(snapshot.findings).toContainEqual(
      expect.objectContaining({ category: 'dependencies', size: 5000 }),
    );
  });
});
