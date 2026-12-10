// Overlap handling: a folder containing other findings must not be counted twice, and a
// selection must never swallow something protected. Pure functions over finding lists.
import type { Finding, ReviewStatus } from '../types';
import { userPathMatches } from './engine';
import { verdictOf } from './verdict';

/** The real folder a finding lives in: group findings use their parent folder. */
const anchor = (f: Finding) => (f.kind === 'group' ? f.path.replace(/#.*$/, '') : f.path);

function* ancestorsOf(path: string): Generator<string> {
  let p = path;
  for (;;) {
    const i = p.lastIndexOf('/');
    if (i < 0) return;
    p = p.slice(0, i);
    yield p;
  }
}

/**
 * Assigns verdicts, applies the user's protected paths, and sets `nestedIn` on findings that sit
 * inside another (non-protected) finding. Totals count only findings with no `nestedIn`.
 */
export function finalizeFindings(findings: Finding[], userProtected: string[] = []): Finding[] {
  for (const f of findings) {
    if (f.category !== 'protected' && userProtected.some((u) => userPathMatches(f.path, u))) {
      f.risk = 'protected';
      f.reclaimable = 0;
      f.evidence.push('Inside a path you marked as protected');
    }
    f.verdict = verdictOf(f);
    if (f.risk === 'protected') f.reclaimable = 0;
    delete f.nestedIn;
  }
  // Containers: real folders only. The outermost non-protected container owns its descendants.
  const containers = new Map<string, Finding>();
  for (const f of findings)
    if (f.kind === 'dir' && !f.derived && f.verdict !== 'keep') containers.set(f.path, f);
  for (const f of findings) {
    if (f.derived) continue;
    let owner: Finding | undefined;
    for (const a of ancestorsOf(anchor(f))) {
      const c = containers.get(a);
      if (c && c !== f) owner = c; // keep walking: the outermost container wins
    }
    if (owner) f.nestedIn = owner.key;
  }
  findings.sort((a, b) => b.reclaimable - a.reclaimable || b.size - a.size);
  return findings;
}

export interface Totals {
  scanned: number;
  /** Safe + probably safe: potentially reclaimable. */
  reclaimable: number;
  safe: number;
  probably: number;
  /** Your call: needs manual review. */
  review: number;
  /** Protected bytes, without the generated folders that sit inside protected ones. */
  protectedBytes: number;
  count: number;
}

/** Totals over top-level findings only: no double counting of nested ones. */
export function totalsOf(findings: Finding[], scanned = 0): Totals {
  const t: Totals = {
    scanned,
    reclaimable: 0,
    safe: 0,
    probably: 0,
    review: 0,
    protectedBytes: 0,
    count: 0,
  };
  const keep = findings.filter((f) => f.verdict === 'keep' && !f.nestedIn);
  const keepByPath = new Map(keep.map((f) => [f.path, f]));
  const inside = new Map<string, number>();
  for (const f of findings) {
    if (f.derived || f.nestedIn) continue;
    if (f.verdict === 'keep') continue;
    t.count++;
    if (f.verdict === 'safe') {
      t.safe += f.reclaimable;
      t.reclaimable += f.reclaimable;
    } else if (f.verdict === 'probably') {
      t.probably += f.reclaimable;
      t.reclaimable += f.reclaimable;
    } else t.review += f.size;
    for (const a of ancestorsOf(anchor(f))) {
      const k = keepByPath.get(a);
      if (k) {
        inside.set(k.key, (inside.get(k.key) ?? 0) + f.size);
        break;
      }
    }
  }
  for (const k of keep) t.protectedBytes += Math.max(0, k.size - (inside.get(k.key) ?? 0));
  return t;
}

export interface SelectionResult {
  /** Reclaimable bytes with overlaps collapsed and blocked items removed. */
  total: number;
  counted: Finding[];
  blocked: { finding: Finding; reason: string }[];
  warnings: string[];
}

/**
 * Savings for a selection. A selected folder swallows selected findings inside it; a folder that
 * contains something protected cannot be selected as a whole.
 */
export function selectionSavings(
  selected: Finding[],
  all: Finding[],
  status: (key: string) => ReviewStatus | undefined = () => undefined,
): SelectionResult {
  const unique = [...new Map(selected.map((f) => [f.key, f])).values()];
  const picked = unique.filter(
    (f) => !f.derived && f.verdict !== 'keep' && status(f.key) !== 'protected',
  );
  const selectedDirs = new Set(picked.filter((f) => f.kind === 'dir').map((f) => f.path));
  const protectedPaths = all
    .filter((f) => f.verdict === 'keep' || status(f.key) === 'protected')
    .map((f) => f.path);

  const counted: Finding[] = [];
  const blocked: SelectionResult['blocked'] = [];
  const warnings: string[] = [];
  for (const f of picked) {
    let covered = false;
    for (const a of ancestorsOf(anchor(f))) {
      if (selectedDirs.has(a) && a !== f.path) {
        covered = true;
        break;
      }
    }
    if (covered) continue;
    const base = anchor(f);
    const hit =
      f.kind === 'file' ? undefined : protectedPaths.find((p) => p.startsWith(`${base}/`));
    if (hit) {
      blocked.push({ finding: f, reason: `contains protected data: ${hit}` });
      continue;
    }
    counted.push(f);
  }
  // Other findings inside a selected folder that you set aside would be removed along with it.
  for (const f of counted.filter((x) => x.kind === 'dir')) {
    const aside = all.filter(
      (o) =>
        o !== f &&
        o.path.startsWith(`${f.path}/`) &&
        (status(o.key) === 'ignored' || status(o.key) === 'later'),
    );
    if (aside.length)
      warnings.push(
        `${f.name} also contains ${aside.length} finding(s) you ignored or set aside for later.`,
      );
  }
  return { total: counted.reduce((s, f) => s + f.reclaimable, 0), counted, blocked, warnings };
}
