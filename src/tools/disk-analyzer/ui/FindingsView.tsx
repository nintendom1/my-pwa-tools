import { useMemo, useRef, useState } from 'preact/hooks';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Keyboard, Search } from 'lucide-preact';
import { setStatus } from '../actions';
import { categories, categoryLabel } from '../detect/categories';
import { RECOVERABILITY_LABEL, RISK_LABEL, VERDICT_LABEL } from '../detect/verdict';
import { displayPath, fmtBytes, fmtDate } from '../format';
import {
  filters,
  findings,
  openFinding,
  scanning,
  snapshot,
  statusOf,
  type FindingFilters,
} from '../state';
import type { Finding, FindingItem } from '../types';
import { FindingPanel } from './FindingPanel';
import { NoteButton } from './NoteButton';
import { ConfChip, Empty, Info, RiskChip, SizeText, VerdictChip } from './parts';
import { ScanProgress, StartScreen } from './Start';
import { useShortcuts } from './useShortcuts';
import { useVirtual } from './virtual';

const ROW = 34;
const CONF_ORDER = { high: 3, medium: 2, low: 1 } as const;
const RISK_ORDER = { protected: 0, low: 1, conditional: 2, manual: 3, high: 4 } as const;

type Item =
  | { t: 'group'; id: string; label: string; count: number; size: number }
  | { t: 'row'; f: Finding }
  | { t: 'sub'; f: Finding; it: FindingItem };

function applyFilters(all: Finding[], q: FindingFilters): Finding[] {
  const needle = q.q.trim().toLowerCase();
  let out = all.filter((f) => !f.nestedIn);
  if (q.category) out = out.filter((f) => f.category === q.category);
  if (q.verdict) out = out.filter((f) => f.verdict === q.verdict);
  if (q.risk) out = out.filter((f) => f.risk === q.risk);
  if (needle)
    out = out.filter((f) =>
      `${f.name} ${f.path} ${f.project ?? ''} ${f.ecosystem ?? ''} ${categoryLabel(f.category)}`
        .toLowerCase()
        .includes(needle),
    );
  const dir = q.desc ? -1 : 1;
  const key = (f: Finding): number | string =>
    q.sort === 'name'
      ? f.name.toLowerCase()
      : q.sort === 'size'
        ? f.size
        : q.sort === 'mtime'
          ? f.mtime
          : q.sort === 'risk'
            ? RISK_ORDER[f.risk]
            : q.sort === 'confidence'
              ? CONF_ORDER[f.confidence]
              : f.reclaimable || (f.verdict === 'call' ? f.size : 0);
  return out.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
}

function buildItems(
  list: Finding[],
  group: FindingFilters['group'],
  expanded: Set<string>,
): Item[] {
  const push = (acc: Item[], f: Finding) => {
    acc.push({ t: 'row', f });
    if (expanded.has(f.key) && f.items)
      for (const it of f.items.slice(0, 50)) acc.push({ t: 'sub', f, it });
  };
  const out: Item[] = [];
  if (group === 'none') {
    for (const f of list) push(out, f);
    return out;
  }
  const keyOf = (f: Finding) =>
    group === 'category'
      ? f.category
      : group === 'project'
        ? (f.project ?? '(no project)')
        : f.verdict;
  const labelOf = (id: string) =>
    group === 'category'
      ? categoryLabel(id)
      : group === 'verdict'
        ? VERDICT_LABEL[id as keyof typeof VERDICT_LABEL]
        : id;
  const groups = new Map<string, Finding[]>();
  for (const f of list) groups.set(keyOf(f), [...(groups.get(keyOf(f)) ?? []), f]);
  const ordered = [...groups.entries()].sort(
    (a, b) => b[1].reduce((s, f) => s + f.size, 0) - a[1].reduce((s, f) => s + f.size, 0),
  );
  for (const [id, fs] of ordered) {
    out.push({
      t: 'group',
      id,
      label: labelOf(id),
      count: fs.length,
      size: fs.reduce((s, f) => s + (f.derived ? 0 : f.size), 0),
    });
    for (const f of fs) push(out, f);
  }
  return out;
}

const COLUMNS: {
  id: FindingFilters['sort'] | 'category' | 'location' | 'recov';
  label: string;
  sort?: FindingFilters['sort'];
}[] = [
  { id: 'name', label: 'Name', sort: 'name' },
  { id: 'category', label: 'Category' },
  { id: 'location', label: 'Location · project' },
  { id: 'reclaimable', label: 'Size', sort: 'reclaimable' },
  { id: 'mtime', label: 'Modified', sort: 'mtime' },
  { id: 'risk', label: 'Risk', sort: 'risk' },
  { id: 'confidence', label: 'Confidence', sort: 'confidence' },
  { id: 'recov', label: 'Recoverability' },
];

export function FindingsView() {
  const snap = snapshot.value;
  const search = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [help, setHelp] = useState(false);
  const q = filters.value;
  const list = useMemo(() => applyFilters(findings.value, q), [findings.value, q]);
  const items = useMemo(() => buildItems(list, q.group, expanded), [list, q.group, expanded]);
  const v = useVirtual(items.length, ROW);
  const rowKeys = items.flatMap((it, i) => (it.t === 'row' ? [{ key: it.f.key, i }] : []));

  const set = (patch: Partial<FindingFilters>) => (filters.value = { ...q, ...patch });
  const move = (d: number) => {
    const at = Math.max(
      0,
      rowKeys.findIndex((r) => r.key === active),
    );
    const next = rowKeys[Math.min(rowKeys.length - 1, Math.max(0, active ? at + d : 0))];
    if (!next) return;
    setActive(next.key);
    v.scrollTo(next.i);
    if (openFinding.value) openFinding.value = next.key;
  };
  const act = (fn: (f: Finding) => void) => () => {
    const f = list.find((x) => x.key === active);
    if (f) fn(f);
  };
  const flip = (s: 'selected' | 'ignored' | 'protected' | 'later') =>
    act(
      (f) =>
        f.verdict !== 'keep' &&
        !f.derived &&
        setStatus([f.key], statusOf(f.key) === s ? undefined : s),
    );
  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    ArrowDown: (e) => (e.preventDefault(), move(1)),
    ArrowUp: (e) => (e.preventDefault(), move(-1)),
    x: flip('selected'),
    i: flip('ignored'),
    p: flip('protected'),
    l: flip('later'),
    n: act((f) => {
      openFinding.value = f.key;
      window.setTimeout(() => {
        const note = document.querySelector<HTMLTextAreaElement>('.panel textarea.note');
        note?.closest('details')?.setAttribute('open', '');
        note?.focus();
      }, 30);
    }),
    Enter: act((f) => (openFinding.value = f.key)),
    Escape: () => (openFinding.value = null),
    '/': (e) => (e.preventDefault(), search.current?.focus()),
    '?': () => setHelp((h) => !h),
  });

  if (!snap) return scanning.value ? <ScanProgress /> : <StartScreen />;
  const sortBy = (id?: FindingFilters['sort']) =>
    id && set({ sort: id, desc: q.sort === id ? !q.desc : id !== 'name' });

  return (
    <div class={`layout ${openFinding.value ? 'with-panel' : ''}`}>
      <div class="main findings">
        <div class="filterbar" role="search">
          <label class="search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={search}
              type="search"
              placeholder="Search name, path, project… ( / )"
              value={q.q}
              onInput={(e) => set({ q: (e.currentTarget as HTMLInputElement).value })}
            />
          </label>
          <select
            aria-label="Category"
            value={q.category}
            onChange={(e) => set({ category: (e.currentTarget as HTMLSelectElement).value })}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Verdict"
            value={q.verdict}
            onChange={(e) => set({ verdict: (e.currentTarget as HTMLSelectElement).value })}
          >
            <option value="">Any verdict</option>
            {Object.entries(VERDICT_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select
            aria-label="Risk"
            value={q.risk}
            onChange={(e) => set({ risk: (e.currentTarget as HTMLSelectElement).value })}
          >
            <option value="">Any risk</option>
            {Object.entries(RISK_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select
            aria-label="Group by"
            value={q.group}
            onChange={(e) =>
              set({
                group: (e.currentTarget as HTMLSelectElement).value as FindingFilters['group'],
              })
            }
          >
            <option value="none">No grouping</option>
            <option value="category">Group: category</option>
            <option value="project">Group: project</option>
            <option value="verdict">Group: verdict</option>
          </select>
          <button
            class="icon-btn"
            aria-label="Keyboard shortcuts"
            aria-pressed={help}
            onClick={() => setHelp(!help)}
          >
            <Keyboard size={18} />
          </button>
        </div>
        {help && (
          <div class="shortcuts" role="note">
            <b>j/k</b> or <b>↑/↓</b> move · <b>x</b> select · <b>i</b> ignore · <b>p</b> protect ·{' '}
            <b>l</b> later · <b>n</b> note · <b>Enter</b> details · <b>/</b> search · <b>Esc</b>{' '}
            close
          </div>
        )}
        <div class="thead" role="row">
          <span class="c-check" />
          {COLUMNS.map((c) => (
            <button
              key={c.id}
              class={`th th-${c.id}`}
              disabled={!c.sort}
              onClick={() => sortBy(c.sort)}
              aria-sort={
                c.sort && q.sort === c.sort ? (q.desc ? 'descending' : 'ascending') : undefined
              }
            >
              {c.label}
              {c.sort &&
                q.sort === c.sort &&
                (q.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
            </button>
          ))}
          <span class="c-note" />
        </div>
        <div
          class="tscroll"
          ref={v.ref}
          onScroll={v.onScroll}
          data-gesture="capture"
          role="table"
          aria-rowcount={items.length}
        >
          <div style={{ paddingTop: `${v.padTop}px`, paddingBottom: `${v.padBottom}px` }}>
            {items.slice(v.start, v.end).map((it) => {
              if (it.t === 'group')
                return (
                  <div class="trow grouprow" key={`g-${it.id}`}>
                    <strong>{it.label}</strong>
                    <span class="muted">
                      {it.count} · {fmtBytes(it.size)}
                    </span>
                  </div>
                );
              if (it.t === 'sub')
                return (
                  <div class="trow subrow" key={`${it.f.key}-${it.it.path}`}>
                    <span class="c-check" />
                    <span class="path sub-path" title={displayPath(it.it.path)}>
                      {displayPath(it.it.path)}
                    </span>
                    <span class="num sub-size">{fmtBytes(it.it.size)}</span>
                  </div>
                );
              const f = it.f;
              const st = statusOf(f.key);
              const has = !!f.items?.length;
              return (
                <div
                  key={f.key}
                  role="row"
                  aria-selected={active === f.key}
                  class={`trow ${active === f.key ? 'active' : ''} ${openFinding.value === f.key ? 'open' : ''} s-${st ?? 'none'}`}
                  onClick={() => {
                    setActive(f.key);
                    openFinding.value = f.key;
                  }}
                >
                  <span class="c-check" onClick={(e) => e.stopPropagation()}>
                    {f.verdict !== 'keep' && !f.derived && (
                      <input
                        type="checkbox"
                        aria-label={`Select ${f.name}`}
                        checked={st === 'selected'}
                        onChange={() =>
                          setStatus([f.key], st === 'selected' ? undefined : 'selected')
                        }
                      />
                    )}
                  </span>
                  <span class="td td-name">
                    {has ? (
                      <button
                        class="icon-btn small"
                        aria-label={expanded.has(f.key) ? 'Collapse' : 'Expand'}
                        aria-expanded={expanded.has(f.key)}
                        onClick={(e) => {
                          e.stopPropagation();
                          const n = new Set(expanded);
                          if (!n.delete(f.key)) n.add(f.key);
                          setExpanded(n);
                        }}
                      >
                        {expanded.has(f.key) ? (
                          <ChevronDown size={14} />
                        ) : (
                          <ChevronRight size={14} />
                        )}
                      </button>
                    ) : (
                      <span class="check-spacer" />
                    )}
                    <VerdictChip v={f.verdict} compact />
                    <span class="trunc" title={f.name}>
                      {f.name}
                    </span>
                  </span>
                  <span class="td td-category trunc">{categoryLabel(f.category)}</span>
                  <span class="td td-location trunc muted" title={displayPath(f.path)}>
                    {f.project ? `${f.project} · ` : ''}
                    {displayPath(f.path.replace(/#.*$/, ''))}
                  </span>
                  <span class="td td-reclaimable">
                    <SizeText f={f} bytes={f.derived ? f.size : f.reclaimable || f.size} />
                  </span>
                  <span class="td td-mtime muted">{fmtDate(f.mtime)}</span>
                  <span class="td td-risk">
                    <RiskChip r={f.risk} />
                  </span>
                  <span class="td td-confidence">
                    <ConfChip c={f.confidence} />
                  </span>
                  <span class="td td-recov trunc muted">
                    {RECOVERABILITY_LABEL[f.recoverability]}
                  </span>
                  <span class="c-note">
                    <NoteButton k={f.key} name={f.name} />
                  </span>
                </div>
              );
            })}
          </div>
          {items.length === 0 && <Empty title="No findings match">Try clearing a filter.</Empty>}
        </div>
        <div class="tfoot muted small">
          {list.length} finding{list.length === 1 ? '' : 's'}
          <Info label="About sizes">
            Findings nested inside another finding are hidden here so nothing is counted twice.
            Sizes are logical file sizes.
          </Info>
        </div>
      </div>
      <FindingPanel />
    </div>
  );
}
