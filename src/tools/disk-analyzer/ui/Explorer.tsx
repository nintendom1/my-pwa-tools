import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ChevronDown, ChevronRight, ChevronsRight } from 'lucide-preact';
import { categoryLabel } from '../detect/categories';
import { displayPath, fmtBytes, fmtCount } from '../format';
import { findings, openFinding, scanning, snapshot } from '../state';
import type { Finding, Verdict } from '../types';
import { FindingPanel } from './FindingPanel';
import { buildLight, type LNode } from './lightTree';
import { Empty, Info, VerdictChip } from './parts';
import { ScanProgress, StartScreen } from './Start';

type ColorBy = 'risk' | 'category' | 'type';
const TYPE_GROUPS: Record<string, string[]> = {
  Video: ['.mp4', '.mkv', '.mov', '.avi', '.webm', '.dvcc', '.mxf'],
  Images: ['.png', '.jpg', '.jpeg', '.gif', '.heic', '.webp', '.bmp', '.psd'],
  Archives: ['.zip', '.7z', '.rar', '.iso', '.img', '.bin', '.pak'],
  Code: ['.ts', '.tsx', '.js', '.rs', '.py', '.cs', '.json', '.rlib', '.exe', '.dll'],
  Models: ['.gguf', '.safetensors', '.onnx', '.ckpt', '.pt', '.pth'],
};
const typeOf = (name: string) => {
  const e = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  return Object.entries(TYPE_GROUPS).find(([, l]) => l.includes(e))?.[0] ?? 'Other';
};
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function cssVar(el: Element, name: string, fallback: string) {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export function Explorer() {
  const snap = snapshot.value;
  const light = useMemo(() => (snap ? buildLight(snap) : null), [snap]);
  const [cwd, setCwd] = useState<string | null>(null);
  const [colorBy, setColorBy] = useState<ColorBy>('risk');
  const [chartErr, setChartErr] = useState(false);
  const [listTab, setListTab] = useState<'files' | 'folders' | 'ext' | 'cat'>('files');
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{
    setOption: (o: unknown, n?: boolean) => void;
    resize: () => void;
    dispose: () => void;
    on: (e: string, f: (p: { data?: { path?: string } }) => void) => void;
  } | null>(null);

  const rootPath = light?.root?.path ?? null;
  const here = (cwd && light?.byPath.get(cwd)) || light?.root || null;

  // verdict lookups: exact matches are solid, folders that merely contain findings are tinted
  const marks = useMemo(() => {
    const exact = new Map<string, Finding>();
    const contains = new Map<string, Map<Verdict, number>>();
    for (const f of findings.value) {
      if (f.nestedIn || f.derived) continue;
      const p = f.path.replace(/#.*$/, '');
      if (f.kind !== 'group') exact.set(p, f);
      let a = p;
      while (a.includes('/')) {
        a = a.slice(0, a.lastIndexOf('/'));
        const m = contains.get(a) ?? new Map<Verdict, number>();
        m.set(f.verdict, (m.get(f.verdict) ?? 0) + f.size);
        contains.set(a, m);
      }
    }
    return { exact, contains };
  }, [findings.value]);

  const data = useMemo(() => {
    if (!here) return [];
    const kids = here.children.slice(0, 70);
    const rest = here.children.slice(70).reduce((s, c) => s + c.size, 0);
    const d = kids
      .filter((k) => k.size > 0)
      .map((k) => ({
        name: k.name + (k.loop ? ' ↺' : ''),
        value: k.size,
        path: k.path,
        dir: k.dir,
      }));
    if (here.other > 0)
      d.push({
        name: 'smaller files',
        value: here.other,
        path: '',
        dir: false,
      });
    if (rest > 0)
      d.push({
        name: `${here.children.length - 70} more`,
        value: rest,
        path: '',
        dir: false,
      });
    return d;
  }, [here]);

  useEffect(() => {
    const el = host.current;
    if (!el || !data.length) return;
    let ro: ResizeObserver | undefined;
    let dead = false;
    void (async () => {
      const core = await import('./chart');
      if (dead) return;
      if (!chartRef.current) {
        const c = core.init(el, undefined, { renderer: 'canvas' });
        c.on('click', (p: unknown) => {
          const path = (p as { data?: { path?: string } }).data?.path;
          if (!path || !light) return;
          const n = light.byPath.get(path);
          if (!n) return;
          if (n.dir && n.children.length) setCwd(path);
          else {
            const f = findings.value.find(
              (x) => x.path === path || x.items?.some((i) => i.path === path),
            );
            if (f) openFinding.value = f.key;
          }
        });
        chartRef.current = c as unknown as NonNullable<typeof chartRef.current>;
        ro = new ResizeObserver(() => chartRef.current?.resize());
        ro.observe(el);
      }
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const neutral = cssVar(el, '--tm-neutral', '#8a93a3');
      const fg = cssVar(el, '--tm-label', '#ffffff');
      const colorRaw = (n: LNode | null): { color: string; opacity: number } => {
        if (!n) return { color: neutral, opacity: 0.55 };
        if (colorBy === 'type')
          return n.dir
            ? { color: neutral, opacity: 0.78 }
            : { color: `hsl(${hue(typeOf(n.name))} 55% 45%)`, opacity: 0.95 };
        if (colorBy === 'category') {
          const f = marks.exact.get(n.path);
          return f
            ? { color: `hsl(${hue(f.category)} 60% 42%)`, opacity: 1.0 }
            : { color: neutral, opacity: 0.78 };
        }
        const f = marks.exact.get(n.path);
        if (f) return { color: cssVar(el, `--v-${f.verdict}`, neutral), opacity: 1.0 };
        const c = marks.contains.get(n.path);
        if (c) {
          const dom = [...c.entries()].sort((a, b) => b[1] - a[1])[0]![0];
          return { color: cssVar(el, `--v-${dom}`, neutral), opacity: 0.8 };
        }
        return { color: neutral, opacity: 0.8 };
      };
      const colorFor = (n: LNode | null) => {
        const { color, opacity } = colorRaw(n);
        const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
        if (hex) {
          const v = parseInt(hex, 16);
          return { color: `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${opacity})` };
        }
        return { color: color.replace(/^hsl\((.*)\)$/, `hsla($1, ${opacity})`) };
      };
      chartRef.current.setOption(
        {
          animation: !reduced,
          animationDurationUpdate: 250,
          tooltip: {
            confine: true,
            formatter: (p: { data: { name: string; value: number; path: string } }) => {
              const n = light?.byPath.get(p.data.path);
              const f = n && marks.exact.get(n.path);
              const pct = here && here.size ? ((p.data.value / here.size) * 100).toFixed(1) : '0';
              return `<b>${p.data.name}</b><br/>${fmtBytes(p.data.value)} · ${pct}%${n?.dir ? `<br/>${fmtCount(n.count)} files` : ''}${n?.uncertain ? '<br/>≈ approximate size' : ''}${f ? `<br/>${f.verdict === 'keep' ? 'Protected' : categoryLabel(f.category)}` : ''}`;
            },
          },
          series: [
            {
              type: 'treemap',
              roam: false,
              nodeClick: false,
              breadcrumb: { show: false },
              width: '100%',
              height: '100%',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              squareRatio: 1.2,
              itemStyle: {
                borderColor: cssVar(el, '--tm-border', '#1b1e22'),
                borderWidth: 2,
                gapWidth: 1,
              },
              label: {
                show: true,
                color: fg,
                fontSize: 12,
                textShadowColor: 'rgba(0,0,0,0.55)',
                textShadowBlur: 3,
                overflow: 'truncate',
                formatter: (p: { data: { name: string; value: number } }) =>
                  `${p.data.name}\n${fmtBytes(p.data.value)}`,
              },
              data: data.map((d) => ({
                ...d,
                itemStyle: colorFor(light?.byPath.get(d.path) ?? null),
              })),
            },
          ],
        },
        true,
      );
    })().catch(() => !dead && setChartErr(true));
    return () => {
      dead = true;
      ro?.disconnect();
    };
  }, [data, colorBy, marks]);
  useEffect(
    () => () => {
      chartRef.current?.dispose();
      chartRef.current = null;
    },
    [],
  );

  if (!snap) return scanning.value ? <ScanProgress /> : <StartScreen />;
  if (!light?.root || !here)
    return <Empty title="Nothing to explore">This report has no folder data.</Empty>;

  const crumbs: LNode[] = [];
  for (let n: LNode | null = here; n; n = n.parent) crumbs.unshift(n);
  const exactHere = marks.exact.get(here.path);

  return (
    <div class={`layout ${openFinding.value ? 'with-panel' : ''}`}>
      <div class="main explorer">
        <div class="ex-bar">
          <nav class="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={c.path}>
                {i > 0 && <ChevronRight size={12} aria-hidden="true" />}
                <button
                  class="crumb"
                  aria-current={c === here ? 'location' : undefined}
                  onClick={() => setCwd(c.path)}
                >
                  {c.name}
                </button>
              </span>
            ))}
          </nav>
          <label class="inline-select">
            Colour
            <select
              value={colorBy}
              onChange={(e) => setColorBy((e.currentTarget as HTMLSelectElement).value as ColorBy)}
            >
              <option value="risk">by risk</option>
              <option value="category">by category</option>
              <option value="type">by file type</option>
            </select>
          </label>
        </div>
        <div class="ex-meta muted small">
          <span class="num">{fmtBytes(here.size)}</span> · {fmtCount(here.count)} files
          {here.uncertain && (
            <span title="Links or unreadable folders make this approximate"> · ≈ approximate</span>
          )}
          {exactHere && (
            <>
              {' '}
              · <VerdictChip v={exactHere.verdict} />{' '}
              <button class="link" onClick={() => (openFinding.value = exactHere.key)}>
                details
              </button>
            </>
          )}
          {here.parent && (
            <button class="link" onClick={() => setCwd(here.parent!.path)}>
              ↑ up one level
            </button>
          )}
          <Info label="About the treemap">
            Click a block to open that folder, or a file to see what was found. Sizes are logical
            sizes seen by the browser. A ↺ marks a link back into a parent folder that was not
            followed.
          </Info>
        </div>
        <div class="ex-grid">
          <div class="tree" role="tree" aria-label="Folders">
            <TreeNode
              node={light.root}
              depth={0}
              cwd={here.path}
              open={(p) => setCwd(p)}
              marks={marks.exact}
            />
          </div>
          <div class="chart-wrap" data-gesture="capture">
            {chartErr ? (
              <Empty title="The treemap could not be drawn">
                Use the folder tree and the lists below instead.
              </Empty>
            ) : data.length ? (
              <div
                class="chart"
                ref={host}
                role="img"
                aria-label={`Treemap of ${here.name}: ${data
                  .slice(0, 5)
                  .map((d) => `${d.name} ${fmtBytes(d.value)}`)
                  .join(', ')}`}
              />
            ) : (
              <Empty title="This folder is empty" />
            )}
          </div>
        </div>
        <Lists
          rootPath={rootPath!}
          tab={listTab}
          setTab={setListTab}
          onOpen={(p) => {
            const n = light.byPath.get(p);
            if (n?.dir) setCwd(p);
            else if (n?.parent) setCwd(n.parent.path);
          }}
        />
      </div>
      <FindingPanel />
    </div>
  );
}

function TreeNode({
  node,
  depth,
  cwd,
  open,
  marks,
}: {
  node: LNode;
  depth: number;
  cwd: string;
  open: (p: string) => void;
  marks: Map<string, Finding>;
}) {
  const onPath = cwd === node.path || cwd.startsWith(`${node.path}/`);
  const [expanded, setExpanded] = useState(depth === 0 || onPath);
  const kids = node.children.filter((c) => c.dir);
  const f = marks.get(node.path);
  return (
    <div
      role="treeitem"
      aria-expanded={kids.length ? expanded : undefined}
      aria-selected={cwd === node.path}
    >
      <div
        class={`tnode ${cwd === node.path ? 'cur' : ''}`}
        style={{ paddingLeft: `${depth * 12}px` }}
      >
        {kids.length ? (
          <button
            class="icon-btn small"
            aria-label={expanded ? 'Collapse' : 'Expand'}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded || onPath ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : (
          <span class="check-spacer" />
        )}
        <button class="tname" onClick={() => open(node.path)} title={displayPath(node.path)}>
          <span class="trunc">
            {node.name}
            {node.loop ? ' ↺' : ''}
          </span>
          {f && <i class={`dot v-${f.verdict}`} title={f.verdict} />}
        </button>
        <span class="num muted">
          {node.uncertain ? '≈ ' : ''}
          {fmtBytes(node.size)}
        </span>
      </div>
      {(expanded || onPath) &&
        kids
          .slice(0, 40)
          .map((c) => (
            <TreeNode key={c.path} node={c} depth={depth + 1} cwd={cwd} open={open} marks={marks} />
          ))}
      {(expanded || onPath) && kids.length > 40 && (
        <div class="muted small" style={{ paddingLeft: `${(depth + 1) * 12 + 22}px` }}>
          … {kids.length - 40} more
        </div>
      )}
    </div>
  );
}

function Lists({
  tab,
  setTab,
  onOpen,
}: {
  rootPath: string;
  tab: 'files' | 'folders' | 'ext' | 'cat';
  setTab: (t: 'files' | 'folders' | 'ext' | 'cat') => void;
  onOpen: (p: string) => void;
}) {
  const snap = snapshot.value!;
  const rows = useMemo(() => {
    if (tab === 'files')
      return [...snap.files]
        .sort((a, b) => b.s - a.s)
        .slice(0, 25)
        .map((f) => ({ k: f.p, label: displayPath(f.p), size: f.s, path: f.p }));
    if (tab === 'folders') {
      const root = snap.dirs.reduce(
        (m, d) => (d.p.length < m.length ? d.p : m),
        snap.dirs[0]?.p ?? '',
      );
      return [...snap.dirs]
        .filter((d) => d.p !== root && !d.l)
        .sort((a, b) => b.s - a.s)
        .slice(0, 25)
        .map((d) => ({ k: d.p, label: displayPath(d.p), size: d.s, path: d.p }));
    }
    if (tab === 'ext')
      return snap.exts
        .slice(0, 25)
        .map((e) => ({ k: e.e, label: `${e.e}  ·  ${fmtCount(e.n)} files`, size: e.s, path: '' }));
    const by = new Map<string, number>();
    for (const f of snap.findings)
      if (!f.nestedIn && !f.derived) by.set(f.category, (by.get(f.category) ?? 0) + f.size);
    return [...by.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([c, s]) => ({ k: c, label: categoryLabel(c), size: s, path: '' }));
  }, [snap, tab]);
  const max = rows[0]?.size || 1;
  return (
    <section class="lists">
      <div class="segmented" role="tablist" aria-label="Storage breakdown">
        {(
          [
            ['files', 'Largest files'],
            ['folders', 'Largest folders'],
            ['ext', 'By extension'],
            ['cat', 'By category'],
          ] as const
        ).map(([id, l]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            class={tab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            {l}
          </button>
        ))}
      </div>
      <ul class="bars">
        {rows.map((r) => (
          <li key={r.k}>
            <button
              class="barrow"
              disabled={!r.path}
              onClick={() => r.path && onOpen(r.path)}
              title={r.label}
            >
              <span class="bar-fill" style={{ width: `${Math.max(2, (r.size / max) * 100)}%` }} />
              <span class="bar-label trunc">{r.label}</span>
              <span class="num">{fmtBytes(r.size)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tab === 'files' && (
        <p class="muted small">
          <ChevronsRight size={12} /> Files of 256 KB or more are listed individually; smaller files
          count toward their folder.
        </p>
      )}
    </section>
  );
}
