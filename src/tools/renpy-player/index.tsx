import { useCallback, useEffect, useState } from 'preact/hooks';
import { ExtrasPrompt } from '../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../shell/offline/useExtras';
import { importFile } from './import/importer';
import { startupPrompt, type StartupPrompt } from './session';
import { cleanOrphans, deleteGame, listGames, removeSummary } from './store';
import type { GameRecord } from './types';
import { Library } from './ui/Library';
import { RemoveDialog } from './ui/RemoveDialog';
import { checkRuntime, type RuntimeStatus } from './player/host';
import { Player } from './ui/Player';
import { readAck, readMarker, writeAck, writeMarker } from './ui/persist';
import './ui/renpy.css';

let cached: GameRecord[] | null = null;

/** Called by the offline pane after Clear, so no stale list is shown or written back. */
export async function resetState(): Promise<void> {
  cached = null;
}

export default function RenpyPlayer() {
  const [games, setGames] = useState<GameRecord[]>(cached ?? []);
  const [acked, setAcked] = useState(readAck);
  const [busy, setBusy] = useState<{ fraction: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<GameRecord | null>(null);
  const [playing, setPlaying] = useState<GameRecord | null>(null);
  const [crashes, setCrashes] = useState(0);
  const [prompt, setPrompt] = useState<StartupPrompt>(() => startupPrompt(readMarker()));

  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const recheck = useCallback(() => void checkRuntime().then(setRuntime), []);
  const extras = useExtras('renpy-player', recheck);
  useEffect(recheck, [recheck, extras.missing]);

  const refresh = useCallback(async () => {
    cached = await listGames();
    setGames(cached);
  }, []);

  // Never launches anything: a leftover marker only produces the prompt below.
  useEffect(() => {
    const marker = readMarker();
    if (marker) writeMarker(null);
    void cleanOrphans()
      .catch(() => undefined)
      .then(refresh)
      .catch(() => setError('Could not read the stored games.'));
  }, [refresh]);

  const pick = async (file: File) => {
    setError(null);
    setPrompt({ kind: 'none' });
    writeMarker({ gameId: '', phase: 'importing', crashes: 0 });
    setBusy({ fraction: 0, label: 'Starting' });
    const result = await importFile(file, file.name, (fraction, label) =>
      setBusy({ fraction, label }),
    );
    writeMarker(null);
    setBusy(null);
    if (result.ok) await refresh();
    else setError(result.message);
  };

  const remove = async (g: GameRecord, saves: boolean) => {
    setRemoving(null);
    setError(null);
    setNotice(null);
    setBusy({ fraction: 0, label: 'Removing' }); // blocks import and Play until it is finished
    let line: { ok: boolean; text: string };
    try {
      line = removeSummary(g.name, await deleteGame(g.id, { saves }));
    } catch {
      line = { ok: false, text: `"${g.name}" could not be removed. Try again.` };
    }
    await refresh().catch(() => undefined);
    setBusy(null);
    if (line.ok) setNotice(line.text);
    else setError(line.text);
  };

  if (playing)
    return (
      <Player
        game={playing}
        crashes={crashes}
        onCrashes={setCrashes}
        onBack={() => setPlaying(null)}
        onDeleted={() => undefined}
      />
    );

  // Offer the download only where it helps: the engine cannot be reached offline, or it is
  // reachable but not cached while a service worker could keep it. Never when it is not built in.
  const showPrompt =
    extras.missing.length > 0 &&
    (runtime === 'offline' || (runtime === 'ok' && extras.sw === true));
  const gone =
    prompt.kind === 'closed-unexpectedly' ? games.find((g) => g.id === prompt.gameId) : undefined;
  return (
    <div class="rp">
      {!acked && (
        <div class="rp-panel rp-warn" role="alertdialog" aria-label="Before you import">
          <p>
            A game can run code that reads this app's data on this device. Import only games you
            trust.
          </p>
          <button
            onClick={() => {
              writeAck();
              setAcked(true);
            }}
          >
            I understand
          </button>
        </div>
      )}
      {prompt.kind === 'import-interrupted' && (
        <div class="rp-panel" role="alert">
          <p>The last import was interrupted. Nothing half-imported was kept.</p>
          <button onClick={() => setPrompt({ kind: 'none' })}>OK</button>
        </div>
      )}
      {prompt.kind === 'closed-unexpectedly' && (
        <div class="rp-panel" role="alert">
          <p>
            {gone ? `"${gone.name}"` : 'A game'} closed unexpectedly last time.
            {prompt.probablyTooLarge &&
              ' It has now done so twice in a row; it is probably too large for this device.'}
          </p>
          <div class="rp-row">
            {gone && (
              <button
                onClick={() => {
                  setCrashes(prompt.crashes);
                  setPrompt({ kind: 'none' });
                  setPlaying(gone);
                }}
              >
                Retry
              </button>
            )}
            <button onClick={() => setPrompt({ kind: 'none' })}>Don't launch</button>
            {gone && (
              <button
                class="rp-danger"
                onClick={() => {
                  setPrompt({ kind: 'none' });
                  setRemoving(gone);
                }}
              >
                Remove game
              </button>
            )}
          </div>
        </div>
      )}
      {acked && showPrompt && <ExtrasPrompt extras={extras} />}
      {acked && runtime === 'missing' && (
        <p class="rp-hint" role="status">
          {import.meta.env.DEV
            ? 'The game engine is not in this build. Run `npm run renpy:fetch` and restart `npm run dev`.'
            : 'The game engine is not in this build.'}
        </p>
      )}
      <RemoveDialog game={removing} onCancel={() => setRemoving(null)} onRemove={remove} />
      {acked && (
        <Library
          games={games}
          busy={busy}
          error={error}
          notice={notice}
          onPick={pick}
          onPlay={(g) => {
            setCrashes(0);
            setPlaying(g);
          }}
          onDelete={setRemoving}
        />
      )}
    </div>
  );
}
