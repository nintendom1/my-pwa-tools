import { computed, signal } from '@preact/signals';
import { selectionSavings, totalsOf } from './detect/overlap';
import type { Decision } from './db/db';
import type { HelperReport } from './db/importAdapter';
import {
  DEFAULT_SETTINGS,
  type Finding,
  type Progress,
  type ReviewStatus,
  type ScanMeta,
  type Settings,
  type Snapshot,
} from './types';

export type TabId =
  'opportunities' | 'findings' | 'explorer' | 'review' | 'history' | 'dashboard' | 'settings';
export const TABS: { id: TabId; label: string }[] = [
  { id: 'opportunities', label: 'Opportunities' },
  { id: 'findings', label: 'Findings' },
  { id: 'explorer', label: 'Explorer' },
  { id: 'review', label: 'Review' },
  { id: 'history', label: 'History' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'settings', label: 'Settings' },
];

export const tab = signal<TabId>('opportunities');
export const snapshot = signal<Snapshot | null>(null);
export const settings = signal<Settings>(DEFAULT_SETTINGS);
export const decisions = signal<Map<string, Decision>>(new Map());
export const scans = signal<ScanMeta[]>([]);
export const roots = signal<{ id: number; name: string }[]>([]);
export const helper = signal<HelperReport | null>(null);

export const scanning = signal<{
  name: string;
  startedAt: number;
  progress: Progress | null;
  /** Running outside this page (an agent scan on the local server): no Cancel button here. */
  external?: boolean;
} | null>(null);
/** Set while an agent is waiting for the person to choose a folder. */
export const agentAsk = signal<{ done: (snap: Snapshot | null) => void } | null>(null);
export const resumable = signal(false);
/** Results the user closed to start a new scan, so they can go back to them. */
export const closedSnapshot = signal<Snapshot | null>(null);
export const openFinding = signal<string | null>(null);
export const busy = signal<string | null>(null);

export interface ToastState {
  message: string;
  actionLabel?: string;
  run?: () => void;
}
export const toast = signal<ToastState | null>(null);

export interface FindingFilters {
  q: string;
  category: string;
  verdict: string;
  risk: string;
  group: 'none' | 'category' | 'project' | 'verdict';
  sort: 'reclaimable' | 'size' | 'name' | 'mtime' | 'risk' | 'confidence';
  desc: boolean;
}
export const filters = signal<FindingFilters>({
  q: '',
  category: '',
  verdict: '',
  risk: '',
  group: 'none',
  sort: 'reclaimable',
  desc: true,
});

export const findings = computed<Finding[]>(() => snapshot.value?.findings ?? []);
export const findingMap = computed(() => new Map(findings.value.map((f) => [f.key, f])));
export const totals = computed(() => totalsOf(findings.value, snapshot.value?.meta.bytes ?? 0));
export const isDemo = computed(() => !!snapshot.value?.meta.demo);

export const statusOf = (key: string): ReviewStatus | undefined => decisions.value.get(key)?.status;
export const noteOf = (key: string): string => decisions.value.get(key)?.note ?? '';

export const selection = computed(() => {
  const picked = findings.value.filter((f) => statusOf(f.key) === 'selected');
  return selectionSavings(picked, findings.value, statusOf);
});

export const counts = computed(() => {
  const c: Record<ReviewStatus, number> = { selected: 0, ignored: 0, protected: 0, later: 0 };
  for (const f of findings.value) {
    const s = statusOf(f.key);
    if (s) c[s]++;
  }
  return c;
});

/** Folder-picking needs a desktop browser: show the notice on touch devices without the API. */
export const mobileLimited = (): boolean =>
  typeof window !== 'undefined' &&
  !('showDirectoryPicker' in window) &&
  window.matchMedia?.('(pointer: coarse)').matches === true;
