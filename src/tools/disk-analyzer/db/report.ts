// Cleanup plans and full reports: build, serialize (JSON / CSV / plain-text commands) and import.
// The app is read-only: a plan is a document for a human to act on, never an operation.
import { csvCell, displayPath, fmtBytes, fmtDate } from '../format';
import { categoryLabel } from '../detect/categories';
import { selectionSavings } from '../detect/overlap';
import { RECOVERABILITY_LABEL, RISK_LABEL } from '../detect/verdict';
import type { Finding, ReviewStatus, Snapshot } from '../types';

export interface DecisionMap {
  get(key: string): { status?: ReviewStatus; note?: string } | undefined;
}

export interface PlanItem {
  path: string;
  locations?: string[];
  name: string;
  category: string;
  categoryLabel: string;
  sizeBytes: number;
  reclaimableBytes: number;
  risk: string;
  confidence: string;
  recoverability: string;
  explanation: string;
  evidence: string[];
  cleanup: string;
  recovery: string;
  note?: string;
  uncertain?: boolean;
}

export interface CleanupPlan {
  schema: 'disk-analyzer-plan/1';
  generatedAt: string;
  root: string;
  demo: boolean;
  readOnlyNotice: string;
  estimatedReclaimableBytes: number;
  scannedLogicalBytes: number;
  sizeNotice: string;
  items: PlanItem[];
  blocked: { path: string; reason: string }[];
  warnings: string[];
}

export function buildPlan(snap: Snapshot, decisions: DecisionMap, now = Date.now()): CleanupPlan {
  const all = snap.findings;
  const selected = all.filter((f) => decisions.get(f.key)?.status === 'selected');
  const res = selectionSavings(selected, all, (k) => decisions.get(k)?.status);
  const items: PlanItem[] = res.counted.map((f) => ({
    path: f.path,
    locations: f.kind === 'group' ? f.items?.map((i) => i.path) : undefined,
    name: f.name,
    category: f.category,
    categoryLabel: categoryLabel(f.category),
    sizeBytes: f.size,
    reclaimableBytes: f.reclaimable,
    risk: RISK_LABEL[f.risk],
    confidence: f.confidence,
    recoverability: RECOVERABILITY_LABEL[f.recoverability],
    explanation: f.explanation,
    evidence: f.evidence,
    cleanup: f.cleanup,
    recovery: f.recovery,
    note: decisions.get(f.key)?.note,
    uncertain: f.uncertain,
  }));
  return {
    schema: 'disk-analyzer-plan/1',
    generatedAt: new Date(now).toISOString(),
    root: snap.meta.rootName,
    demo: !!snap.meta.demo,
    readOnlyNotice:
      'This plan was produced by a read-only analysis. Nothing has been deleted, moved or changed.',
    estimatedReclaimableBytes: res.total,
    scannedLogicalBytes: snap.meta.bytes,
    sizeNotice:
      'Sizes are logical file sizes seen by the browser, not allocated disk space, and not drive capacity.',
    items,
    blocked: res.blocked.map((b) => ({ path: b.finding.path, reason: b.reason })),
    warnings: res.warnings,
  };
}

export const planToJson = (p: CleanupPlan) => JSON.stringify(p, null, 2);

export function planToCsv(p: CleanupPlan): string {
  const head = [
    'path',
    'category',
    'size_bytes',
    'reclaimable_bytes',
    'risk',
    'confidence',
    'recoverability',
    'cleanup',
    'recovery',
    'note',
    'locations',
  ];
  const rows = p.items.map((i) =>
    [
      i.path,
      i.categoryLabel,
      i.sizeBytes,
      i.reclaimableBytes,
      i.risk,
      i.confidence,
      i.recoverability,
      i.cleanup,
      i.recovery,
      i.note,
      i.locations?.join(' | '),
    ]
      .map(csvCell)
      .join(','),
  );
  return [head.join(','), ...rows].join('\r\n');
}

/** Commands and instructions to review and copy. The app never runs anything. */
export function planToText(p: CleanupPlan): string {
  const lines = [
    `Cleanup plan for ${p.root} · ${fmtDate(Date.parse(p.generatedAt))} · about ${fmtBytes(p.estimatedReclaimableBytes)}`,
    p.readOnlyNotice,
    '',
  ];
  for (const i of p.items) {
    lines.push(
      `# ${i.categoryLabel}: ${displayPath(i.path)}  (${fmtBytes(i.reclaimableBytes)}, ${i.risk})`,
    );
    lines.push(`How: ${i.cleanup}`);
    lines.push(`Recover: ${i.recovery}`);
    if (i.note) lines.push(`Note: ${i.note}`);
    lines.push('');
  }
  return lines.join('\n');
}

// --- full report (export / import) -------------------------------------------------------------

export interface FullReport {
  schema: 'disk-analyzer-report/1';
  exportedAt: string;
  snapshot: Snapshot;
  decisions: { key: string; status?: ReviewStatus; note?: string }[];
}

export function buildReport(
  snap: Snapshot,
  decisions: { key: string; status?: ReviewStatus; note?: string }[],
  now = Date.now(),
): FullReport {
  return {
    schema: 'disk-analyzer-report/1',
    exportedAt: new Date(now).toISOString(),
    snapshot: snap,
    decisions,
  };
}

export function parseReport(json: string): FullReport {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const r = o as Partial<FullReport>;
  if (r?.schema !== 'disk-analyzer-report/1')
    throw new Error('Not a Disk Analyzer report (unknown schema).');
  const s = r.snapshot;
  if (
    !s ||
    !Array.isArray(s.dirs) ||
    !Array.isArray(s.findings) ||
    !s.meta ||
    typeof s.meta.rootName !== 'string'
  )
    throw new Error('The report is missing scan data.');
  return {
    schema: r.schema,
    exportedAt: String(r.exportedAt ?? ''),
    snapshot: { ...s, files: s.files ?? [], exts: s.exts ?? [] },
    decisions: Array.isArray(r.decisions) ? r.decisions : [],
  };
}

export function findingsToCsv(findings: Finding[], decisions: DecisionMap): string {
  const head = [
    'path',
    'name',
    'category',
    'ecosystem',
    'project',
    'size_bytes',
    'reclaimable_bytes',
    'verdict',
    'risk',
    'confidence',
    'recoverability',
    'last_modified',
    'status',
    'note',
    'explanation',
    'cleanup',
    'recovery',
  ];
  const rows = findings.map((f) => {
    const d = decisions.get(f.key);
    return [
      f.path,
      f.name,
      categoryLabel(f.category),
      f.ecosystem,
      f.project,
      f.size,
      f.reclaimable,
      f.verdict,
      f.risk,
      f.confidence,
      f.recoverability,
      fmtDate(f.mtime),
      d?.status,
      d?.note,
      f.explanation,
      f.cleanup,
      f.recovery,
    ]
      .map(csvCell)
      .join(',');
  });
  return [head.join(','), ...rows].join('\r\n');
}
