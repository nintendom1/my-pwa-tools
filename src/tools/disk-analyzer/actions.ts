// User actions: scanning, review decisions with undo, exports. The only place UI state changes.
import { buildDemo } from './demo/demoTree';
import { analyze } from './scan/analyze';
import { ScanClient } from './scan/client';
import {
  addRoot,
  dbAvailable,
  deleteScan,
  eraseAll,
  listRoots,
  listScans,
  loadDecisions,
  loadSettings,
  loadSnapshot,
  putDecision,
  putDecisions,
  removeRoot,
  saveSettings as persistSettings,
  saveSnapshot,
  type Decision,
  getPref,
  setPref,
} from './db/db';
import {
  buildPlan,
  buildReport,
  findingsToCsv,
  parseReport,
  planToCsv,
  planToJson,
  planToText,
  type CleanupPlan,
} from './db/report';
import { parseHelperReport } from './db/importAdapter';
import { hasPermission, pickDirectory, supportsFsa, type FsaDirHandle } from './fs/fsaSource';
import {
  decisions,
  helper,
  isDemo,
  openFinding,
  resumable,
  roots,
  scanning,
  scans,
  settings,
  snapshot,
  tab,
  toast,
  type TabId,
  findings,
  closedSnapshot,
} from './state';
import { DEFAULT_SETTINGS, type ReviewStatus, type Settings, type Snapshot } from './types';

let client: ScanClient | null = null;

export function say(message: string, undo?: () => void) {
  toast.value = { message, actionLabel: undo ? 'Undo' : undefined, run: undo };
  const mine = toast.value;
  window.setTimeout(() => toast.peek() === mine && (toast.value = null), undo ? 7000 : 4500);
}

export function go(t: TabId) {
  tab.value = t;
  openFinding.value = null;
  history.replaceState(null, '', `#/tools/disk-analyzer/${t}`);
}

// --- startup -----------------------------------------------------------------------------------

let booted: Promise<void> | null = null;
/** Loads saved data once. Awaitable, so agent commands can't race the initial load. */
export function boot(): Promise<void> {
  return (booted ??= load());
}

async function load() {
  if (!dbAvailable()) return;
  try {
    settings.value = await loadSettings();
    decisions.value = new Map((await loadDecisions()).map((d) => [d.key, d]));
    roots.value = (await listRoots()).map((r) => ({ id: r.id!, name: r.name }));
    scans.value = await listScans();
    helper.value = (await getPref<ReturnType<typeof parseHelperReport>>('helper')) ?? null;
    const latest = scans.value[0];
    if (latest && !snapshot.value) {
      snapshot.value = await loadSnapshot(latest.id);
    }
  } catch {
    /* private mode or blocked storage: the tool still works, nothing is remembered */
  }
}

async function refreshLists() {
  if (!dbAvailable()) return;
  scans.value = await listScans();
  roots.value = (await listRoots()).map((r) => ({ id: r.id!, name: r.name }));
}

// --- scanning ----------------------------------------------------------------------------------

/** Saves a scan to history without changing what is on screen. Demo data is never saved. */
export async function keepScan(snap: Snapshot) {
  if (snap.meta.demo || !dbAvailable()) return;
  try {
    snap.meta.id = await saveSnapshot(snap);
    await refreshLists();
  } catch {
    say('The scan finished but could not be saved on this device (storage unavailable or full).');
  }
}

export function showScan(snap: Snapshot, canResume = false) {
  snapshot.value = snap;
  resumable.value = canResume;
  closedSnapshot.value = null;
  go('opportunities');
}

async function finish(snap: Snapshot, canResume: boolean) {
  showScan(snap, canResume);
  await keepScan(snap);
}

interface StartArgs {
  rootName: string;
  source: 'fsa' | 'input';
  handle?: FileSystemDirectoryHandle;
  files?: File[];
}

async function startScan(a: StartArgs): Promise<Snapshot | null> {
  if (scanning.value) return null;
  scanning.value = { name: a.rootName, startedAt: Date.now(), progress: null };
  client = new ScanClient(
    (p) => scanning.value && (scanning.value = { ...scanning.value, progress: p }),
  );
  let previous: Snapshot | null = null;
  try {
    const prev = scans.value.find(
      (s) => s.rootName === a.rootName && !s.demo && s.status !== 'cancelled',
    );
    if (prev) previous = await loadSnapshot(prev.id);
  } catch {
    /* no history to compare */
  }
  try {
    const res = await client.start({
      rootName: a.rootName,
      source: a.source,
      settings: settings.value,
      previous,
      handle: a.handle,
      files: a.files,
    });
    await finish(res.snapshot, res.resumable);
    const m = res.snapshot.meta;
    say(
      m.status === 'complete'
        ? 'Scan complete.'
        : m.status === 'cancelled'
          ? 'Scan cancelled: results so far are shown.'
          : 'Scan finished with some folders skipped.',
    );
    return res.snapshot;
  } catch (e) {
    say(`Scan failed: ${(e as Error).message}`);
    return null;
  } finally {
    scanning.value = null;
  }
}

export async function addFolder(): Promise<Snapshot | null> {
  if (!supportsFsa()) return null; // the <input webkitdirectory> fallback is handled by the component
  const handle = await pickDirectory();
  if (!handle) return null;
  if (dbAvailable()) {
    try {
      const existing = await listRoots();
      let dup = false;
      for (const r of existing) if (await r.handle.isSameEntry(handle)) dup = true;
      if (!dup) await addRoot(handle.name, handle);
      await refreshLists();
    } catch {
      /* not remembered, scan anyway */
    }
  }
  return startScan({ rootName: handle.name, source: 'fsa', handle });
}

export async function scanFiles(files: File[]): Promise<Snapshot | null> {
  if (!files.length) return null;
  const rel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath;
  return startScan({ rootName: rel?.split('/')[0] || 'Selected folder', source: 'input', files });
}

export async function rescanRoot(id: number) {
  const r = (await listRoots()).find((x) => x.id === id);
  if (!r) return;
  if (!(await hasPermission(r.handle as FsaDirHandle, true))) {
    say(`Permission for "${r.name}" was not granted.`);
    return;
  }
  await startScan({ rootName: r.name, source: 'fsa', handle: r.handle });
}

export async function forgetRoot(id: number) {
  await removeRoot(id);
  await refreshLists();
}

export function cancelScan() {
  client?.cancel();
}

export async function resumeScan() {
  if (!client || !resumable.value || scanning.value) return;
  scanning.value = {
    name: snapshot.value?.meta.rootName ?? '',
    startedAt: Date.now(),
    progress: null,
  };
  resumable.value = false;
  try {
    const res = await client.resume();
    await finish(res.snapshot, res.resumable);
    say('Scan continued.');
  } catch (e) {
    say(`Could not resume: ${(e as Error).message}`);
  } finally {
    scanning.value = null;
  }
}

export async function startDemo() {
  scanning.value = { name: 'Demo data', startedAt: Date.now(), progress: null };
  try {
    const demo = buildDemo(Date.now());
    const { snapshot: snap } = await analyze({
      fs: demo.fs,
      rootName: demo.rootName,
      source: 'demo',
      demo: true,
      settings: {
        ...settings.value,
        protectedPaths: [],
        exclusions: [],
        dupes: { ...settings.value.dupes, enabled: true, minBytes: 1024 * 1024 },
      },
      onProgress: (p) => scanning.value && (scanning.value = { ...scanning.value, progress: p }),
    });
    snap.meta.demo = true;
    await finish(snap, false);
  } finally {
    scanning.value = null;
  }
}

export async function openScan(id: number) {
  const s = await loadSnapshot(id);
  if (s) {
    snapshot.value = s;
    resumable.value = false;
    go('opportunities');
  }
}

export async function removeScan(id: number) {
  await deleteScan(id);
  await refreshLists();
  if (snapshot.value?.meta.id === id) snapshot.value = null;
}

/** Leaves the current results and shows the start screen (add folder / demo / rescan). */
export function closeResults() {
  closedSnapshot.value = snapshot.value;
  snapshot.value = null;
  resumable.value = false;
  go('opportunities');
}

export function reopenResults() {
  snapshot.value = closedSnapshot.value;
  closedSnapshot.value = null;
}

// --- review decisions --------------------------------------------------------------------------

const persist = (ds: Decision[]) => {
  if (isDemo.value || !dbAvailable()) return;
  void Promise.all(ds.map((d) => putDecision(d))).catch(() => undefined);
};

function applyDecisions(next: Decision[]) {
  const m = new Map(decisions.value);
  for (const d of next) {
    if (d.status || d.note) m.set(d.key, d);
    else m.delete(d.key);
  }
  decisions.value = m;
  persist(next);
}

/** Sets (or clears, with undefined) a review status for many findings, with an undo toast. */
export function setStatus(keys: string[], status: ReviewStatus | undefined, label?: string) {
  if (!keys.length) return;
  const before = keys.map((k) => ({
    key: k,
    status: decisions.value.get(k)?.status,
    note: decisions.value.get(k)?.note,
    updatedAt: Date.now(),
  }));
  applyDecisions(before.map((b) => ({ ...b, status, updatedAt: Date.now() })));
  const word = status
    ? {
        selected: 'Selected for cleanup',
        ignored: 'Ignored',
        protected: 'Marked protected',
        later: 'Set aside for later',
      }[status]
    : 'Cleared';
  const message = label ?? (keys.length > 1 ? `${keys.length} items: ${word.toLowerCase()}` : word);
  say(message, () => applyDecisions(before));
}

export function setNote(key: string, note: string) {
  const cur = decisions.value.get(key);
  applyDecisions([
    { key, status: cur?.status, note: note.trim() || undefined, updatedAt: Date.now() },
  ]);
}

// --- settings ----------------------------------------------------------------------------------

export async function updateSettings(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch };
  if (dbAvailable()) await persistSettings(settings.value).catch(() => undefined);
}

export async function wipeEverything() {
  if (dbAvailable()) await eraseAll();
  snapshot.value = null;
  decisions.value = new Map();
  scans.value = [];
  roots.value = [];
  helper.value = null;
  closedSnapshot.value = null;
  settings.value = DEFAULT_SETTINGS;
  go('opportunities');
  say('All Disk Analyzer data was erased from this device.');
}

// --- exports -----------------------------------------------------------------------------------

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const stamp = () => new Date().toISOString().slice(0, 10);
const slug = (s: string) => s.replace(/[^\w-]+/g, '-').toLowerCase();

export const currentPlan = (): CleanupPlan | null =>
  snapshot.value ? buildPlan(snapshot.value, { get: (k) => decisions.value.get(k) }) : null;

export function exportPlan(kind: 'json' | 'csv' | 'text') {
  const plan = currentPlan();
  if (!plan) return;
  const base = `cleanup-plan-${slug(plan.root)}-${stamp()}`;
  if (kind === 'json') download(`${base}.json`, planToJson(plan), 'application/json');
  else if (kind === 'csv') download(`${base}.csv`, planToCsv(plan), 'text/csv');
  else download(`${base}.txt`, planToText(plan), 'text/plain');
}

export function exportReport(kind: 'json' | 'csv') {
  const snap = snapshot.value;
  if (!snap) return;
  const base = `disk-report-${slug(snap.meta.rootName)}-${stamp()}`;
  if (kind === 'json')
    download(
      `${base}.json`,
      JSON.stringify(buildReport(snap, [...decisions.value.values()])),
      'application/json',
    );
  else
    download(
      `${base}.csv`,
      findingsToCsv(findings.value, { get: (k) => decisions.value.get(k) }),
      'text/csv',
    );
}

export async function importReportFile(file: File) {
  try {
    const rep = parseReport(await file.text());
    rep.snapshot.meta.demo = rep.snapshot.meta.demo ?? false;
    rep.snapshot.meta.reasons = [...rep.snapshot.meta.reasons, 'Imported from a report file.'];
    snapshot.value = rep.snapshot;
    if (rep.decisions.length) {
      const now = Date.now();
      const ds = rep.decisions.map((d) => ({ ...d, updatedAt: now }));
      applyDecisions(ds);
      if (dbAvailable()) await putDecisions(ds).catch(() => undefined);
    }
    go('opportunities');
    say('Report imported.');
  } catch (e) {
    say((e as Error).message);
  }
}

export async function importHelperFile(file: File) {
  try {
    const rep = parseHelperReport(await file.text());
    helper.value = rep;
    if (dbAvailable()) await setPref('helper', rep).catch(() => undefined);
    say(`Helper report loaded (${rep.drives?.length ?? 0} drive(s)).`);
  } catch (e) {
    say((e as Error).message);
  }
}
