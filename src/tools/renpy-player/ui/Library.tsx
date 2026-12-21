import { useRef } from 'preact/hooks';
import { PINNED_VERSION } from '../import/detect';
import type { GameRecord } from '../types';

export function formatSize(bytes: number): string {
  return bytes >= 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

interface Props {
  games: GameRecord[];
  busy: { fraction: number; label: string } | null;
  error: string | null;
  notice?: string | null;
  onPick: (file: File) => void;
  onPlay: (g: GameRecord) => void;
  onDelete: (g: GameRecord) => void;
}

export function Library({ games, busy, error, notice, onPick, onPlay, onDelete }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div class="rp-lib">
      <div class="rp-row">
        <input
          ref={input}
          class="rp-file"
          type="file"
          accept=".zip,application/zip"
          disabled={!!busy}
          aria-label="Import a Ren'Py web export (.zip)"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) onPick(f);
          }}
        />
      </div>
      <p class="rp-hint">
        Pick a Ren'Py web export zip (or its game.zip). Files stay on this device.
      </p>
      <p class="rp-hint">Game engine: Ren'Py {PINNED_VERSION}</p>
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
      {notice && (
        <p class="rp-hint" role="status">
          {notice}
        </p>
      )}
      {games.length === 0 ? (
        <p class="rp-hint">No games yet.</p>
      ) : (
        <ul class="rp-games">
          {games.map((g) => (
            <li key={g.id} class="rp-game">
              <div class="rp-meta">
                <strong>{g.name}</strong>
                <span>
                  {formatSize(g.size)} · {g.kind === 'web-export' ? 'web export' : 'game.zip'} ·
                  Ren'Py {g.engineVersion}
                </span>
              </div>
              <button disabled={!!busy} onClick={() => onPlay(g)}>
                Play
              </button>
              <button
                class="rp-danger"
                disabled={!!busy}
                onClick={() => onDelete(g)}
                aria-label={`Remove ${g.name}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
