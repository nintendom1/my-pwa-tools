// The whole analysis pipeline for one root: scan → detect → read headers → inactivity →
// duplicates → overlap → snapshot. Runs in a worker for real folders and inline for the demo.
import { assessProject } from '../detect/inactivity';
import { parseCustomRules } from '../detect/customRules';
import { detect } from '../detect/engine';
import { enrich } from '../detect/enrich';
import { finalizeFindings } from '../detect/overlap';
import { type DupeFile, dupeSavings, findDuplicates } from '../dupes/pipeline';
import { DAY, baseName, extOf, fmtBytes, fmtDate } from '../format';
import type { FsDir } from '../fs/source';
import {
  BIG_FILE,
  type DirRec,
  type ExtStat,
  type FileRec,
  type Finding,
  type Progress,
  type ScanMeta,
  type Settings,
  type Snapshot,
} from '../types';
import { Scanner } from './scanner';
import { pathOf, walk, type TNode } from './tree';

export interface AnalyzeInput {
  fs: FsDir;
  rootName: string;
  source: ScanMeta['source'];
  settings: Settings;
  now?: number;
  previous?: Snapshot | null;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
  /** Continue an interrupted scan instead of starting over. */
  scanner?: Scanner;
  demo?: boolean;
}

const ARTIFACT_CATS = new Set(['dependencies', 'build-artifacts', 'virtualenv', 'test-reports']);

export async function analyze(
  input: AnalyzeInput,
): Promise<{ snapshot: Snapshot; scanner: Scanner }> {
  const { settings, signal } = input;
  const startedAt = Date.now();
  const now = input.now ?? startedAt;
  const emit = (p: Partial<Progress> & Pick<Progress, 'stage'>) =>
    input.onProgress?.({ files: 0, dirs: 0, bytes: 0, current: '', ...p });

  const scanner =
    input.scanner ??
    new Scanner(input.fs, input.rootName, {
      exclude: settings.exclusions,
      concurrency: settings.concurrency,
      onProgress: (p) => emit({ stage: 'scan', ...p }),
    });
  const traversed = await scanner.run(signal);
  const state = scanner.state();
  const root = state.root;
  const cancelled = !traversed;

  emit({
    stage: 'detect',
    files: root.count,
    dirs: scanner.pending,
    bytes: root.size,
    current: 'Applying detection rules',
  });
  const { rules: custom, errors } = parseCustomRules(settings.customRules);
  const det = detect(root, { now, settings, custom });
  let findings = det.findings;

  emit({
    stage: 'probe',
    files: root.count,
    bytes: root.size,
    current: 'Reading project history and file headers',
  });
  const commits = await enrich(root, findings, det.projects, {
    signal,
    onNote: (note) => emit({ stage: 'probe', files: root.count, bytes: root.size, current: note }),
  });
  findings = finalizeFindings(findings, settings.protectedPaths);

  // Inactive projects: informational, their generated folders are already separate findings.
  const prevDirs = new Map(input.previous?.dirs.map((d) => [d.p, d]));
  const projectPaths = new Set(det.projects.map((p) => p.path));
  for (const p of det.projects) {
    if (hasProjectAncestor(p.path, projectPaths)) continue; // monorepo packages belong to their root
    const prev = prevDirs.get(p.path);
    const a = assessProject({
      project: p.node,
      now,
      lastCommit: commits.get(p.path),
      previous:
        prev && input.previous
          ? { s: prev.s, m: prev.m, at: input.previous.meta.finishedAt }
          : null,
      thresholdDays: settings.inactiveDays,
    });
    if (!a.known || a.inactiveDays == null || a.inactiveDays < settings.inactiveDays) continue;
    findings.push(inactiveFinding(p.path, p.node, p.ecosystems, a, findings));
  }

  // Duplicates: only between files no other finding already covers.
  if (settings.dupes.enabled && !cancelled) {
    emit({
      stage: 'hash',
      files: root.count,
      bytes: root.size,
      current: 'Looking for identical files',
    });
    const blocked = new Set(
      findings.filter((f) => f.kind === 'dir' && !f.derived).map((f) => f.path),
    );
    const files: DupeFile[] = [];
    walk(root, (n) => {
      if (n.dir || !n.parent?.fs || n.loop) return;
      files.push({ path: pathOf(n), name: n.name, size: n.size, mtime: n.mtime, dir: n.parent.fs });
    });
    const groups = await findDuplicates(files, {
      ...settings.dupes,
      signal,
      exclude: (path) => det.covered.has(path) || coveredByDir(path, blocked),
      onProgress: (note) =>
        emit({ stage: 'hash', files: root.count, bytes: root.size, current: note }),
    });
    for (const g of groups) findings.push(dupeFinding(g.files, g.size, dupeSavings(g)));
  }
  findings = finalizeFindings(findings, settings.protectedPaths);

  const dirs: DirRec[] = [];
  const bigFiles: FileRec[] = [];
  const wanted = new Set<string>();
  for (const f of findings) for (const it of f.items ?? []) wanted.add(it.path);
  const exts = new Map<string, ExtStat>();
  walk(root, (n) => {
    if (n.dir) {
      const rec: DirRec = { p: pathOf(n), s: n.size, n: n.count, m: n.mtime };
      if (n.uncertain) rec.u = 1;
      if (n.loop) rec.l = 1;
      dirs.push(rec);
    } else {
      const e = extOf(n.name) || '(none)';
      const x = exts.get(e) ?? { e, s: 0, n: 0 };
      x.s += n.size;
      x.n += 1;
      exts.set(e, x);
      if (n.size >= BIG_FILE) bigFiles.push({ p: pathOf(n), s: n.size, m: n.mtime });
    }
  });
  const have = new Set(bigFiles.map((f) => f.p));
  for (const f of findings)
    if (f.kind === 'file' && !have.has(f.path)) bigFiles.push({ p: f.path, s: f.size, m: f.mtime });

  const reasons: string[] = [];
  if (cancelled)
    reasons.push(
      'The scan was cancelled before it finished: totals cover only the folders read so far.',
    );
  if (state.inaccessible.length)
    reasons.push(
      `${state.inaccessible.length} folder(s) or file(s) could not be read and are missing from the totals.`,
    );
  if (state.loops.length)
    reasons.push(
      `${state.loops.length} link(s) back into a parent folder were not followed, so those folder sizes are approximate (≈).`,
    );
  if (errors.length) reasons.push(`Custom rules ignored: ${errors.join('; ')}`);
  const meta: ScanMeta = {
    id: 0,
    rootName: input.rootName,
    source: input.source,
    startedAt,
    finishedAt: Date.now(),
    status: cancelled ? 'cancelled' : state.inaccessible.length ? 'incomplete' : 'complete',
    reasons,
    files: root.count,
    dirs: dirs.length,
    bytes: root.size,
    inaccessible: state.inaccessible,
    loops: state.loops,
    demo: input.demo,
  };
  return {
    snapshot: {
      meta,
      dirs,
      files: bigFiles,
      exts: topExts([...exts.values()]),
      findings,
    },
    scanner,
  };
}

function topExts(all: ExtStat[]): ExtStat[] {
  all.sort((a, b) => b.s - a.s);
  const top = all.slice(0, 60);
  const rest = all.slice(60);
  if (rest.length)
    top.push({
      e: '(other)',
      s: rest.reduce((a, x) => a + x.s, 0),
      n: rest.reduce((a, x) => a + x.n, 0),
    });
  return top;
}

function hasProjectAncestor(path: string, projects: Set<string>): boolean {
  let p = path;
  for (;;) {
    const i = p.lastIndexOf('/');
    if (i < 0) return false;
    p = p.slice(0, i);
    if (projects.has(p)) return true;
  }
}

function coveredByDir(path: string, dirs: Set<string>): boolean {
  let p = path;
  for (;;) {
    const i = p.lastIndexOf('/');
    if (i < 0) return false;
    p = p.slice(0, i);
    if (dirs.has(p)) return true;
  }
}

function dupeFinding(files: DupeFile[], size: number, savings: number): Finding {
  const first = files[0]!;
  return {
    key: `duplicates|${first.path}`,
    ruleId: 'duplicates/content-hash@1',
    category: 'duplicates',
    path: first.path,
    name: `${files.length} copies of ${first.name}`,
    kind: 'group',
    size: size * files.length,
    reclaimable: savings,
    confidence: 'high',
    risk: 'conditional',
    recoverability: 'effort',
    verdict: 'probably',
    explanation: `${files.length} files with identical content (${fmtBytes(size)} each). Keeping one copy frees the other ${files.length - 1}. You choose which copy to keep: the analyzer never decides for you.`,
    evidence: [
      `Same size (${fmtBytes(size)}), same sampled content, and the same full streaming hash`,
      'Matched by content, not by name',
      'Savings are uncertain: browsers cannot see hard links, cloud placeholders or sparse files that would make a copy free to keep',
    ],
    cleanup:
      'Keep one copy and delete the others. Re-check that they are still identical right before removing anything.',
    recovery: 'Copy the kept file back to any location you removed.',
    mtime: Math.max(...files.map((f) => f.mtime)),
    uncertain: true,
    items: files.slice(0, 50).map((f) => ({ path: f.path, size: f.size })),
    itemCount: files.length,
  };
}

function inactiveFinding(
  path: string,
  node: TNode,
  ecos: string[],
  a: ReturnType<typeof assessProject>,
  all: Finding[],
): Finding {
  const inside = all.filter(
    (f) =>
      !f.derived &&
      f.path.startsWith(`${path}/`) &&
      ARTIFACT_CATS.has(f.category) &&
      f.verdict !== 'keep' &&
      !f.nestedIn,
  );
  const artifacts = inside.reduce((s, f) => s + f.reclaimable, 0);
  const git = node.children.find((c) => c.dir && c.name === '.git')?.size ?? 0;
  const source = Math.max(0, node.size - artifacts - git);
  const evidence = [
    ...a.signals.map((s) => `${s.name}: ${s.at ? fmtDate(s.at) : 'unknown'}: ${s.note}`),
    `Last meaningful activity: ${fmtDate(a.lastActivity!)} (${a.inactiveDays} days ago); score ${a.score}/100`,
    `Total ${fmtBytes(node.size)} = about ${fmtBytes(source)} source + ${fmtBytes(artifacts)} regenerable + ${fmtBytes(git)} git history`,
  ];
  const known = a.signals.slice(0, 2).filter((s) => s.at != null);
  if (known.length === 2 && Math.abs(known[0]!.at! - known[1]!.at!) > 90 * DAY)
    evidence.push(
      'The source and git signals disagree: the most recent one is used, to avoid calling an active project inactive',
    );
  if (a.weakNames.length) evidence.push(`Weak signal: name contains "${a.weakNames.join('", "')}"`);
  evidence.push('Missing signals are treated as unknown, never as evidence of inactivity');
  return {
    key: `inactive-projects|${path}`,
    ruleId: 'inactive-projects/assessment@1',
    category: 'inactive-projects',
    path,
    name: baseName(path),
    kind: 'dir',
    ecosystem: ecos.join(', '),
    project: baseName(path),
    projectPath: path,
    size: node.size,
    reclaimable: artifacts,
    confidence: a.strongSignals >= 2 ? 'high' : 'medium',
    risk: 'manual',
    recoverability: 'effort',
    verdict: 'call',
    explanation:
      'No recent activity was measured. That alone does not make a project disposable: only its generated folders (listed separately) are offered, and its source code and git history are kept.',
    evidence,
    cleanup:
      'Clean the project’s generated folders (see the related findings). Keep its source and .git.',
    recovery: 'Generated folders are rebuilt from the project when you open it again.',
    mtime: node.mtime,
    derived: true,
    uncertain: node.uncertain || undefined,
  };
}
