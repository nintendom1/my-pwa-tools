import { useCallback, useEffect, useState } from 'preact/hooks';
import { offlineEntries } from '../tools/registry';
import {
  cachedExtras,
  clearToolStorage,
  downloadExtra,
  estimateStorage,
  isInstalled,
  isOnline,
  isPersisted,
  isSafari,
  precacheBytes,
  precacheComplete,
  readEntries,
  requestPersist,
  serviceWorkerActive,
  type StorageEstimate,
} from './offline/probes';
import { buildSizeSegments, buildToolReports, formatBytes } from './offline/report';
import type { OfflineExtra, SizeSegment, ToolReport } from './offline/types';
import { offlineReady, swActive, swSupported, updatePending } from './sw';

interface Snapshot {
  online: boolean;
  installed: boolean | null;
  estimate: StorageEstimate | null;
  persisted: boolean | null;
  reports: ToolReport[];
  segments: SizeSegment[];
  /** False when some size could not be read, so the bar would mislead. */
  sizesKnown: boolean;
}

const yesNo = (v: boolean | null) => (v === null ? 'Unknown' : v ? 'Yes' : 'No');

/** Runs one probe; a throwing probe yields `fallback` so the rest of the pane still renders. */
async function guard<T>(fn: () => Promise<T> | T, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

async function probeAll(): Promise<Snapshot> {
  const extrasByTool = new Map<string, OfflineExtra[]>(
    offlineEntries.map((t) => [t.id, t.offline?.extras ?? []]),
  );
  const [online, installed, estimate, persisted, precache, entries, sw, appBytes] =
    await Promise.all([
      guard(isOnline, true),
      guard(isInstalled, null),
      guard(estimateStorage, null),
      guard(isPersisted, null),
      guard(precacheComplete, null),
      guard(() => readEntries(offlineEntries), null),
      guard(serviceWorkerActive, null),
      guard(precacheBytes, null),
    ]);
  const cachedByTool = new Map<string, Set<string>>();
  let cacheKnown = true;
  for (const [id, extras] of extrasByTool) {
    const found = await guard(() => cachedExtras(extras), null);
    if (found === null) cacheKnown = false;
    else cachedByTool.set(id, found);
  }
  const reports = buildToolReports(
    offlineEntries,
    precache,
    cacheKnown ? cachedByTool : null,
    entries,
    sw,
  );
  const labels = Object.fromEntries(offlineEntries.map((t) => [t.id, t.name]));
  return {
    online,
    installed,
    estimate,
    persisted,
    reports,
    segments: buildSizeSegments(reports, appBytes, labels),
    sizesKnown:
      entries !== null && appBytes !== null && reports.every((r) => r.offlineBytes !== 'unknown'),
  };
}

/** Stacked bar of what the app and each tool keep for offline use; the legend is real text. */
function SizeBar({ segments, known }: { segments: SizeSegment[]; known: boolean }) {
  if (!known || segments.length === 0) {
    return (
      <>
        <div class="size-bar size-bar-empty" aria-hidden="true" />
        <p class="setting-note">
          {known ? 'Nothing is saved for offline use yet.' : 'Sizes are unknown in this browser.'}
        </p>
      </>
    );
  }
  const summary = segments
    .map((s) => `${s.label} ${formatBytes(s.bytes)}, ${Math.round(s.fraction * 100)}%`)
    .join('; ');
  const color = (s: SizeSegment, i: number) => (s.id === 'other' ? 6 : (i % 5) + 1);
  return (
    <>
      <div class="size-bar" role="img" aria-label={`Offline size by part: ${summary}`}>
        {segments.map((s, i) => (
          <span
            key={s.id}
            style={{ flexGrow: s.fraction, background: `var(--seg-${color(s, i)})` }}
          />
        ))}
      </div>
      <ul class="size-legend">
        {segments.map((s, i) => (
          <li key={s.id}>
            <span class="size-swatch" style={{ background: `var(--seg-${color(s, i)})` }} />
            <span class="size-name">{s.label}</span>
            <span class="info-value">
              {formatBytes(s.bytes)} · {Math.round(s.fraction * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div class="info-row">
      <span>{label}</span>
      <span class="info-value">{value}</span>
    </div>
  );
}

/** Why no service worker is active, from the signals we already have. */
function offlineOffReason(): string {
  if (import.meta.env.DEV) {
    return 'Offline does not work under npm run dev (no service worker). To test it: npm run build && npm run preview, open the preview once while online, then go offline.';
  }
  if (!swSupported) {
    return 'This browser or address does not allow service workers (needs https or localhost).';
  }
  return 'The app is still being saved for offline use. Reload once when it says Active.';
}

const READINESS_TEXT = {
  ready: 'Ready offline',
  'needs-download': 'Needs download',
  unavailable: 'Not available in this session',
  unknown: 'Unknown',
} as const;

export function OfflinePane({ onBack }: { onBack: () => void }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    const next = await probeAll();
    setSnap(next);
    setOnline(next.online);
  }, []);

  // Probing starts only now, when the pane opens.
  useEffect(() => {
    void refresh();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, [refresh]);

  // A pending "Clear" confirmation lapses on its own.
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(null), 6000);
    return () => clearTimeout(t);
  }, [armed]);

  const run = async (key: string, work: () => Promise<void>, done: string) => {
    setBusy(key);
    setMessage('');
    try {
      await work();
      setMessage(done);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const keepData = () =>
    run(
      'persist',
      async () => {
        if ((await requestPersist()) !== true) throw new Error('The browser did not allow it');
      },
      'Your data is now kept.',
    );

  const clearTool = (id: string) => {
    setArmed(null);
    const tool = offlineEntries.find((t) => t.id === id);
    if (!tool?.offline?.storage) return;
    const storage = tool.offline.storage;
    return run(
      `clear:${id}`,
      async () => {
        await clearToolStorage(storage);
        await (await tool.load()).resetState?.();
      },
      `${tool.name} data cleared.`,
    );
  };

  const removeExtra = (e: { id: string; label: string; cacheName: string }) => {
    setArmed(null);
    return run(
      `rm:${e.id}`,
      async () => {
        if (!(await caches.delete(e.cacheName))) throw new Error('Nothing to remove');
      },
      `${e.label} removed. It can be downloaded again from the tool.`,
    );
  };

  const swText = !swSupported
    ? 'Not supported'
    : swActive.value
      ? offlineReady.value
        ? 'Active, ready offline'
        : 'Active'
      : 'Not active yet';
  const est = snap?.estimate ?? null;
  // Same signal the rows use, so the banner and "Not available" always agree.
  const noWorker = !!snap?.reports.some((r) => r.readiness === 'unavailable');
  const reportFor = (id: string) => snap?.reports.find((r) => r.toolId === id);

  return (
    <div class="settings offline-pane">
      <button type="button" class="pane-back" onClick={onBack}>
        <span aria-hidden="true">‹</span> Settings
      </button>
      <h2>Status</h2>
      <div class="info-list">
        <Row label="Connection" value={online ? 'Online' : 'Offline'} />
        <Row label="Installed" value={snap ? yesNo(snap.installed) : '…'} />
        <Row label="Service worker" value={swText} />
        <Row
          label="App version"
          value={`${__APP_VERSION__}${__COMMIT_SHA__ ? ` (${__COMMIT_SHA__})` : ''}`}
        />
        <Row label="Built" value={__BUILD_DATE__ ? __BUILD_DATE__.slice(0, 10) : 'Unknown'} />
        <Row
          label="Updates"
          value={updatePending.value ? 'New version installed, reloading' : 'Up to date'}
        />
      </div>

      <h2>Storage</h2>
      <div class="info-list">
        <Row
          label="Used"
          value={
            snap
              ? est
                ? `${formatBytes(est.usage)} of ${formatBytes(est.quota)}`
                : 'Unknown'
              : '…'
          }
        />
        <Row label="Kept by the browser" value={snap ? yesNo(snap.persisted) : '…'} />
      </div>
      {snap && <SizeBar segments={snap.segments} known={snap.sizesKnown} />}
      {snap && snap.persisted !== true && (
        <button
          type="button"
          class="overlay-button primary pane-button"
          disabled={busy !== null}
          onClick={keepData}
        >
          Keep data
        </button>
      )}
      {isSafari() && <p class="setting-note">Safari reports storage sizes approximately.</p>}

      <h2>Tools</h2>
      {noWorker && (
        <p class="offline-banner" role="note">
          {offlineOffReason()}
        </p>
      )}
      <div class="info-list">
        {offlineEntries.map((t) => {
          const r = reportFor(t.id);
          return (
            <div class="info-row info-tool" key={t.id}>
              <span>
                {t.icon} {t.name}
              </span>
              <span class="info-value">{r ? READINESS_TEXT[r.readiness] : '…'}</span>
              {r && r.missingExtras.length > 0 && (
                <div class="info-actions">
                  {(t.offline?.extras ?? [])
                    .filter((e) => r.missingExtras.includes(e.label))
                    .map((e) => (
                      <button
                        type="button"
                        class="overlay-button pane-button"
                        key={e.id}
                        disabled={busy !== null || !online}
                        onClick={() =>
                          run(`dl:${e.id}`, () => downloadExtra(e), `${e.label} downloaded.`)
                        }
                      >
                        {busy === `dl:${e.id}` ? 'Downloading…' : `Download now: ${e.label}`}
                        {e.approxBytes ? ` (~${formatBytes(e.approxBytes)})` : ''}
                      </button>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p class="setting-note">
        Every tool's code is saved with the app. A tool is ready when that is complete and its extra
        downloads are saved too. "Not available in this session" means offline is not active here,
        so nothing is promised until the installed build is running.
      </p>

      <h2>Data per tool</h2>
      <div class="info-list">
        {offlineEntries
          .filter((t) => t.offline?.storage)
          .map((t) => {
            const r = reportFor(t.id);
            const isArmed = armed === t.id;
            return (
              <div class="info-row info-tool" key={t.id}>
                <span>
                  {t.icon} {t.name}
                </span>
                <span class="info-value">{r ? formatBytes(r.dataBytes) : '…'}</span>
                <div class="info-actions">
                  <button
                    type="button"
                    class={`overlay-button pane-button${isArmed ? ' danger' : ''}`}
                    disabled={busy !== null}
                    onClick={() => (isArmed ? void clearTool(t.id) : setArmed(t.id))}
                  >
                    {busy === `clear:${t.id}`
                      ? 'Clearing…'
                      : isArmed
                        ? 'Tap again to clear'
                        : 'Clear'}
                  </button>
                  {isArmed && (
                    <button
                      type="button"
                      class="overlay-button pane-button"
                      onClick={() => setArmed(null)}
                    >
                      Cancel
                    </button>
                  )}
                  {r &&
                    (t.offline?.extras ?? [])
                      .filter((e) => !r.missingExtras.includes(e.label))
                      .map((e) => {
                        const armedExtra = armed === `x:${e.id}`;
                        return (
                          <button
                            type="button"
                            key={e.id}
                            class={`overlay-button pane-button${armedExtra ? ' danger' : ''}`}
                            disabled={busy !== null}
                            onClick={() =>
                              armedExtra ? void removeExtra(e) : setArmed(`x:${e.id}`)
                            }
                          >
                            {busy === `rm:${e.id}`
                              ? 'Removing…'
                              : armedExtra
                                ? 'Tap again to remove'
                                : `Remove ${e.label}`}
                          </button>
                        );
                      })}
                </div>
              </div>
            );
          })}
      </div>
      <p class="setting-note">
        Clear removes only that tool's saved data. Settings stay as they are. Downloaded add-ons
        (such as the game engine) are removed with their own button and can be downloaded again.
      </p>
      <p class="setting-note" role="status">
        {message}
      </p>
    </div>
  );
}
