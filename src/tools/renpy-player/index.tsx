import { useCallback, useEffect, useState } from 'preact/hooks';
import { ExtrasPrompt } from '../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../shell/offline/useExtras';
import type { GameRecord } from './types';
import { Library } from './ui/Library';
import { RemoveDialog } from './ui/RemoveDialog';
import { checkRuntime, type RuntimeStatus } from './player/host';
import { Player } from './ui/Player';
import { readAck, writeAck } from './ui/persist';
import { useLibrary } from './ui/useLibrary';
import './ui/renpy.css';

export { resetState } from './ui/useLibrary';

export default function RenpyPlayer() {
  const lib = useLibrary();
  const { games, busy, error, notice, removing, setRemoving, prompt, setPrompt, pick, remove } =
    lib;
  const [acked, setAcked] = useState(readAck);
  const [playing, setPlaying] = useState<GameRecord | null>(null);
  const [crashes, setCrashes] = useState(0);

  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const recheck = useCallback(() => void checkRuntime().then(setRuntime), []);
  const extras = useExtras('renpy-player', recheck);
  useEffect(recheck, [recheck, extras.missing]);

  if (playing)
    return (
      <Player
        game={playing}
        crashes={crashes}
        onCrashes={setCrashes}
        onBack={() => {
          setPlaying(null);
          void lib.refresh().catch(() => undefined);
        }}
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
            {gone ? `"${gone.title ?? gone.name}"` : 'A game'} closed unexpectedly last time.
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
          prefs={lib.prefs}
          onPrefs={lib.setPrefs}
          coverRev={lib.coverRev}
          onRename={lib.rename}
          onCover={lib.changeCover}
        />
      )}
    </div>
  );
}
