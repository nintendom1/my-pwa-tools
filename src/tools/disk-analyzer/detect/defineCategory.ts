import type { Confidence, Recoverability, Risk, Verdict } from '../types';
import type { Matcher } from './match';

export type CategoryGroup = 'caches' | 'dev' | 'media' | 'downloads' | 'other' | 'protected';

/** How a rule's hits become findings. */
export type Grouping = 'none' | 'dir' | 'month';

export interface RuleDef {
  /** Stable id within the category. Bump `version` when behaviour changes. */
  id: string;
  version: number;
  /** What kind of node the rule fires on. Default: 'dir'. */
  on?: 'dir' | 'file';
  match: Matcher;
  /** Human-readable reasons shown as evidence. */
  evidence: string[];
  confidence: Confidence;
  risk: Risk;
  recoverability: Recoverability;
  /** Official cleanup method (shown to copy, never executed). */
  cleanup: string;
  recovery: string;
  /** Explanation shown in the detail panel. Defaults to the category description. */
  explanation?: string;
  ecosystem?: string;
  /** Files that, if present beside or above the match, are listed as reproducibility evidence. */
  lockfiles?: string[];
  /** Marker files whose presence is listed as dynamic evidence. */
  markers?: string[];
  group?: Grouping;
  /** Fraction of the size that is reclaimable (default 1; 0 for protected). */
  reclaimFraction?: number;
  /** Extra async check run after the scan (see detect/enrich.ts). */
  probe?: 'zip-vs-sibling' | 'safetensors' | 'gguf';
  /** Within a project, an *active* project downgrades low risk to conditional. */
  activityAware?: boolean;
}

export interface Example {
  /** Synthetic tree: path → size, or `{size, mtime}`. */
  tree: Record<string, number | { size: number; mtime?: number | string; head?: string }>;
  /** Path of the finding that must (positive) appear in this category. */
  expect?: string;
  /** Optional extra assertions: verdict of the expected finding. */
  verdict?: Verdict;
}

export interface Category {
  /** Stable id: stored in decisions and exports. Don't rename lightly. */
  id: string;
  group: CategoryGroup;
  label: string;
  description: string;
  defaultVerdict: Verdict;
  rules: RuleDef[];
  /** Positive and negative fixtures: they drive the generic tests in categories.test.ts. */
  examples: { positive: Example[]; negative: Example[] };
  /** Findings come from code (duplicates, inactivity) rather than rules: examples are optional. */
  computed?: boolean;
}

/** Identity helper that gives categories type checking and autocompletion. */
export function defineCategory(c: Category): Category {
  return c;
}
