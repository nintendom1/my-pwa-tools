import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { X, EyeOff, Check, Lock, Clock, ChevronRight } from 'lucide-preact';
import { go, setNote, setStatus } from '../actions';
import { categoryLabel } from '../detect/categories';
import { CONFIDENCE_LABEL, RECOVERABILITY_LABEL } from '../detect/verdict';
import { displayPath, fmtAge, fmtBytes, fmtDate } from '../format';
import { findingMap, findings, noteOf, openFinding, statusOf } from '../state';
import type { Finding, ReviewStatus } from '../types';
import { CopyButton, RiskChip, SizeText, VerdictChip } from './parts';

const ARTIFACT_CATS = new Set(['dependencies', 'build-artifacts', 'virtualenv', 'test-reports']);

function ifRemoved(f: Finding): string {
  if (f.verdict === 'keep') return 'Nothing: this is protected and is never offered for cleanup.';
  switch (f.recoverability) {
    case 'auto':
      return 'Nothing is lost permanently. The app recreates it automatically; the first use afterwards may be a little slower.';
    case 'rebuildable':
      return 'Nothing is lost permanently, but it must be rebuilt before the project works again (see “How to recover”).';
    case 'reinstallable':
    case 'redownloadable':
      return 'It can be fetched again, which needs a network connection and may no longer be available if the source has changed.';
    case 'effort':
      return 'It can be recreated, but only with manual effort. Check the details first.';
    case 'irreplaceable':
      return 'It may not be possible to get this back. Treat removal as permanent.';
    default:
      return 'Unknown: the analyzer cannot tell whether this can be recreated. Treat removal as permanent.';
  }
}

const STATUSES: { id: ReviewStatus; label: string; Icon: typeof Check }[] = [
  { id: 'selected', label: 'Select', Icon: Check },
  { id: 'ignored', label: 'Ignore', Icon: EyeOff },
  { id: 'protected', label: 'Protect', Icon: Lock },
  { id: 'later', label: 'Later', Icon: Clock },
];

/** One collapsible section of the detail panel. */
function Card({
  title,
  hint,
  open,
  children,
}: {
  title: string;
  hint?: string;
  open?: boolean;
  children: ComponentChildren;
}) {
  return (
    <details class="card" open={open}>
      <summary>
        <ChevronRight size={15} aria-hidden="true" />
        <span>{title}</span>
        {hint && <span class="muted small hint">{hint}</span>}
      </summary>
      <div class="card-body">{children}</div>
    </details>
  );
}

/** Right-hand detail panel (a full-height sheet on narrow viewports). */
export function FindingPanel() {
  const key = openFinding.value;
  const f = key ? findingMap.value.get(key) : undefined;
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (f) closeBtn.current?.focus({ preventScroll: true });
  }, [key]);
  useEffect(() => {
    if (!f) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && (openFinding.value = null);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [key]);
  if (!f) return null;
  const status = statusOf(f.key);
  const related =
    f.derived && f.projectPath
      ? findings.value.filter(
          (x) =>
            x.projectPath === f.projectPath &&
            !x.derived &&
            ARTIFACT_CATS.has(x.category) &&
            !x.nestedIn &&
            (x.verdict === 'safe' || x.verdict === 'probably'),
        )
      : [];
  const commands = [f.cleanup, f.recovery].filter(Boolean);
  const location = displayPath(f.path.replace(/#.*$/, ''));
  return (
    <aside class="panel" aria-label={`Details: ${f.name}`}>
      <header>
        <div>
          <h3 title={f.name}>{f.name}</h3>
          <div class="muted small">
            {categoryLabel(f.category)}
            {f.project && f.kind !== 'group' ? ` · ${f.project}` : ''}
          </div>
        </div>
        <button
          ref={closeBtn}
          class="icon-btn"
          aria-label="Close details"
          onClick={() => (openFinding.value = null)}
        >
          <X size={18} />
        </button>
      </header>
      <div class="card summary">
        <div class="summary-size">
          <SizeText f={f} bytes={f.size} />
          <span class="muted small">
            {f.derived ? 'summary, not counted in totals' : `changed ${fmtAge(f.mtime)}`}
          </span>
        </div>
        <div class="chips">
          <VerdictChip v={f.verdict} />
          <RiskChip r={f.risk} />
        </div>
        <div class="segmented decide" role="group" aria-label="Your decision">
          {STATUSES.filter(
            (s) => (f.verdict !== 'keep' && !f.derived) || s.id === 'ignored' || s.id === 'later',
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              class={status === id ? 'on' : ''}
              aria-pressed={status === id}
              onClick={() => setStatus([f.key], status === id ? undefined : id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {related.length > 0 && (
        <div class="card pad">
          <p class="small">
            {related.length} regenerable folder(s) in this project,{' '}
            {fmtBytes(related.reduce((s, x) => s + x.reclaimable, 0))}. Source code and git history
            are never offered.
          </p>
          <button
            class="btn small"
            onClick={() => {
              setStatus(
                related.map((x) => x.key),
                'selected',
                `${related.length} regenerable folders selected`,
              );
              go('review');
            }}
          >
            Select these {related.length} folders
          </button>
        </div>
      )}

      <Card title="If removed" open>
        <p>{ifRemoved(f)}</p>
      </Card>

      <Card title="Why it was detected" hint={`${CONFIDENCE_LABEL[f.confidence]} confidence`}>
        <p>{f.explanation}</p>
        <ul class="evidence">
          {f.evidence.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      </Card>

      <Card title="Clean up and recover" hint="copy-only">
        <p class="muted small">This tool never runs anything.</p>
        {commands.map((c, i) => (
          <div class="cmd" key={i}>
            <span class="cmd-label">{i === 0 ? 'Clean up' : 'Recover'}</span>
            <code>{c}</code>
            <CopyButton text={c} />
          </div>
        ))}
      </Card>

      {f.items && f.items.length > 0 && (
        <Card
          title={f.category === 'duplicates' ? 'Identical copies' : 'Files'}
          hint={String(f.itemCount ?? f.items.length)}
        >
          {f.category === 'duplicates' && <p class="small muted">You choose which one to keep.</p>}
          <ul class="items">
            {f.items.map((it) => (
              <li key={it.path}>
                <span class="path" title={displayPath(it.path)}>
                  {displayPath(it.path)}
                </span>
                <span class="num">{fmtBytes(it.size)}</span>
              </li>
            ))}
            {(f.itemCount ?? 0) > f.items.length && (
              <li class="muted">… and {(f.itemCount ?? 0) - f.items.length} more</li>
            )}
          </ul>
        </Card>
      )}

      <Card title="Location and details">
        <dl class="facts">
          <dt>Location</dt>
          <dd class="path">
            {location} <CopyButton text={location} />
          </dd>
          <dt>Modified</dt>
          <dd>{fmtDate(f.mtime)}</dd>
          <dt>Recoverability</dt>
          <dd>{RECOVERABILITY_LABEL[f.recoverability]}</dd>
          {f.reclaimable > 0 && f.reclaimable !== f.size && (
            <>
              <dt>Reclaimable</dt>
              <dd>{fmtBytes(f.reclaimable)}</dd>
            </>
          )}
        </dl>
      </Card>

      <Card title="Note" hint={noteOf(f.key) ? 'saved' : undefined}>
        <textarea
          class="note"
          rows={3}
          placeholder="Add a private note (stays on this device)"
          value={noteOf(f.key)}
          onBlur={(e) => setNote(f.key, (e.currentTarget as HTMLTextAreaElement).value)}
          key={f.key}
        />
      </Card>
    </aside>
  );
}
