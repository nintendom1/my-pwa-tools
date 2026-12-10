// Test helpers: build a synthetic tree, scan it and run detection. Not imported by the app.
import { detect } from './detect/engine';
import { finalizeFindings } from './detect/overlap';
import { type BuildOptions, memoryDir, type Spec } from './fs/memorySource';
import { scanAll } from './scan/scanner';
import { DEFAULT_SETTINGS, type Finding, type Settings } from './types';

export const NOW = Date.parse('2026-12-09T12:00:00Z');

export async function analyzeSpec(
  spec: Spec,
  opts: BuildOptions & { settings?: Partial<Settings>; now?: number } = {},
) {
  const now = opts.now ?? NOW;
  const dir = memoryDir(spec, { mtime: now - 365 * 86_400_000, ...opts });
  const state = await scanAll(dir, 'root');
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const det = detect(state.root, { now, settings });
  const findings = finalizeFindings(det.findings, settings.protectedPaths);
  return { state, ...det, findings };
}

export const byPath = (f: Finding[], path: string) => f.find((x) => x.path === path);
export const inCategory = (f: Finding[], cat: string) => f.filter((x) => x.category === cat);
