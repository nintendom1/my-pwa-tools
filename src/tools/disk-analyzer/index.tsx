import { useEffect } from 'preact/hooks';
import { FlaskConical, Plus, RefreshCw } from 'lucide-preact';
import { boot, closeResults, go, rescanRoot } from './actions';
import { fmtBytes } from './format';
import {
  agentAsk,
  counts,
  isDemo,
  mobileLimited,
  roots,
  scanning,
  selection,
  snapshot,
  tab,
  TABS,
  toast,
  type TabId,
} from './state';
import './ui/disk.css';
import { AddFolderButton } from './ui/Start';
import { Dashboard } from './ui/Dashboard';
import { Explorer } from './ui/Explorer';
import { FindingsView } from './ui/FindingsView';
import { History } from './ui/History';
import { Opportunities } from './ui/Opportunities';
import { Review } from './ui/Review';
import { Settings } from './ui/Settings';
import { Toast } from './ui/Toast';

function tabFromHash(): TabId | null {
  const m = /^#\/tools\/disk-analyzer\/([\w-]+)/.exec(location.hash);
  return TABS.find((t) => t.id === m?.[1])?.id ?? null;
}

function StatusChip() {
  const snap = snapshot.value;
  if (scanning.value) return <span class="status scanning">Scanning…</span>;
  if (!snap) return <span class="status">No scan yet</span>;
  if (snap.meta.demo)
    return (
      <span class="status demo">
        <FlaskConical size={12} /> Demo data
      </span>
    );
  return (
    <span class={`status ${snap.meta.status}`}>
      {snap.meta.status === 'complete'
        ? 'Complete'
        : snap.meta.status === 'cancelled'
          ? 'Cancelled'
          : 'Incomplete'}
    </span>
  );
}

export default function DiskAnalyzer() {
  useEffect(() => {
    const first = tabFromHash();
    if (first) tab.value = first;
    void boot();
    const on = () => {
      const t = tabFromHash();
      if (t) tab.value = t;
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const snap = snapshot.value;
  const sel = selection.value;
  const current = tab.value;
  const rootId =
    snap && !snap.meta.demo
      ? roots.value.find((r) => r.name === snap.meta.rootName)?.id
      : undefined;
  return (
    <div class="disk">
      {mobileLimited() && (
        <div class="ticker" role="note" aria-label="Folder scanning needs a desktop browser">
          <span>
            Folder scanning needs a desktop browser (this device can’t pick folders). The demo data
            and saved reports still work here. &nbsp;•&nbsp;{' '}
          </span>
          <span aria-hidden="true">
            Folder scanning needs a desktop browser (this device can’t pick folders). The demo data
            and saved reports still work here. &nbsp;•&nbsp;{' '}
          </span>
        </div>
      )}
      <header class="dhead">
        <h2>Disk Analyzer</h2>
        <StatusChip />
        {snap && (
          <span
            class="muted small head-total"
            title="Logical size of the files you scanned. This is not the size or free space of the drive."
          >
            Scanned {fmtBytes(snap.meta.bytes)} <span class="muted">(not drive size)</span>
          </span>
        )}
        {snap && isDemo.value && (
          <span class="muted small">Synthetic, not read from your computer</span>
        )}
        {snap && (
          <span class="head-actions">
            {rootId !== undefined && (
              <button
                class="btn small"
                disabled={!!scanning.value}
                onClick={() => void rescanRoot(rootId)}
              >
                <RefreshCw size={13} /> Rescan
              </button>
            )}
            <button class="btn small primary" disabled={!!scanning.value} onClick={closeResults}>
              <Plus size={14} /> New scan
            </button>
          </span>
        )}
      </header>
      <nav class="tabs" role="tablist" aria-label="Disk Analyzer sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={current === t.id}
            class={current === t.id ? 'on' : ''}
            onClick={() => {
              toast.value = null;
              go(t.id);
            }}
          >
            {t.label}
            {t.id === 'review' && counts.value.selected > 0 && (
              <span class="badge">
                {counts.value.selected} · {fmtBytes(sel.total)}
              </span>
            )}
          </button>
        ))}
      </nav>
      {agentAsk.value && (
        <div class="banner agent-ask" role="alert">
          <span>
            <strong>An AI agent is asking you to choose a folder to scan.</strong> Scanning is
            read-only.
          </span>
          <span class="row">
            <AddFolderButton
              label="Choose folder"
              onScanned={(s) => s && agentAsk.value?.done(s)}
            />
            <button class="btn" onClick={() => agentAsk.value?.done(null)}>
              Decline
            </button>
          </span>
        </div>
      )}
      <div class="dbody" role="tabpanel">
        {current === 'opportunities' && <Opportunities />}
        {current === 'findings' && <FindingsView />}
        {current === 'explorer' && <Explorer />}
        {current === 'review' && <Review />}
        {current === 'history' && <History />}
        {current === 'dashboard' && <Dashboard />}
        {current === 'settings' && <Settings />}
      </div>
      <Toast />
    </div>
  );
}
