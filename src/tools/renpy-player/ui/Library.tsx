import { useEffect, useRef, useState } from 'preact/hooks';
import { PINNED_VERSION } from '../import/detect';
import { hueFromId, initials } from '../import/cover';
import { estimateStorage } from '../../../shell/offline/probes';
import { loadCover } from '../store';
import type { GameRecord } from '../types';
import { displayName, SORTS, sortGames, type SortKey, type ViewPrefs } from './sort';

export function formatSize(bytes: number): string {
  return bytes >= 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

function formatPlayed(g: GameRecord): string {
  const parts: string[] = [];
  if (g.lastPlayedAt) parts.push(`Played ${new Date(g.lastPlayedAt).toLocaleDateString()}`);
  const min = Math.round((g.playMs ?? 0) / 60000);
  if (min >= 1) parts.push(min >= 60 ? `${(min / 60).toFixed(1)} h` : `${min} min`);
  return parts.length ? parts.join(' · ') : 'Not played yet';
}

/** The cover image, or a tile with initials on a colour derived from the id. */
export function Cover({ game, rev }: { game: GameRecord; rev: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!game.hasCover) return setUrl(null);
    let gone = false;
    let u: string | null = null;
    void loadCover(game.id)
      .then((b) => {
        if (gone || !b) return;
        u = URL.createObjectURL(b);
        setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [game.id, game.hasCover, rev]);
  return url ? (
    <img class="rp-cover" src={url} alt="" loading="lazy" decoding="async" />
  ) : (
    <div
      class="rp-cover rp-tile"
      style={{ background: `hsl(${hueFromId(game.id)} 45% 38%)` }}
      aria-hidden="true"
    >
      {initials(displayName(game))}
    </div>
  );
}

interface Props {
  games: GameRecord[];
  busy: { fraction: number; label: string } | null;
  error: string | null;
  notice?: string | null;
  prefs: ViewPrefs;
  coverRev: Record<string, number>;
  onPrefs: (p: Partial<ViewPrefs>) => void;
  onPick: (files: File[]) => void;
  results?: { name: string; status: string; message: string }[];
  onPlay: (g: GameRecord) => void;
  onDelete: (g: GameRecord) => void;
  onRename: (g: GameRecord, title: string) => void | Promise<void>;
  onCover: (g: GameRecord, file: File | null) => void | Promise<void>;
  saveSizes: Record<string, number>;
  onBackup: (g: GameRecord) => void | Promise<void>;
  onRestore: (g: GameRecord, file: File) => void | Promise<void>;
  /** The game whose last session has a stored log. */
  logFor?: string;
  onCopyLog: (g: GameRecord) => void;
}

export function Library({
  games,
  busy,
  error,
  notice,
  prefs,
  coverRev,
  onPrefs,
  onPick,
  results = [],
  onPlay,
  onDelete,
  onRename,
  onCover,
  saveSizes,
  onBackup,
  onRestore,
  logFor,
  onCopyLog,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const coverFor = useRef<GameRecord | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const restoreFor = useRef<GameRecord | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    void estimateStorage().then(setEst);
  }, [games, busy]);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  // Escape or a click elsewhere closes the card menu.
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape' && e.key !== 'Tab') return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          // Hand focus back to the button that opened the menu.
          document.querySelector<HTMLElement>(`[data-menu-for="${menu}"]`)?.focus();
        }
        setMenu(null);
      } else if (!(e.target as Element).closest('.rp-menu-wrap')) setMenu(null);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [menu]);

  const sorted = sortGames(games, prefs.sort);
  const [dragging, setDragging] = useState(false);
  // Every dropped file goes to the import: anything that is not a zip ends in a readable result line.
  const dropped = (dt: DataTransfer | null) => [...(dt?.files ?? [])].slice(0, 50);
  return (
    <div
      class={`rp-lib${dragging ? ' rp-drop' : ''}`}
      onDragOver={(e) => {
        if (busy || !e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (busy) return;
        const fs = dropped(e.dataTransfer);
        if (fs.length) onPick(fs);
      }}
    >
      <div class="rp-row">
        <input
          ref={input}
          class="rp-hidden"
          type="file"
          multiple
          accept=".zip,application/zip"
          disabled={!!busy}
          tabIndex={-1}
          aria-label="Import Ren'Py web export zips"
          onChange={(e) => {
            const fs = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            if (fs.length) onPick(fs);
          }}
        />
        <button
          type="button"
          class="rp-import"
          disabled={!!busy}
          onClick={() => input.current?.click()}
        >
          Import
        </button>
      </div>
      <input
        ref={coverInput}
        class="rp-hidden"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (f && coverFor.current) void onCover(coverFor.current, f);
        }}
      />
      <input
        ref={restoreInput}
        class="rp-hidden"
        type="file"
        accept=".zip,application/zip"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (f && restoreFor.current) void onRestore(restoreFor.current, f);
        }}
      />
      <p class="rp-hint">
        Import one or more Ren'Py web export zips (or game.zip files); on a computer you can also
        drop them here. Files stay on this device.
      </p>
      <p class="rp-hint">Game engine: Ren'Py {PINNED_VERSION}</p>
      {est && (
        <p class="rp-hint" data-testid="rp-storage">
          Storage: {formatSize(est.usage)} used of {formatSize(est.quota)} available
        </p>
      )}
      {busy && (
        <div class="rp-progress" role="status">
          <progress max={1} value={busy.fraction} />
          <span>{busy.label}…</span>
        </div>
      )}
      {error && (
        <p class="rp-error" role="alert">
          {error}
        </p>
      )}
      {results.length > 0 && (
        <ul class="rp-results" aria-label="Import results">
          {results.map((r, i) => (
            <li key={i} data-status={r.status}>
              <strong>{r.name}</strong>: {r.message}
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p class="rp-hint" role="status">
          {notice}
        </p>
      )}
      {games.length === 0 ? (
        <p class="rp-hint">No games yet.</p>
      ) : (
        <>
          <div class="rp-row rp-bar">
            <label class="rp-sort">
              Sort
              <select
                value={prefs.sort}
                onChange={(e) => onPrefs({ sort: e.currentTarget.value as SortKey })}
              >
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div class="rp-seg" role="group" aria-label="View">
              {(['grid', 'list'] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={prefs.view === v}
                  onClick={() => onPrefs({ view: v })}
                >
                  {v === 'grid' ? 'Grid' : 'List'}
                </button>
              ))}
            </div>
          </div>
          <ul class={`rp-games rp-${prefs.view}`}>
            {sorted.map((g) => {
              const name = displayName(g);
              const open = menu === g.id;
              const act = (fn: () => void) => () => {
                setMenu(null);
                fn();
              };
              return (
                <li key={g.id} class="rp-game">
                  <button
                    class="rp-play"
                    disabled={!!busy}
                    onClick={() => onPlay(g)}
                    aria-label={`Play ${name}`}
                  >
                    <Cover game={g} rev={coverRev[g.id] ?? 0} />
                  </button>
                  <div class="rp-meta">
                    {renaming === g.id ? (
                      <form
                        class="rp-rename"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = new FormData(e.currentTarget).get('title');
                          setRenaming(null);
                          void onRename(g, String(v ?? ''));
                        }}
                      >
                        <input
                          name="title"
                          defaultValue={name}
                          maxLength={80}
                          aria-label={`Name of ${name}`}
                          autoFocus
                          onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                        />
                        <button type="submit">Save</button>
                        <button type="button" onClick={() => setRenaming(null)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <strong class="rp-name">{name}</strong>
                    )}
                    <span class="rp-sub">
                      {formatSize(g.size)} · Ren'Py {g.engineVersion}
                      {g.versionWarning && (
                        <span
                          class="rp-badge"
                          title={`Built with Ren'Py ${g.versionWarning}; this app runs ${PINNED_VERSION}. It may not work.`}
                        >
                          {' '}
                          Ren'Py {g.versionWarning}: may not work
                        </span>
                      )}
                    </span>
                    <span class="rp-sub">{formatPlayed(g)}</span>
                    <span class="rp-sub">
                      {saveSizes[g.id] ? `Saves ${formatSize(saveSizes[g.id]!)}` : 'No saves'}
                    </span>
                  </div>
                  <div class="rp-menu-wrap">
                    <button
                      class="rp-more"
                      disabled={!!busy}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      aria-label={`Actions for ${name}`}
                      data-menu-for={g.id}
                      onClick={() => setMenu(open ? null : g.id)}
                    >
                      ⋯
                    </button>
                    {open && (
                      <div
                        class="rp-menu"
                        role="menu"
                        ref={(el) => el?.querySelector<HTMLElement>('[role=menuitem]')?.focus()}
                        onKeyDown={(e) => {
                          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                          e.preventDefault();
                          const items = [
                            ...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]'),
                          ];
                          const i = items.indexOf(document.activeElement as HTMLElement);
                          const step = e.key === 'ArrowDown' ? 1 : -1;
                          items[(i + step + items.length) % items.length]?.focus();
                        }}
                      >
                        <button role="menuitem" onClick={act(() => onPlay(g))}>
                          Play
                        </button>
                        <button role="menuitem" onClick={act(() => setRenaming(g.id))}>
                          Rename
                        </button>
                        <button
                          role="menuitem"
                          onClick={act(() => {
                            coverFor.current = g;
                            coverInput.current?.click();
                          })}
                        >
                          Change cover
                        </button>
                        <button role="menuitem" onClick={act(() => void onBackup(g))}>
                          Back up saves
                        </button>
                        <button
                          role="menuitem"
                          onClick={act(() => {
                            restoreFor.current = g;
                            restoreInput.current?.click();
                          })}
                        >
                          Restore saves
                        </button>
                        {logFor === g.id && (
                          <button role="menuitem" onClick={act(() => onCopyLog(g))}>
                            Copy last log
                          </button>
                        )}
                        {g.hasCover && (
                          <button role="menuitem" onClick={act(() => void onCover(g, null))}>
                            Use default
                          </button>
                        )}
                        <button
                          role="menuitem"
                          class="rp-danger"
                          onClick={act(() => onDelete(g))}
                          aria-label={`Remove ${name}`}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
