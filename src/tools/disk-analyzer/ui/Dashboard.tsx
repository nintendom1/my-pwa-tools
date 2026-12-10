import { go } from '../actions';
import { categories } from '../detect/categories';
import { fmtBytes, fmtCount, fmtDateTime } from '../format';
import { filters, findings, helper, scans, scanning, snapshot, totals } from '../state';
import type { Verdict } from '../types';
import { Info, RiskBar } from './parts';
import { ResumeBar, ScanProgress, StartScreen } from './Start';

export function Dashboard() {
  const snap = snapshot.value;
  if (!snap) return scanning.value ? <ScanProgress /> : <StartScreen />;
  const t = totals.value;
  const prev = scans.value.find(
    (s) =>
      s.rootName === snap.meta.rootName &&
      s.id !== snap.meta.id &&
      s.finishedAt < snap.meta.finishedAt,
  );
  const delta = prev ? snap.meta.bytes - prev.bytes : null;
  const per = categories
    .map((c) => {
      const items = findings.value.filter((f) => f.category === c.id && !f.nestedIn && !f.derived);
      const parts: Partial<Record<Verdict, number>> = {};
      for (const f of items)
        parts[f.verdict] =
          (parts[f.verdict] ?? 0) +
          (f.verdict === 'safe' || f.verdict === 'probably' ? f.reclaimable : f.size);
      return { c, items, parts, size: Object.values(parts).reduce((a, b) => a + (b ?? 0), 0) };
    })
    .filter((x) => x.items.length)
    .sort((a, b) => b.size - a.size);
  const drives = helper.value?.drives ?? [];
  return (
    <div class="main">
      <ResumeBar />
      {snap.meta.status !== 'complete' && (
        <div class="banner warn">
          <strong>{snap.meta.status === 'cancelled' ? 'Cancelled' : 'Incomplete'} scan.</strong>{' '}
          {snap.meta.reasons.join(' ')}
        </div>
      )}
      {snap.meta.demo && (
        <div class="banner">
          This is <strong>demo data</strong>: a synthetic drive, not read from your computer.
        </div>
      )}
      <section class="metrics">
        <div class="metric primary">
          <span>
            Potentially reclaimable<Info>Safe + probably-safe findings, each counted once.</Info>
          </span>
          <b class="num">{fmtBytes(t.reclaimable)}</b>
        </div>
        <div class="metric">
          <span>Low-risk opportunities</span>
          <b class="num v-safe-text">{fmtBytes(t.safe)}</b>
        </div>
        <div class="metric">
          <span>Needs your review</span>
          <b class="num v-call-text">{fmtBytes(t.review)}</b>
        </div>
        <div class="metric">
          <span>Protected</span>
          <b class="num v-keep-text">{fmtBytes(t.protectedBytes)}</b>
        </div>
        <div class="metric">
          <span>
            Scanned storage
            <Info>
              Logical size of the files in the folder you scanned. It is not drive capacity or used
              space.
            </Info>
          </span>
          <b class="num">{fmtBytes(snap.meta.bytes)}</b>
        </div>
        <div class="metric">
          <span>Files · folders</span>
          <b class="num">
            {fmtCount(snap.meta.files)} · {fmtCount(snap.meta.dirs)}
          </b>
        </div>
        <div class="metric">
          <span>Last scan</span>
          <b>{fmtDateTime(snap.meta.finishedAt)}</b>
        </div>
        <div class="metric">
          <span>Change since previous scan</span>
          <b class="num">
            {delta == null
              ? 'No earlier scan'
              : `${delta >= 0 ? '+' : '−'}${fmtBytes(Math.abs(delta))}`}
          </b>
        </div>
      </section>
      {drives.length > 0 && (
        <section>
          <h3 class="sec">
            Drives{' '}
            <span class="muted">
              from a helper report you imported, not measured by this browser
            </span>
          </h3>
          <ul class="orows">
            {drives.map((d) => (
              <li class="orow" key={d.letter}>
                <span class="orow-main static">
                  <span class="orow-name">{d.letter}:</span>
                  <span class="num">
                    {fmtBytes(d.freeBytes)} free of {fmtBytes(d.totalBytes)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 class="sec">Cleanup opportunities by category</h3>
        <div class="tiles">
          {per.map(({ c, items, parts, size }) => (
            <button
              class="tile"
              key={c.id}
              onClick={() => {
                filters.value = { ...filters.value, category: c.id, verdict: '' };
                go('findings');
              }}
            >
              <span class="tile-name">{c.label}</span>
              <span class="tile-size num">{fmtBytes(size)}</span>
              <RiskBar parts={parts} />
              <span class="muted small">
                {items.length} item{items.length === 1 ? '' : 's'}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
