// Runs the same analysis pipeline as the page, on a folder read by this server.
import { basename } from 'node:path';
import { buildDemo } from '../src/tools/disk-analyzer/demo/demoTree';
import { categoryLabel } from '../src/tools/disk-analyzer/detect/categories';
import { totalsOf } from '../src/tools/disk-analyzer/detect/overlap';
import { VERDICT_LABEL } from '../src/tools/disk-analyzer/detect/verdict';
import { displayPath, fmtBytes } from '../src/tools/disk-analyzer/format';
import { analyze } from '../src/tools/disk-analyzer/scan/analyze';
import {
  DEFAULT_SETTINGS,
  type Progress,
  type Settings,
  type Snapshot,
} from '../src/tools/disk-analyzer/types';
import type { BrowserBridge } from './bridge';
import { NodeDir } from './nodeSource';

export async function scanPath(
  path: string,
  bridge: BrowserBridge,
  onProgress?: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<Snapshot> {
  const rootName = basename(path) || path;
  // Use the person's own settings (exclusions, protected paths) when a page is open.
  const settings = bridge.connected()
    ? ((await bridge.request('disk-analyzer.getSettings').catch(() => null)) as Settings | null)
    : null;
  let last = 0;
  const tell = (progress?: Progress) => {
    if (bridge.connected())
      void bridge
        .request('disk-analyzer.scanProgress', { name: rootName, progress })
        .catch(() => undefined);
  };
  tell();
  try {
    const { snapshot } = await analyze({
      fs: new NodeDir(path),
      rootName,
      source: 'agent',
      settings: settings ?? DEFAULT_SETTINGS,
      signal,
      onProgress: (p) => {
        if (Date.now() - last < 300) return;
        last = Date.now();
        tell(p);
        onProgress?.(p);
      },
    });
    return snapshot;
  } catch (e) {
    if (bridge.connected())
      void bridge
        .request('disk-analyzer.scanFailed', { message: (e as Error).message })
        .catch(() => undefined);
    throw e;
  }
}

export async function scanDemo(): Promise<Snapshot> {
  const demo = buildDemo(Date.now());
  const { snapshot } = await analyze({
    fs: demo.fs,
    rootName: demo.rootName,
    source: 'demo',
    demo: true,
    settings: { ...DEFAULT_SETTINGS, exclusions: [] },
  });
  snapshot.meta.demo = true;
  return snapshot;
}

/** A compact, readable view of a scan for the agent. */
export function summarize(
  snap: Snapshot,
  filter: { category?: string; verdict?: string; limit?: number } = {},
) {
  const t = totalsOf(snap.findings, snap.meta.bytes);
  const matching = snap.findings
    .filter(
      (f) =>
        !f.nestedIn &&
        (!filter.category || f.category === filter.category) &&
        (!filter.verdict || f.verdict === filter.verdict),
    )
    .sort((a, b) => b.size - a.size);
  return {
    folder: snap.meta.rootName,
    status: snap.meta.status,
    notes: snap.meta.reasons,
    scanned: fmtBytes(snap.meta.bytes),
    files: snap.meta.files,
    potentiallyReclaimable: fmtBytes(t.reclaimable),
    safe: fmtBytes(t.safe),
    probablySafe: fmtBytes(t.probably),
    yourCall: fmtBytes(t.review),
    protected: fmtBytes(t.protectedBytes),
    matchingFindings: matching.length,
    findings: matching.slice(0, filter.limit ?? 15).map((f) => ({
      path: displayPath(f.path),
      category: categoryLabel(f.category),
      size: fmtBytes(f.size),
      verdict: VERDICT_LABEL[f.verdict],
      risk: f.risk,
      why: f.explanation,
      cleanup: f.cleanup,
    })),
  };
}
