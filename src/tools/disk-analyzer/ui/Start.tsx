import { useEffect, useRef, useState } from 'preact/hooks';
import { FolderPlus, FlaskConical, RefreshCw, Square, Play, ArrowLeft } from 'lucide-preact';
import {
  addFolder,
  cancelScan,
  rescanRoot,
  resumeScan,
  scanFiles,
  startDemo,
  reopenResults,
} from '../actions';
import { fmtBytes, fmtCount, fmtDuration } from '../format';
import { supportsFsa } from '../fs/fsaSource';
import type { Snapshot } from '../types';
import { mobileLimited, resumable, roots, scanning, closedSnapshot } from '../state';

/** The folder picker: File System Access where available, <input webkitdirectory> elsewhere. */
export function AddFolderButton({
  primary = true,
  label = 'Add folder',
  onScanned,
}: {
  primary?: boolean;
  label?: string;
  onScanned?: (snap: Snapshot | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const limited = mobileLimited();
  return (
    <>
      <button
        class={`btn ${primary ? 'primary' : ''}`}
        disabled={!!scanning.value || limited}
        title={limited ? 'Folder scanning needs a desktop browser' : undefined}
        onClick={() => (supportsFsa() ? void addFolder().then(onScanned) : input.current?.click())}
      >
        <FolderPlus size={16} /> {label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        // Must be `true`: Preact sets this as a DOM property, where "" means false (a file picker).
        // @ts-expect-error non-standard but widely supported folder picker attribute
        webkitdirectory={true}
        onChange={(e) => {
          const files = Array.from((e.currentTarget as HTMLInputElement).files ?? []);
          (e.currentTarget as HTMLInputElement).value = '';
          void scanFiles(files).then(onScanned);
        }}
      />
    </>
  );
}

export function StartScreen() {
  return (
    <section class="start">
      {closedSnapshot.value && (
        <button class="btn ghost small" onClick={reopenResults}>
          <ArrowLeft size={14} /> Back to {closedSnapshot.value.meta.rootName} results
        </button>
      )}
      <h2>Find space you can safely reclaim.</h2>
      <p class="muted">
        Read-only analysis · nothing leaves this device · nothing is ever deleted by this tool
      </p>
      <div class="actions">
        <AddFolderButton />
        <button class="btn" disabled={!!scanning.value} onClick={() => void startDemo()}>
          <FlaskConical size={16} /> Try demo data
        </button>
      </div>
      {!supportsFsa() && !mobileLimited() && (
        <p class="muted small">
          This browser can’t remember folders or rescan them with one click; each scan asks you to
          pick the folder again.
        </p>
      )}
      {roots.value.length > 0 && (
        <div class="remembered">
          <span class="muted">Previously added</span>
          {roots.value.map((r) => (
            <button
              key={r.id}
              class="btn small"
              onClick={() => void rescanRoot(r.id)}
              disabled={!!scanning.value}
            >
              <RefreshCw size={13} /> {r.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function ScanProgress({ inline }: { inline?: boolean }) {
  const s = scanning.value;
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);
  if (!s) return null;
  const p = s.progress;
  const stage = p?.stage ?? 'scan';
  const label = {
    scan: 'Scanning folders',
    detect: 'Applying detection rules',
    probe: 'Reading project history and file headers',
    hash: 'Checking for identical files',
    save: 'Saving',
  }[stage];
  return (
    <section class={`progress ${inline ? 'inline' : ''}`} aria-live="polite">
      <div class="progress-head">
        <strong>
          {label}: {s.name}
        </strong>
        <span class="muted num">{fmtDuration(Date.now() - s.startedAt)}</span>
        {!s.external && (
          <button class="btn small" onClick={cancelScan}>
            <Square size={13} /> Cancel
          </button>
        )}
      </div>
      <div class="bar indeterminate" role="progressbar" aria-label={label} />
      <div class="progress-stats num">
        {fmtCount(p?.files ?? 0)} files · {fmtBytes(p?.bytes ?? 0)}
        {p && stage === 'scan' && ` · ${fmtCount(p.dirs)} folders`}
      </div>
      <div class="progress-path" title={p?.current}>
        {p?.current || 'Starting…'}
      </div>
    </section>
  );
}

export function ResumeBar() {
  if (!resumable.value || scanning.value) return null;
  return (
    <div class="banner warn">
      <span>This scan was cancelled: totals cover only the folders read so far.</span>
      <button class="btn small" onClick={() => void resumeScan()}>
        <Play size={13} /> Resume scan
      </button>
    </div>
  );
}
