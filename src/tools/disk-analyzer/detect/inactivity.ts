// Explainable project-inactivity assessment. Missing signals are "unknown", never evidence of
// inactivity, and inactivity alone never makes source code a cleanup candidate.
import { ARTIFACT_NAMES } from './ecosystems';
import { DAY } from '../format';
import { childNames, type TNode } from '../scan/tree';

const SKIP_DIRS = new Set([...ARTIFACT_NAMES, '.git', '.venv', 'venv', '.idea', '.vs', 'coverage']);
const GENERATED_FILE =
  /\.(log|tmp|tsbuildinfo|lock|map)$|^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|cargo\.lock)$/i;

/** Newest mtime of meaningful source files: skips dependencies, build output, logs and lockfiles. */
export function lastSourceMtime(project: TNode): number {
  let newest = 0;
  const stack = [...project.children];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.loop || n.denied) continue;
    if (n.dir) {
      if (!SKIP_DIRS.has(n.name.toLowerCase())) stack.push(...n.children);
    } else if (!GENERATED_FILE.test(n.name) && n.mtime > newest) newest = n.mtime;
  }
  return newest;
}

export interface Signal {
  name: string;
  /** ms since epoch, or null when the signal is unavailable ("unknown"). */
  at: number | null;
  note: string;
}

export interface Assessment {
  signals: Signal[];
  /** Most recent known activity (ms), or null if nothing could be measured. */
  lastActivity: number | null;
  inactiveDays: number | null;
  /** 0–100, only meaningful when `known` is true. */
  score: number;
  /** At least one strong signal (source or commit) was available. */
  known: boolean;
  strongSignals: number;
  weakNames: string[];
}

const WEAK = /(archive|archived|old|backup|bak|prototype|proto|deprecated|legacy|copy|scratch)/i;

export interface ActivityInput {
  project: TNode;
  now: number;
  /** From the local git reflog, when readable. */
  lastCommit?: number | null;
  /** Previous scan's record of this folder: `s` size and `m` newest mtime. */
  previous?: { s: number; m: number; at: number } | null;
  thresholdDays: number;
}

export function assessProject(i: ActivityInput): Assessment {
  const { project, now } = i;
  const src = lastSourceMtime(project);
  const manifest = project.children
    .filter(
      (c) =>
        !c.dir &&
        /^(package\.json|cargo\.toml|pyproject\.toml|pom\.xml|.*\.csproj|pubspec\.yaml|build\.gradle(\.kts)?)$/i.test(
          c.name,
        ),
    )
    .reduce((a, c) => Math.max(a, c.mtime), 0);
  const signals: Signal[] = [
    {
      name: 'Last source file change',
      at: src || null,
      note: src ? 'Newest file outside dependency and build folders' : 'No source files found',
    },
    {
      name: 'Last git commit',
      at: i.lastCommit ?? null,
      note:
        i.lastCommit != null
          ? 'From the local .git reflog'
          : childNames(project).has('.git')
            ? 'Reflog not readable: unknown'
            : 'No local git history: unknown',
    },
    {
      name: 'Manifest modified',
      at: manifest || null,
      note: manifest ? 'package.json / Cargo.toml / …' : 'No manifest file: unknown',
    },
  ];
  if (i.previous) {
    const unchanged = i.previous.s === project.size && i.previous.m === project.mtime;
    signals.push({
      name: 'Change since previous scan',
      at: unchanged ? null : now,
      note: unchanged
        ? `No size or date change since the scan on ${new Date(i.previous.at).toISOString().slice(0, 10)}`
        : 'Size or dates changed since the previous scan',
    });
  } else {
    signals.push({
      name: 'Change since previous scan',
      at: null,
      note: 'No earlier scan to compare: unknown',
    });
  }
  const weakNames = [project.name, ...(project.parent ? [project.parent.name] : [])].filter((n) =>
    WEAK.test(n),
  );
  const known = signals
    .slice(0, 3)
    .filter((s) => s.at != null && (s.name !== 'Manifest modified' || true));
  const strong = signals.slice(0, 2).filter((s) => s.at != null).length;
  const times = known.map((s) => s.at!);
  const lastActivity = times.length ? Math.max(...times) : null;
  const inactiveDays =
    lastActivity == null ? null : Math.max(0, Math.floor((now - lastActivity) / DAY));
  let score = 0;
  if (inactiveDays != null) {
    score = Math.min(100, Math.round(Math.min(inactiveDays / i.thresholdDays, 2) * 50));
    if (weakNames.length) score = Math.min(100, score + 5);
  }
  return {
    signals,
    lastActivity,
    inactiveDays,
    score,
    known: strong > 0,
    strongSignals: strong,
    weakNames,
  };
}
