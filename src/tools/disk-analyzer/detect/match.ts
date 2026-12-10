// Declarative matchers. They are plain JSON-serializable data (so user custom rules in Settings
// use exactly the same schema as the built-in categories) evaluated against a scan-tree node.
import { childNames, pathOf, type TNode } from '../scan/tree';

export type Matcher =
  | { t: 'all'; of: Matcher[] }
  | { t: 'any'; of: Matcher[] }
  | { t: 'not'; of: Matcher }
  | { t: 'isDir' }
  | { t: 'isFile' }
  | { t: 'dirNamed'; names: string[] }
  | { t: 'fileNamed'; names: string[] }
  | { t: 'nameMatches'; re: string; flags?: string }
  | { t: 'ext'; exts: string[] }
  | { t: 'containsExt'; exts: string[] }
  | { t: 'hasChild'; names: string[] }
  | { t: 'hasChildFile'; names: string[] }
  | { t: 'hasMarker'; names: string[]; up?: number }
  | { t: 'underPath'; re: string; flags?: string }
  | { t: 'olderThan'; days: number; setting?: 'screenshotDays' | 'installerDays' | 'downloadDays' }
  | { t: 'siblingDirOfStem' }
  | { t: 'largerThan'; bytes: number };

export interface MatchEnv {
  now: number;
  /** Settings-driven age thresholds (days). */
  days?: Partial<Record<'screenshotDays' | 'installerDays' | 'downloadDays', number>>;
}

const DAY = 86_400_000;

export const all = (...of: Matcher[]): Matcher => ({ t: 'all', of });
export const any = (...of: Matcher[]): Matcher => ({ t: 'any', of });
export const not = (of: Matcher): Matcher => ({ t: 'not', of });
export const isDir: Matcher = { t: 'isDir' };
export const isFile: Matcher = { t: 'isFile' };
export const dirNamed = (...names: string[]): Matcher => ({ t: 'dirNamed', names });
export const fileNamed = (...names: string[]): Matcher => ({ t: 'fileNamed', names });
export const nameMatches = (re: string, flags = 'i'): Matcher => ({ t: 'nameMatches', re, flags });
export const ext = (...exts: string[]): Matcher => ({ t: 'ext', exts });
export const containsExt = (...exts: string[]): Matcher => ({ t: 'containsExt', exts });
export const hasChild = (...names: string[]): Matcher => ({ t: 'hasChild', names });
export const hasChildFile = (...names: string[]): Matcher => ({ t: 'hasChildFile', names });
/** Any of these files next to the node, or (with `up`) in one of its ancestors: monorepos. */
export const hasMarker = (names: string[], up = 0): Matcher => ({ t: 'hasMarker', names, up });
export const underPath = (re: string, flags = 'i'): Matcher => ({ t: 'underPath', re, flags });
export const olderThan = (
  days: number,
  setting?: 'screenshotDays' | 'installerDays' | 'downloadDays',
): Matcher => ({ t: 'olderThan', days, setting });
/** A file whose name minus extension equals a sibling directory (a .zip next to its extracted folder). */
export const siblingDirOfStem: Matcher = { t: 'siblingDirOfStem' };
export const largerThan = (bytes: number): Matcher => ({ t: 'largerThan', bytes });

const globCache = new Map<string, RegExp>();
function glob(pattern: string): RegExp {
  let re = globCache.get(pattern);
  if (!re) {
    re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
    globCache.set(pattern, re);
  }
  return re;
}
const reCache = new Map<string, RegExp>();
function regex(src: string, flags = 'i'): RegExp {
  const k = `${flags}/${src}`;
  let re = reCache.get(k);
  if (!re) {
    re = new RegExp(src, flags);
    reCache.set(k, re);
  }
  return re;
}

const globMatch = (names: string[], candidate: string) =>
  names.some((n) => (n.includes('*') ? glob(n).test(candidate) : n.toLowerCase() === candidate));

function anyChildMatches(n: TNode, names: string[], files: boolean | null): boolean {
  if (!n.dir) return false;
  if (files === null && !names.some((x) => x.includes('*'))) {
    const set = childNames(n);
    return names.some((x) => set.has(x.toLowerCase()));
  }
  return n.children.some(
    (c) => (files === null || files === !c.dir) && globMatch(names, c.name.toLowerCase()),
  );
}

const SEARCH_LIMIT = 6000;

function descendantHasExt(n: TNode, exts: string[]): boolean {
  const stack = [...n.children];
  let seen = 0;
  while (stack.length && seen++ < SEARCH_LIMIT) {
    const c = stack.pop()!;
    if (c.dir) stack.push(...c.children);
    else {
      const i = c.name.lastIndexOf('.');
      if (i > 0 && exts.includes(c.name.slice(i).toLowerCase())) return true;
    }
  }
  return false;
}

/** Which marker (and how many levels up) satisfies a hasMarker check: used for evidence text. */
export function findMarker(
  n: TNode,
  names: string[],
  up = 2,
): { name: string; level: number } | null {
  let p = n.parent;
  for (let level = 0; p && level <= up; level++, p = p.parent) {
    const hit = p.children.find((c) => globMatch(names, c.name.toLowerCase()));
    if (hit) return { name: hit.name, level };
  }
  return null;
}

export function evalMatcher(m: Matcher, n: TNode, env: MatchEnv): boolean {
  switch (m.t) {
    case 'all':
      return m.of.every((x) => evalMatcher(x, n, env));
    case 'any':
      return m.of.some((x) => evalMatcher(x, n, env));
    case 'not':
      return !evalMatcher(m.of, n, env);
    case 'isDir':
      return n.dir;
    case 'isFile':
      return !n.dir;
    case 'dirNamed':
      return n.dir && globMatch(m.names, n.name.toLowerCase());
    case 'fileNamed':
      return !n.dir && globMatch(m.names, n.name.toLowerCase());
    case 'nameMatches':
      return regex(m.re, m.flags).test(n.name);
    case 'ext': {
      if (n.dir) return false;
      const i = n.name.lastIndexOf('.');
      return i > 0 && m.exts.includes(n.name.slice(i).toLowerCase());
    }
    case 'containsExt':
      return n.dir && descendantHasExt(n, m.exts);
    case 'hasChild':
      return anyChildMatches(n, m.names, null);
    case 'hasChildFile':
      return anyChildMatches(n, m.names, true);
    case 'hasMarker': {
      let p = n.parent;
      for (let up = m.up ?? 0; p; up--, p = p.parent) {
        if (anyChildMatches(p, m.names, null)) return true;
        if (up <= 0) break;
      }
      return false;
    }
    case 'underPath':
      return regex(m.re, m.flags).test(pathOf(n));
    case 'olderThan': {
      const days = (m.setting && env.days?.[m.setting]) || m.days;
      return n.mtime > 0 && n.mtime < env.now - days * DAY;
    }
    case 'siblingDirOfStem': {
      if (n.dir || !n.parent) return false;
      const i = n.name.lastIndexOf('.');
      if (i <= 0) return false;
      const stem = n.name.slice(0, i).toLowerCase();
      return n.parent.children.some((c) => c.dir && c.name.toLowerCase() === stem);
    }
    case 'largerThan':
      return n.size >= m.bytes;
  }
}

/** Throws a readable error if user-provided JSON is not a valid matcher. */
export function validateMatcher(m: unknown, path = 'match'): Matcher {
  const bad = (msg: string): never => {
    throw new Error(`${path}: ${msg}`);
  };
  if (!m || typeof m !== 'object') return bad('must be an object');
  const o = m as Record<string, unknown>;
  const strs = (k: string) => {
    const v = o[k];
    if (!Array.isArray(v) || v.length === 0 || v.some((x) => typeof x !== 'string'))
      bad(`"${k}" must be a non-empty list of strings`);
    return v as string[];
  };
  switch (o.t) {
    case 'all':
    case 'any': {
      if (!Array.isArray(o.of) || o.of.length === 0) return bad('"of" must be a non-empty list');
      return { t: o.t, of: o.of.map((x, i) => validateMatcher(x, `${path}.of[${i}]`)) };
    }
    case 'not':
      return { t: 'not', of: validateMatcher(o.of, `${path}.of`) };
    case 'isDir':
    case 'isFile':
      return { t: o.t };
    case 'dirNamed':
    case 'fileNamed':
    case 'hasChild':
    case 'hasChildFile':
      return { t: o.t, names: strs('names') };
    case 'ext':
    case 'containsExt':
      return { t: o.t, exts: strs('exts').map((e) => e.toLowerCase()) };
    case 'hasMarker':
      return { t: 'hasMarker', names: strs('names'), up: typeof o.up === 'number' ? o.up : 0 };
    case 'nameMatches':
    case 'underPath': {
      if (typeof o.re !== 'string') return bad('"re" must be a string');
      try {
        new RegExp(o.re, typeof o.flags === 'string' ? o.flags : 'i');
      } catch {
        return bad('"re" is not a valid regular expression');
      }
      return { t: o.t, re: o.re, flags: typeof o.flags === 'string' ? o.flags : 'i' };
    }
    case 'olderThan':
      if (typeof o.days !== 'number') return bad('"days" must be a number');
      return { t: 'olderThan', days: o.days };
    case 'siblingDirOfStem':
      return { t: 'siblingDirOfStem' };
    case 'largerThan':
      if (typeof o.bytes !== 'number') return bad('"bytes" must be a number');
      return { t: 'largerThan', bytes: o.bytes };
    default:
      return bad(`unknown matcher type "${String(o.t)}"`);
  }
}
