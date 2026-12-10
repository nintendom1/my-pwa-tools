import { useMemo, useState } from 'preact/hooks';
import { CheckCheck, ClipboardCopy, Download, FileText, Printer, X } from 'lucide-preact';
import { currentPlan, exportPlan, say, setStatus } from '../actions';
import { categories } from '../detect/categories';
import { planToText } from '../db/report';
import { VERDICT_LABEL } from '../detect/verdict';
import { displayPath, fmtBytes, fmtDate } from '../format';
import {
  counts,
  decisions,
  findings,
  openFinding,
  scanning,
  selection,
  settings,
  snapshot,
  statusOf,
} from '../state';
import type { Finding, ReviewStatus } from '../types';
import { FindingPanel } from './FindingPanel';
import { NoteButton } from './NoteButton';
import { CopyButton, Empty, Info, SizeText, VerdictChip } from './parts';
import { ScanProgress, StartScreen } from './Start';
import { useShortcuts } from './useShortcuts';

const SECTIONS: { id: ReviewStatus; label: string; hint: string }[] = [
  { id: 'selected', label: 'Selected for cleanup', hint: 'Goes into your cleanup plan.' },
  { id: 'later', label: 'Review later', hint: 'Set aside: not in the plan.' },
  {
    id: 'ignored',
    label: 'Ignored',
    hint: 'You decided to keep these; they are hidden from suggestions you act on.',
  },
  {
    id: 'protected',
    label: 'Protected by you',
    hint: 'Never part of a selection that contains them.',
  },
];

function ReviewRow({ f, active }: { f: Finding; active: boolean }) {
  const st = statusOf(f.key)!;
  return (
    <li class={`orow ${active ? 'active' : ''} ${openFinding.value === f.key ? 'open' : ''}`}>
      <VerdictChip v={f.verdict} compact />
      <button class="orow-main" onClick={() => (openFinding.value = f.key)}>
        <span class="orow-name">{f.name}</span>
        <span class="orow-path muted">{displayPath(f.path.replace(/#.*$/, ''))}</span>
        <SizeText f={f} bytes={f.reclaimable || f.size} />
      </button>
      <NoteButton k={f.key} name={f.name} />
      <select
        class="mini"
        aria-label={`Status of ${f.name}`}
        value={st}
        onChange={(e) =>
          setStatus([f.key], (e.currentTarget as HTMLSelectElement).value as ReviewStatus)
        }
      >
        <option value="selected">Selected</option>
        <option value="later">Later</option>
        <option value="ignored">Ignored</option>
        <option value="protected">Protected</option>
      </select>
      <button
        class="icon-btn small"
        aria-label={`Remove ${f.name} from review`}
        onClick={() => setStatus([f.key], undefined)}
      >
        <X size={14} />
      </button>
    </li>
  );
}

export function Review() {
  const snap = snapshot.value;
  const [verdict, setVerdict] = useState('safe');
  const [category, setCategory] = useState('');
  const [inactiveOnly, setInactiveOnly] = useState(false);
  const [plan, setPlan] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const inactive = useMemo(
    () =>
      new Set(
        findings.value.filter((f) => f.category === 'inactive-projects').map((f) => f.projectPath),
      ),
    [findings.value],
  );
  const matching = useMemo(
    () =>
      findings.value.filter(
        (f) =>
          !f.derived &&
          !f.nestedIn &&
          f.verdict === verdict &&
          (!category || f.category === category) &&
          (!inactiveOnly || (f.projectPath && inactive.has(f.projectPath))) &&
          !statusOf(f.key),
      ),
    [findings.value, decisions.value, verdict, category, inactiveOnly, inactive],
  );
  const decided = useMemo(
    () => findings.value.filter((f) => statusOf(f.key)),
    [findings.value, decisions.value],
  );
  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    i: () => act('ignored'),
    p: () => act('protected'),
    l: () => act('later'),
    x: () => act('selected'),
    Enter: () => active && (openFinding.value = active),
    Escape: () => (openFinding.value = null),
  });
  function step(d: number) {
    const i = decided.findIndex((f) => f.key === active);
    const n = decided[Math.min(decided.length - 1, Math.max(0, i + d))];
    if (n) {
      setActive(n.key);
      if (openFinding.value) openFinding.value = n.key;
    }
  }
  function act(s: ReviewStatus) {
    if (active) setStatus([active], statusOf(active) === s ? undefined : s);
  }

  if (!snap) return scanning.value ? <ScanProgress /> : <StartScreen />;
  const sel = selection.value;
  const c = counts.value;
  const matchingSize = matching.reduce((s, f) => s + f.reclaimable, 0);

  return (
    <div class={`layout ${openFinding.value ? 'with-panel' : ''}`}>
      <div class="main">
        <section class="review-head">
          <div>
            <div class="hero-label">
              Estimated savings from your selection
              <Info label="How savings are counted">
                Overlapping selections are counted once, and a folder that contains something
                protected is left out. Sizes are logical sizes, not verified disk space.
              </Info>
            </div>
            <div class="hero-num num">{fmtBytes(sel.total)}</div>
            <div class="muted small">
              {c.selected} selected · {c.later} later · {c.ignored} ignored · {c.protected}{' '}
              protected
            </div>
          </div>
          <div class="export-actions">
            <button
              class="btn primary"
              disabled={!sel.counted.length}
              onClick={() => setPlan(true)}
            >
              <Printer size={15} /> Printable checklist
            </button>
            <button
              class="btn"
              disabled={!sel.counted.length}
              onClick={async () => {
                const p = currentPlan();
                if (p) {
                  await navigator.clipboard?.writeText(planToText(p));
                  say('Commands and instructions copied.');
                }
              }}
            >
              <ClipboardCopy size={15} /> Copy commands
            </button>
            <button class="btn" disabled={!sel.counted.length} onClick={() => exportPlan('json')}>
              <Download size={15} /> JSON
            </button>
            <button class="btn" disabled={!sel.counted.length} onClick={() => exportPlan('csv')}>
              <FileText size={15} /> CSV
            </button>
          </div>
        </section>

        {sel.blocked.map((b) => (
          <div class="banner warn" key={b.finding.key}>
            <strong>{b.finding.name}</strong> can’t be part of the plan: it {b.reason}.
          </div>
        ))}
        {sel.warnings.map((w) => (
          <div class="banner" key={w}>
            {w}
          </div>
        ))}

        <section class="bulk" aria-label="Bulk select by rule">
          <strong>Bulk select</strong>
          <label>
            Verdict
            <select
              value={verdict}
              onChange={(e) => setVerdict((e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="safe">Safe to delete</option>
              <option value="probably">Probably safe</option>
            </select>
          </label>
          <label>
            Category
            <select
              value={category}
              onChange={(e) => setCategory((e.currentTarget as HTMLSelectElement).value)}
            >
              <option value="">Any</option>
              {categories
                .filter((x) => !x.computed && x.id !== 'protected')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
            </select>
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={inactiveOnly}
              onChange={(e) => setInactiveOnly((e.currentTarget as HTMLInputElement).checked)}
            />
            Only in projects inactive ≥ {settings.value.inactiveDays} days
          </label>
          <button
            class="btn"
            disabled={!matching.length}
            onClick={() =>
              setStatus(
                matching.map((f) => f.key),
                'selected',
                `${matching.length} ${VERDICT_LABEL[verdict as 'safe']?.toLowerCase()} items selected`,
              )
            }
          >
            <CheckCheck size={15} /> Select {matching.length} matching ({fmtBytes(matchingSize)})
          </button>
        </section>

        {decided.length === 0 && (
          <Empty title="Nothing in your review queue yet">
            Select findings from Opportunities or Findings. The queue only builds a plan; it never
            deletes anything.
          </Empty>
        )}
        {SECTIONS.map((s) => {
          const list = decided.filter((f) => statusOf(f.key) === s.id);
          if (!list.length) return null;
          return (
            <section key={s.id}>
              <h3 class="sec">
                {s.label} <span class="muted">{list.length}</span>
              </h3>
              <p class="muted small">{s.hint}</p>
              <ul class="orows">
                {list.map((f) => (
                  <ReviewRow key={f.key} f={f} active={active === f.key} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <FindingPanel />
      {plan && <PlanDialog onClose={() => setPlan(false)} />}
    </div>
  );
}

function PlanDialog({ onClose }: { onClose: () => void }) {
  const plan = currentPlan();
  if (!plan) return null;
  const groups = new Map<string, typeof plan.items>();
  for (const i of plan.items)
    groups.set(i.categoryLabel, [...(groups.get(i.categoryLabel) ?? []), i]);
  const print = () => {
    document.body.classList.add('printing-plan');
    window.addEventListener('afterprint', () => document.body.classList.remove('printing-plan'), {
      once: true,
    });
    window.print();
  };
  return (
    <div class="plan-dialog" role="dialog" aria-modal="true" aria-label="Cleanup plan">
      <div class="plan-sheet">
        <div class="plan-actions">
          <button class="btn primary" onClick={print}>
            <Printer size={15} /> Print / save as PDF
          </button>
          <button class="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <h1>Cleanup plan{plan.demo ? ' (demo data)' : ''}</h1>
        <p class="muted">
          {plan.root} · generated {fmtDate(Date.parse(plan.generatedAt))} · about{' '}
          <b>{fmtBytes(plan.estimatedReclaimableBytes)}</b> logical size
        </p>
        <p class="small">
          {plan.readOnlyNotice} {plan.sizeNotice}
        </p>
        {[...groups.entries()].map(([label, items]) => (
          <section key={label}>
            <h2>{label}</h2>
            <ul class="checklist">
              {items.map((i) => (
                <li key={i.path}>
                  <span class="box" aria-hidden="true" />
                  <div>
                    <div>
                      <b>{displayPath(i.path.replace(/#.*$/, ''))}</b>{' '}
                      <span class="num">{fmtBytes(i.reclaimableBytes)}</span> · {i.risk} ·{' '}
                      {i.recoverability}
                    </div>
                    <div class="small">
                      How: {i.cleanup} <CopyButton text={i.cleanup} />
                    </div>
                    <div class="small">Recover: {i.recovery}</div>
                    {i.locations && (
                      <div class="small">
                        Copies: {i.locations.map(displayPath).join('  |  ')} (keep one)
                      </div>
                    )}
                    {i.note && <div class="small">Note: {i.note}</div>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
