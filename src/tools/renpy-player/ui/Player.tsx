import { useEffect, useRef, useState } from 'preact/hooks';
import { confirmLeave, setLeaveGuard } from '../../../shell/leaveGuard';
import { ExtrasPrompt } from '../../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../../shell/offline/useExtras';
import { probablyTooLarge } from '../session';
import type { GameRecord } from '../types';
import { readLog, writeMarker } from './persist';
import type { LiveState, Stage } from './playerTypes';
import { useGameSession } from './useGameSession';
import { usePlayTime } from './usePlayTime';
import { useHostMessages } from './useHostMessages';

interface Props {
  game: GameRecord;
  /** Unclean endings in a row so far (carried across Retry). */
  crashes: number;
  onCrashes: (n: number) => void;
  onBack: () => void;
}

export function Player({ game, crashes, onCrashes, onBack }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Stage>({ kind: 'preparing' });
  const [log, setLog] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const extras = useExtras('renpy-player', () => setAttempt((n) => n + 1));
  const live = useRef<LiveState>({ lastBeat: Date.now(), log: [], crashes });
  live.current.crashes = crashes;
  const shared = { live, setStage, setLog };

  const html = useGameSession(game, attempt, shared);
  const syncSaves = useHostMessages(game, frame, onCrashes, shared);
  const live_ = stage.kind === 'running' || stage.kind === 'preparing';
  const flushTime = usePlayTime(game, stage.kind === 'running');
  const syncRef = useRef(syncSaves);
  syncRef.current = syncSaves;

  // A launching or running game must not be left silently; every other screen releases the guard.
  useEffect(() => {
    if (!live_) return;
    setLeaveGuard({ beforeLeave: () => syncRef.current() });
    return () => setLeaveGuard(false);
  }, [live_]);

  /** The X: confirm while a game is launching or running, then save-sync and close. */
  const close = async () => {
    if (live_ && !(await confirmLeave())) {
      frame.current?.contentWindow?.focus();
      return;
    }
    onClose();
  };
  const onClose = () => {
    writeMarker(null);
    onCrashes(0);
    void flushTime().then(onBack);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText((log.length ? log : readLog()).join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be blocked; the log stays selectable */
    }
  };

  if (stage.kind === 'blocked')
    return (
      <div class="rp-panel" role="alert">
        <p>{stage.message}</p>
        {stage.offline && <ExtrasPrompt extras={extras} />}
        <div class="rp-row">
          <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          <button onClick={onClose}>Back to list</button>
        </div>
      </div>
    );
  if (stage.kind === 'stopped') {
    const lines = log.slice(-12);
    return (
      <div class="rp-panel" role="alert">
        <h2>{stage.clean ? 'The game closed' : 'The game stopped'}</h2>
        {!stage.clean && <p class="rp-reason">{stage.reason}</p>}
        {!stage.clean && probablyTooLarge(crashes) && (
          <p>It has stopped twice in a row. It is probably too large for this device.</p>
        )}
        <div class="rp-row">
          <button onClick={() => setAttempt((n) => n + 1)}>
            {stage.clean ? 'Play again' : 'Retry'}
          </button>
          <button onClick={onClose}>Back to list</button>
        </div>
        {lines.length > 0 && (
          <>
            <pre class="rp-log" tabIndex={0}>
              {lines.join('\n')}
            </pre>
            <button onClick={copy}>{copied ? 'Copied' : 'Copy log'}</button>
          </>
        )}
      </div>
    );
  }

  return (
    <div class="rp-stage" data-gesture="capture">
      {html && (
        <iframe
          key={attempt}
          ref={frame}
          class="rp-frame"
          title={game.title ?? game.name}
          srcdoc={html}
          allow="autoplay; fullscreen; gamepad"
          onLoad={() => frame.current?.contentWindow?.focus()}
        />
      )}
      <div class="rp-edge" aria-hidden="true" />
      {stage.kind === 'preparing' && <p class="rp-status">Starting {game.title ?? game.name}…</p>}
      <button class="rp-close" onClick={close} aria-label="Close game">
        ✕
      </button>
      {stage.kind === 'running' && stage.frozen && (
        <div class="rp-banner" role="alert">
          <span>The game is not responding.</span>
          <button onClick={close}>Close game</button>
        </div>
      )}
      {stage.kind === 'running' && stage.webgl && (
        <div class="rp-banner" role="alert">
          <span>The graphics were lost.</span>
          <button onClick={() => setAttempt((n) => n + 1)}>Reload game</button>
        </div>
      )}
    </div>
  );
}
