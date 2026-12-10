// The rule engine: deterministic and explainable. It walks the scan tree once, evaluates the
// declarative rules of every category, and produces findings with their evidence. No I/O, no UI.
import { DAY } from '../format';
import { pathOf, type TNode } from '../scan/tree';
import type { Finding, FindingItem, Settings } from '../types';
import { categories as builtIn } from './categories';
import type { Category, RuleDef } from './defineCategory';
import { ECOSYSTEMS } from './ecosystems';
import { lastSourceMtime } from './inactivity';
import { evalMatcher, findMarker, type MatchEnv } from './match';
import type { CompiledCustomRule } from './customRules';

export interface Project {
  path: string;
  name: string;
  ecosystems: string[];
  node: TNode;
  /** Newest meaningful source mtime (filled lazily). */
  lastSource?: number;
}

export interface DetectOptions {
  now: number;
  settings: Pick<Settings, 'protectedPaths' | 'screenshotDays' | 'installerDays' | 'downloadDays'>;
  custom?: CompiledCustomRule[];
  categories?: Category[];
}

export interface DetectResult {
  findings: Finding[];
  projects: Project[];
  /** Every file path that already belongs to a file or group finding (duplicates skip these). */
  covered: Set<string>;
}

interface Compiled {
  cat: Category;
  rule: RuleDef;
  rank: number;
}

const CONF_RANK = { high: 3, medium: 2, low: 1 } as const;
/** An active project (changed within this many days) is not "safe": it is conditional. */
const ACTIVE_DAYS = 14;

export function compileRules(cats: Category[], custom: CompiledCustomRule[] = []) {
  const all: Compiled[] = [];
  const byId = new Map(cats.map((c) => [c.id, c]));
  for (const cat of cats) for (const rule of cat.rules) all.push({ cat, rule, rank: rankOf(rule) });
  for (const c of custom) {
    const cat = byId.get(c.categoryId);
    if (cat) all.push({ cat, rule: c.rule, rank: rankOf(c.rule) + 0.5 }); // custom rules win ties
  }
  const split = (on: 'dir' | 'file', prot: boolean) =>
    all.filter((c) => (c.rule.on ?? 'dir') === on && (c.rule.risk === 'protected') === prot);
  return {
    dir: [...split('dir', true), ...split('dir', false)],
    file: [...split('file', true), ...split('file', false)],
    protDir: split('dir', true),
    protFile: split('file', true),
  };
}

function rankOf(r: RuleDef): number {
  return (r.risk === 'protected' ? 1000 : 0) + CONF_RANK[r.confidence];
}

// --- project detection -------------------------------------------------------------------------

const exactMarkers = new Map<string, string>();
const globMarkers: { re: RegExp; eco: string }[] = [];
for (const e of ECOSYSTEMS) {
  for (const m of e.markers) {
    if (m.includes('*'))
      globMarkers.push({
        re: new RegExp(`^${m.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'),
        eco: e.name,
      });
    else if (!exactMarkers.has(m.toLowerCase())) exactMarkers.set(m.toLowerCase(), e.name);
  }
}

function projectEcosystems(dir: TNode): string[] {
  const found = new Set<string>();
  for (const c of dir.children) {
    const l = c.name.toLowerCase();
    const e = exactMarkers.get(l);
    if (e) found.add(e);
    else if (!c.dir) for (const g of globMarkers) if (g.re.test(c.name)) found.add(g.eco);
  }
  return [...found];
}

// --- the walk ----------------------------------------------------------------------------------

interface Group {
  c: Compiled;
  parent: TNode;
  label: string;
  size: number;
  count: number;
  mtime: number;
  items: FindingItem[];
  uncertain: boolean;
}

const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const ITEM_CAP = 50;

export function userPathMatches(path: string, userPath: string): boolean {
  const p = userPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  if (!p) return false;
  const l = path.toLowerCase();
  return l === p || l.startsWith(`${p}/`) || l.endsWith(`/${p}`) || l.includes(`/${p}/`);
}

export function detect(root: TNode, opts: DetectOptions): DetectResult {
  const rules = compileRules(opts.categories ?? builtIn, opts.custom);
  const env: MatchEnv = {
    now: opts.now,
    days: {
      screenshotDays: opts.settings.screenshotDays,
      installerDays: opts.settings.installerDays,
      downloadDays: opts.settings.downloadDays,
    },
  };
  const userPaths = opts.settings.protectedPaths.filter((p) => p.trim());
  const findings: Finding[] = [];
  const groups = new Map<string, Group>();
  const projects: Project[] = [];
  const covered = new Set<string>();
  const projectOf = new Map<TNode, Project>();
  const protCat = (opts.categories ?? builtIn).find((c) => c.id === 'protected');

  const projectFor = (n: TNode | null): Project | undefined => {
    for (let p = n; p; p = p.parent) {
      const pr = projectOf.get(p);
      if (pr) return pr;
    }
    return undefined;
  };

  const stack: { n: TNode; po: boolean }[] = [{ n: root, po: false }];
  while (stack.length) {
    const { n, po } = stack.pop()!;
    if (n.loop || n.denied) continue;

    if (n.dir && !po) {
      const ecos = projectEcosystems(n);
      if (ecos.length) {
        const pr: Project = { path: pathOf(n), name: n.name, ecosystems: ecos, node: n };
        projects.push(pr);
        projectOf.set(n, pr);
      }
    }

    const list = po ? (n.dir ? rules.protDir : rules.protFile) : n.dir ? rules.dir : rules.file;
    let best: Compiled | null = null;
    for (const c of list) {
      if (best && c.rank <= best.rank) continue;
      if (evalMatcher(c.rule.match, n, env)) best = c;
    }

    let childPO = po;
    if (best) {
      const g = best.rule.group ?? 'none';
      if (g === 'none') {
        findings.push(makeFinding(best, n, projectFor(n)));
        if (!n.dir) covered.add(pathOf(n));
      } else {
        const parent = n.parent ?? n;
        const label = g === 'month' ? monthOf(n.mtime || opts.now) : '';
        const k = `${best.cat.id}|${best.rule.id}|${pathOf(parent)}|${label}`;
        let grp = groups.get(k);
        if (!grp) {
          grp = {
            c: best,
            parent,
            label,
            size: 0,
            count: 0,
            mtime: 0,
            items: [],
            uncertain: false,
          };
          groups.set(k, grp);
        }
        grp.size += n.size;
        grp.count += 1;
        if (n.mtime > grp.mtime) grp.mtime = n.mtime;
        grp.items.push({ path: pathOf(n), size: n.size });
        covered.add(pathOf(n));
      }
      // A confident match owns its subtree (no noise inside node_modules); a guess does not.
      if (n.dir && best.rule.risk !== 'protected' && best.rule.confidence === 'high')
        childPO = true;
    }

    // Paths the user marked as protected become Protected findings of their own.
    if (n.dir && userPaths.length && protCat && !(best && best.rule.risk === 'protected')) {
      const p = pathOf(n);
      if (
        userPaths.some((u) => userPathMatches(p, u)) &&
        !(n.parent && userPaths.some((u) => userPathMatches(pathOf(n.parent!), u)))
      ) {
        findings.push(userProtectedFinding(n, p));
      }
    }

    for (let i = n.children.length - 1; i >= 0; i--) stack.push({ n: n.children[i]!, po: childPO });
  }

  for (const g of groups.values()) findings.push(groupFinding(g, projectFor(g.parent)));

  // Active projects: generated folders are conditional, not "safe", while the project is in use.
  const ruleMap = new Map<string, Compiled>();
  for (const c of [...rules.dir, ...rules.file]) ruleMap.set(`${c.cat.id}/${c.rule.id}`, c);
  const projectByPath = new Map(projects.map((p) => [p.path, p]));
  for (const f of findings) {
    if (!f.projectPath) continue;
    const pr = projectByPath.get(f.projectPath);
    const rule = ruleMap.get(f.ruleId.replace(/@\d+$/, ''));
    if (!pr || !rule?.rule.activityAware || f.risk !== 'low') continue;
    pr.lastSource ??= lastSourceMtime(pr.node);
    if (pr.lastSource && opts.now - pr.lastSource < ACTIVE_DAYS * DAY) {
      f.risk = 'conditional';
      f.evidence.push(
        `Project "${pr.name}" was modified ${Math.max(0, Math.floor((opts.now - pr.lastSource) / DAY))} day(s) ago, so it is in active use`,
      );
    }
  }

  return { findings, projects, covered };
}

function dynamicEvidence(rule: RuleDef, n: TNode): string[] {
  const out = [...rule.evidence];
  if (rule.markers) {
    const m = findMarker(n, rule.markers, 2);
    if (m)
      out.push(
        m.level === 0
          ? `Found ${m.name} next to it`
          : `Found ${m.name} in a parent folder (monorepo or workspace layout)`,
      );
  }
  if (rule.lockfiles && n.dir) {
    const l = findMarker(n, rule.lockfiles, 2);
    out.push(
      l
        ? `Lockfile present: ${l.name} (evidence of reproducibility, not a guarantee)`
        : 'No lockfile found: exact versions may not be reproducible',
    );
  }
  return out;
}

function makeFinding(c: Compiled, n: TNode, project: Project | undefined): Finding {
  const path = pathOf(n);
  const r = c.rule;
  const protectedRisk = r.risk === 'protected';
  return {
    key: `${c.cat.id}|${path}`,
    ruleId: `${c.cat.id}/${r.id}@${r.version}`,
    category: c.cat.id,
    path,
    name: n.name,
    kind: n.dir ? 'dir' : 'file',
    ecosystem: r.ecosystem,
    project: project?.name,
    projectPath: project?.path,
    size: n.size,
    reclaimable: protectedRisk ? 0 : Math.round(n.size * (r.reclaimFraction ?? 1)),
    confidence: r.confidence,
    risk: r.risk,
    recoverability: r.recoverability,
    verdict: 'call',
    explanation: r.explanation ?? c.cat.description,
    evidence: dynamicEvidence(r, n),
    cleanup: r.cleanup,
    recovery: r.recovery,
    mtime: n.mtime,
    uncertain: n.uncertain || undefined,
  };
}

function groupFinding(g: Group, project: Project | undefined): Finding {
  const r = g.c.rule;
  const parentPath = pathOf(g.parent);
  const path = g.label ? `${parentPath}#${g.label}` : parentPath;
  g.items.sort((a, b) => b.size - a.size);
  const noun = g.count === 1 ? 'file' : 'files';
  return {
    key: `${g.c.cat.id}|${path}|${r.id}`,
    ruleId: `${g.c.cat.id}/${r.id}@${r.version}`,
    category: g.c.cat.id,
    path,
    name: g.label
      ? `${g.parent.name} · ${g.label} · ${g.count} ${noun}`
      : `${g.parent.name} · ${g.count} ${noun}`,
    kind: 'group',
    ecosystem: r.ecosystem,
    project: project?.name,
    projectPath: project?.path,
    size: g.size,
    reclaimable: r.risk === 'protected' ? 0 : Math.round(g.size * (r.reclaimFraction ?? 1)),
    confidence: r.confidence,
    risk: r.risk,
    recoverability: r.recoverability,
    verdict: 'call',
    explanation: r.explanation ?? g.c.cat.description,
    evidence: [...r.evidence, `${g.count} matching ${noun} in ${g.parent.name}`],
    cleanup: r.cleanup,
    recovery: r.recovery,
    mtime: g.mtime,
    items: g.items.slice(0, ITEM_CAP),
    itemCount: g.count,
  };
}

function userProtectedFinding(n: TNode, path: string): Finding {
  return {
    key: `protected|${path}`,
    ruleId: 'protected/user-path@1',
    category: 'protected',
    path,
    name: n.name,
    kind: 'dir',
    size: n.size,
    reclaimable: 0,
    confidence: 'high',
    risk: 'protected',
    recoverability: 'irreplaceable',
    verdict: 'keep',
    explanation:
      'You marked this path as protected in Settings. Nothing inside it is offered for cleanup.',
    evidence: ['Matches a protected path from your settings'],
    cleanup: 'Not offered for cleanup.',
    recovery: 'Not applicable: protected.',
    mtime: n.mtime,
    uncertain: n.uncertain || undefined,
  };
}
