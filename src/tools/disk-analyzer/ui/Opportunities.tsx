import { useState } from 'preact/hooks';
import { ChevronDown, ChevronRight, CheckCheck } from 'lucide-preact';
import { go, setStatus } from '../actions';
import { categories, categoryLabel } from '../detect/categories';
import { VERDICT_LABEL, VERDICT_ORDER } from '../detect/verdict';
import { displayPath, fmtBytes, fmtCount } from '../format';
import { filters, findings, openFinding, scanning, snapshot, statusOf, totals } from '../state';
import type { Confidence, Finding, Verdict } from '../types';
import { NoteButton } from './NoteButton';
import { FindingPanel } from './FindingPanel';
import { ConfChip, Info, RiskBar, SizeText, VerdictChip } from './parts';
import { ResumeBar, ScanProgress, StartScreen } from './Start';

const DESC: Record<Verdict, string> = {
  safe: 'High confidence and low risk: it regenerates or rebuilds.',
  probably:
    'Probably fine, but check the conditions first (an active project, or it must be downloaded again).',
  call: 'Personal or hard to replace: only you can decide. Never selected automatically.',
  keep: 'Protected: never offered for cleanup.',
};
const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

export function Row({ f, compact }: { f: Finding; compact?: boolean }) {
  const sel = statusOf(f.key) === 'selected';
  return (
    <li class={`orow ${openFinding.value === f.key ? 'open' : ''}`}>
      {f.verdict !== 'keep' && !f.derived ? (
        <input
          type="checkbox"
          aria-label={`Select ${f.name}`}
          checked={sel}
          onChange={() => setStatus([f.key], sel ? undefined : 'selected')}
        />
      ) : (
        <span class="check-spacer" />
      )}
      <button class="orow-main" onClick={() => (openFinding.value = f.key)}>
        <span class="orow-name">{f.name}</span>
        {!compact && <span class="orow-path muted">{displayPath(f.path.replace(/#.*$/, ''))}</span>}
        <SizeText f={f} bytes={f.derived ? f.size : f.reclaimable || f.size} />
        <ChevronRight size={14} class="chev" />
      </button>
      <NoteButton k={f.key} name={f.name} />
    </li>
  );
}

function CategoryRow({ id, items }: { id: string; items: Finding[] }) {
  const [open, setOpen] = useState(false);
  const size = items.reduce((s, f) => s + (f.derived ? 0 : f.reclaimable || f.size), 0);
  const conf = items.reduce<Confidence>(
    (m, f) => (RANK[f.confidence] < RANK[m] ? f.confidence : m),
    'high',
  );
  const peek = items
    .slice(0, 2)
    .map((f) => f.name)
    .join(', ');
  const shown = open ? items.slice(0, 12) : [];
  return (
    <li class="catrow">
      <button class="cat-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <span class="cat-name">{categoryLabel(id)}</span>
        <span class="cat-peek muted">
          {items.length > 1 ? `${items.length} items · ` : ''}
          {peek}
        </span>
        <span class="num cat-size">{fmtBytes(size)}</span>
        {conf !== 'high' && <ConfChip c={conf} />}
      </button>
      {open && (
        <>
          <ul class="orows">
            {shown.map((f) => (
              <Row key={f.key} f={f} />
            ))}
          </ul>
          {items.length > shown.length && (
            <button
              class="btn small ghost more"
              onClick={() => {
                filters.value = { ...filters.value, category: id, verdict: items[0]!.verdict };
                go('findings');
              }}
            >
              Show all {items.length} in Findings
            </button>
          )}
        </>
      )}
    </li>
  );
}

export function Opportunities() {
  const snap = snapshot.value;
  if (!snap) return scanning.value ? <ScanProgress /> : <StartScreen />;
  const t = totals.value;
  const top = findings.value
    .filter((f) => !f.derived && !f.nestedIn && (f.verdict === 'safe' || f.verdict === 'probably'))
    .sort((a, b) => b.reclaimable - a.reclaimable)
    .slice(0, 6);
  const byVerdict = new Map<Verdict, Map<string, Finding[]>>();
  for (const f of findings.value) {
    if (f.nestedIn || f.verdict === 'keep') continue;
    const cats = byVerdict.get(f.verdict) ?? new Map<string, Finding[]>();
    cats.set(f.category, [...(cats.get(f.category) ?? []), f]);
    byVerdict.set(f.verdict, cats);
  }
  const selectAll = (v: Verdict) => {
    const keys = [...(byVerdict.get(v)?.values() ?? [])]
      .flat()
      .filter((f) => !f.derived && statusOf(f.key) !== 'selected')
      .map((f) => f.key);
    setStatus(keys, 'selected', `${keys.length} ${VERDICT_LABEL[v].toLowerCase()} items selected`);
  };
  return (
    <div class={`layout ${openFinding.value ? 'with-panel' : ''}`}>
      <div class="main">
        <ResumeBar />
        {scanning.value && <ScanProgress inline />}
        {snap.meta.status !== 'complete' && !scanning.value && (
          <div class="banner warn">
            <strong>
              {snap.meta.status === 'cancelled' ? 'Cancelled scan' : 'Incomplete scan'}.
            </strong>{' '}
            {snap.meta.reasons.join(' ')}
          </div>
        )}
        <section class="hero">
          <div>
            <div class="hero-label">
              Potentially reclaimable
              <Info label="What does potentially reclaimable mean?">
                Safe plus probably-safe items, counted once. These are <em>logical</em> file sizes
                seen by the browser, not allocated disk space, and nothing here is verified to free
                that much on disk.
              </Info>
            </div>
            <div class="hero-num num">{fmtBytes(t.reclaimable)}</div>
          </div>
          <dl class="hero-split">
            <div class="v-safe-text">
              <dt>Safe</dt>
              <dd class="num">{fmtBytes(t.safe)}</dd>
            </div>
            <div class="v-probably-text">
              <dt>Probably safe</dt>
              <dd class="num">{fmtBytes(t.probably)}</dd>
            </div>
            <div class="v-call-text">
              <dt>Your call</dt>
              <dd class="num">{fmtBytes(t.review)}</dd>
            </div>
            <div class="v-keep-text">
              <dt>Protected</dt>
              <dd class="num">{fmtBytes(t.protectedBytes)}</dd>
            </div>
          </dl>
        </section>

        {top.length > 0 && (
          <section>
            <h3 class="sec">Top opportunities</h3>
            <ul class="orows top">
              {top.map((f) => (
                <Row key={f.key} f={f} />
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 class="sec">
            What to delete <span class="muted">grouped by how sure we are</span>
          </h3>
          {VERDICT_ORDER.filter((v) => v !== 'keep' && byVerdict.has(v)).map((v) => {
            const cats = byVerdict.get(v)!;
            const size = [...cats.values()]
              .flat()
              .reduce((s, f) => s + (v === 'call' ? f.size : f.reclaimable), 0);
            const ordered = [...cats.entries()].sort(
              (a, b) => b[1].reduce((s, f) => s + f.size, 0) - a[1].reduce((s, f) => s + f.size, 0),
            );
            return (
              <div class={`vgroup v-${v}`} key={v}>
                <div class="vhead">
                  <VerdictChip v={v} />
                  <span class="num vsize">{fmtBytes(size)}</span>
                  <span class="muted small vdesc">{DESC[v]}</span>
                  {v !== 'call' && (
                    <button class="btn small" onClick={() => selectAll(v)}>
                      <CheckCheck size={14} /> Select all
                    </button>
                  )}
                </div>
                <ul class="cats">
                  {ordered.map(([id, items]) => (
                    <CategoryRow key={id} id={id} items={items.sort((a, b) => b.size - a.size)} />
                  ))}
                </ul>
              </div>
            );
          })}
          {findings.value.length === 0 && (
            <p class="muted">Nothing to clean up was recognised in the scanned folders.</p>
          )}
          <p class="muted small">
            {fmtCount(findings.value.filter((f) => !f.nestedIn && !f.derived).length)} findings from{' '}
            {fmtCount(snap.meta.files)} files · {categories.length} detection categories
          </p>
          <RiskBar
            parts={{ safe: t.safe, probably: t.probably, call: t.review, keep: t.protectedBytes }}
          />
        </section>
      </div>
      <FindingPanel />
    </div>
  );
}
