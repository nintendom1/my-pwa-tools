import { useCallback, useEffect, useState } from 'preact/hooks';
import { ExtrasPrompt } from '../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../shell/offline/useExtras';
import type { GameRecord } from './types';
import { PINNED_VERSION } from './import/detect';
import { Library } from './ui/Library';
import { RemoveDialog } from './ui/RemoveDialog';
import { checkRuntime, type RuntimeStatus } from './player/host';
import { unlockVideos } from './player/videoUnlock';
import { Player } from './ui/Player';
import { copyReport } from './ui/copyReport';
import { readAck, readLog, writeAck } from './ui/persist';
import { requestPersist } from '../../shell/offline/probes';
import { displayName } from './ui/sort';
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
  const [copied, setCopied] = useState<string | null>(null);
  const copyLog = async (g: GameRecord | undefined) => {
    setCopied((await copyReport(g)) ? 'Log copied.' : 'The log could not be copied.');
    setTimeout(() => setCopied(null), 4000);
  };

  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const recheck = useCallback(() => void checkRuntime().then(setRuntime), []);
  const extras = useExtras('renpy-player', recheck);
  useEffect(recheck, [recheck, extras.missing]);

  // A prompt can appear while the page is scrolled to a card menu: bring it into view.
  const promptOpen = lib.keepNudge || !!lib.restoring || !!lib.versionAsk;
  useEffect(() => {
    if (promptOpen)
      document
        .querySelector('[data-rp-panel]')
        ?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [promptOpen]);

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
                  unlockVideos();
                  setPlaying(gone);
                }}
              >
                Retry
              </button>
            )}
            <button onClick={() => setPrompt({ kind: 'none' })}>Don't launch</button>
            {readLog() && <button onClick={() => void copyLog(gone)}>Copy log</button>}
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
      {copied && (
        <p class="rp-hint" role="status">
          {copied}
        </p>
      )}
      {acked && showPrompt && <ExtrasPrompt extras={extras} />}
      {acked && runtime === 'missing' && (
        <p class="rp-hint" role="status">
          {import.meta.env.DEV
            ? 'The game engine is not in this build. Run `npm run renpy:fetch` and restart `npm run dev`.'
            : 'The game engine is not in this build.'}
        </p>
      )}
      {lib.keepNudge && (
        <div class="rp-panel" role="status" data-rp-panel>
          <p>
            Your games and saves live in this browser. Ask it to keep them so they are not cleared
            when space runs low.
          </p>
          <div class="rp-row">
            <button
              onClick={() => {
                lib.dismissKeep();
                void requestPersist();
              }}
            >
              Keep data
            </button>
            <button onClick={lib.dismissKeep}>Not now</button>
          </div>
        </div>
      )}
      {lib.versionAsk && (
        <div
          class="rp-panel rp-warn"
          role="alertdialog"
          aria-label="Other Ren'Py version"
          data-rp-panel
        >
          <p>
            "{lib.versionAsk.name}": Built with Ren'Py {lib.versionAsk.version}; this app runs{' '}
            {PINNED_VERSION}. It may not work.
          </p>
          <div class="rp-row">
            <button onClick={() => lib.answerVersion(true)}>Try anyway</button>
            <button onClick={() => lib.answerVersion(false)}>Cancel</button>
          </div>
        </div>
      )}
      {lib.restoring && (
        <div class="rp-panel rp-warn" role="alertdialog" aria-label="Restore saves" data-rp-panel>
          <p>
            Replace saves of "{displayName(lib.restoring.game)}" with the backup from{' '}
            {new Date(lib.restoring.manifest.exportedAt).toLocaleString()}? Saves with the same
            names are overwritten.
          </p>
          {lib.restoring.manifest.gameId !== lib.restoring.game.id && (
            <p>
              This backup was made for "{lib.restoring.manifest.title}", not this game. Continue
              only if it is the same game.
            </p>
          )}
          <div class="rp-row">
            <button class="rp-danger" onClick={() => void lib.restore()}>
              Restore
            </button>
            <button onClick={() => lib.setRestoring(null)}>Cancel</button>
          </div>
        </div>
      )}
      <RemoveDialog game={removing} onCancel={() => setRemoving(null)} onRemove={remove} />
      {acked && (
        <Library
          games={games}
          busy={busy}
          error={error}
          notice={notice}
          onPick={pick}
          results={lib.results}
          onPlay={(g) => {
            setCrashes(0);
            unlockVideos();
            setPlaying(g);
          }}
          onDelete={setRemoving}
          prefs={lib.prefs}
          onPrefs={lib.setPrefs}
          coverRev={lib.coverRev}
          onRename={lib.rename}
          onCover={lib.changeCover}
          saveSizes={lib.saveSizes}
          onBackup={lib.backup}
          onRestore={lib.pickBackup}
          logFor={readLog()?.gameId}
          onCopyLog={(g) => void copyLog(g)}
        />
      )}
    </div>
  );
}
