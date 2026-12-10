import { useEffect, useState } from 'preact/hooks';
import { Trash2, FolderOpen } from 'lucide-preact';
import { openScan, removeScan } from '../actions';
import { categoryLabel } from '../detect/categories';
import { compareSnapshots, type Comparison } from '../db/history';
import { loadSnapshot } from '../db/db';
import { displayPath, fmtBytes, fmtCount, fmtDateTime } from '../format';
import { scans, snapshot } from '../state';
import { Empty, Info } from './parts';

export function History() {
  const list = scans.value;
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [err, setErr] = useState('');

  // default: the two most recent scans of the same folder
  useEffect(() => {
    if (!list.length) return;
    const latest = list[0]!;
    const prev = list.find((s) => s.id !== latest.id && s.rootName === latest.rootName);
    setB((cur) => cur ?? latest.id);
    setA((cur) => cur ?? prev?.id ?? null);
  }, [list]);

  useEffect(() => {
    setCmp(null);
    setErr('');
    if (a == null || b == null || a === b) return;
    let dead = false;
    void (async () => {
      try {
        const [x, y] = await Promise.all([loadSnapshot(a), loadSnapshot(b)]);
        if (!dead && x && y) setCmp(compareSnapshots(x, y));
      } catch {
        if (!dead) setErr('Those scans could not be loaded.');
      }
    })();
    return () => {
      dead = true;
    };
  }, [a, b]);

  return (
    <div class="main history">
      <section>
        <h3 class="sec">
          Saved scans <span class="muted">stored only on this device</span>
        </h3>
        {list.length === 0 && (
          <Empty title="No saved scans yet">
            Scans of your own folders are saved here so they can be compared later. Demo data is
            never saved.
          </Empty>
        )}
        <ul class="orows">
          {list.map((s) => (
            <li class={`orow ${snapshot.value?.meta.id === s.id ? 'open' : ''}`} key={s.id}>
              <span class="orow-main static">
                <span class="orow-name">{s.rootName}</span>
                <span class="orow-path muted">
                  {fmtDateTime(s.finishedAt)} · {fmtCount(s.files)} files · {s.status}
                </span>
                <span class="num">{fmtBytes(s.bytes)}</span>
              </span>
              <button class="btn small" onClick={() => void openScan(s.id)}>
                <FolderOpen size={13} /> Open
              </button>
              <button
                class="icon-btn small"
                aria-label={`Delete scan of ${s.rootName} from ${fmtDateTime(s.finishedAt)}`}
                onClick={() => void removeScan(s.id)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {list.length >= 2 && (
        <section>
          <h3 class="sec">Compare scans</h3>
          <div class="bulk">
            <label>
              From
              <select
                value={a ?? ''}
                onChange={(e) => setA(Number((e.currentTarget as HTMLSelectElement).value))}
              >
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rootName} · {fmtDateTime(s.finishedAt)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              To
              <select
                value={b ?? ''}
                onChange={(e) => setB(Number((e.currentTarget as HTMLSelectElement).value))}
              >
                {list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rootName} · {fmtDateTime(s.finishedAt)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {err && <div class="banner warn">{err}</div>}
          {cmp && <Result c={cmp} />}
        </section>
      )}
    </div>
  );
}

function Result({ c }: { c: Comparison }) {
  const sign = c.bytesDelta >= 0 ? '+' : '−';
  return (
    <div class="compare">
      {!c.sameRoot && (
        <div class="banner warn">
          These scans are of different folders, so the comparison may not be meaningful.
        </div>
      )}
      <p class="cmp-head">
        Scanned logical size <b class="num">{fmtBytes(c.before.bytes)}</b> →{' '}
        <b class="num">{fmtBytes(c.after.bytes)}</b> ({sign}
        {fmtBytes(Math.abs(c.bytesDelta))})
        <Info label="About observed reductions">
          A smaller scanned size means files shrank or disappeared from the scanned folders. It is{' '}
          <em>not</em> verified physical disk space reclaimed: the Recycle Bin, snapshots and hard
          links can all change that.
        </Info>
      </p>
      {c.observedReduction > 0 && (
        <p class="muted small">
          Observed reduction in scanned logical size: {fmtBytes(c.observedReduction)} (not verified
          disk reclamation).
        </p>
      )}
      <div class="cmp-grid">
        <Block
          title="Growing folders"
          rows={c.growing.map((d) => [displayPath(d.path), `+${fmtBytes(d.delta)}`])}
        />
        <Block
          title="Shrinking folders"
          rows={c.shrinking.map((d) => [displayPath(d.path), `−${fmtBytes(-d.delta)}`])}
        />
        <Block
          title={`New files (${fmtCount(c.newFiles.count)}, ${fmtBytes(c.newFiles.bytes)})`}
          rows={c.newFiles.top.map((f) => [displayPath(f.path), fmtBytes(f.size)])}
        />
        <Block
          title={`Removed files (${fmtCount(c.removedFiles.count)}, ${fmtBytes(c.removedFiles.bytes)})`}
          rows={c.removedFiles.top.map((f) => [displayPath(f.path), fmtBytes(f.size)])}
        />
        <Block
          title="New opportunities"
          rows={c.newFindings.map((f) => [
            `${categoryLabel(f.category)}: ${displayPath(f.path.replace(/#.*$/, ''))}`,
            fmtBytes(f.reclaimable || f.size),
          ])}
        />
        <Block
          title="No longer found"
          rows={c.resolvedFindings.map((f) => [
            `${categoryLabel(f.category)}: ${displayPath(f.path.replace(/#.*$/, ''))}`,
            fmtBytes(f.reclaimable || f.size),
          ])}
        />
      </div>
      <p class="muted small">{c.note}</p>
    </div>
  );
}

function Block({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <section class="cmp-block">
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <p class="muted small">None</p>
      ) : (
        <ul>
          {rows.map(([l, v], i) => (
            <li key={i}>
              <span class="trunc" title={l}>
                {l}
              </span>
              <span class="num">{v}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
