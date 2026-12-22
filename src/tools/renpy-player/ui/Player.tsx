import { useEffect, useRef, useState } from 'preact/hooks';
import { setImmersive, immersive } from '../../../shell/immersive';
import { confirmLeave, leaveRequest, setLeaveGuard } from '../../../shell/leaveGuard';
import { ExtrasPrompt } from '../../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../../shell/offline/useExtras';
import { probablyTooLarge } from '../session';
import type { GameRecord } from '../types';
import { readRotateHintDismissed, writeMarker, writeRotateHintDismissed } from './persist';
import { copyReport } from './copyReport';
import { Cover } from './Library';
import type { LiveState, Progress, Stage } from './playerTypes';
import { StageIcon } from './StageIcon';
import { sendEscape } from './stageView';
import { unlockVideos } from '../player/videoUnlock';
import { usePane } from '../../../shell/panes';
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
  const pane = usePane();
  const filling = immersive.value !== null && immersive.value === pane;
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Stage>({ kind: 'preparing' });
  const [log, setLog] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const extras = useExtras('renpy-player', () => setAttempt((n) => n + 1));
  const live = useRef<LiveState>({ lastBeat: Date.now(), log: [], startedAt: Date.now(), crashes });
  live.current.crashes = crashes;
  const [progress, setProgress] = useState<Progress | null>(null);
  const [started, setStarted] = useState(false);
  const [hintGone, setHintGone] = useState(readRotateHintDismissed);
  const stageEl = useRef<HTMLDivElement>(null);
  const shared = { live, setStage, setLog, setProgress, setStarted };

  const restart = () => {
    unlockVideos();
    setAttempt((n) => n + 1);
  };

  const html = useGameSession(game, attempt, shared);
  const syncSaves = useHostMessages(game, frame, onCrashes, shared);
  const live_ = stage.kind === 'running' || stage.kind === 'preparing';
  const flushTime = usePlayTime(game, stage.kind === 'running');
  const syncRef = useRef(syncSaves);
  syncRef.current = syncSaves;

  // A launching or running game must not be left silently; every other screen releases the guard.
  useEffect(() => {
    if (!live_) return;
    setLeaveGuard({ owner: pane?.nav, beforeLeave: () => syncRef.current() });
    return () => setLeaveGuard(false);
  }, [live_]);

  // Immersive hides the shell header; it ends with the game and on unmount.
  const playing = stage.kind === 'running' || stage.kind === 'preparing';
  useEffect(() => {
    if (!playing) setImmersive(false, pane);
  }, [playing]);
  useEffect(() => () => setImmersive(false, pane), []);

  // Fullscreen where the browser has it (not iPhone Safari); leaving it by Esc leaves immersive.
  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement && immersive.peek() && fsUsed.current)
        setImmersive(false, pane);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const fsUsed = useRef(false);
  // Real fullscreen sits above the shell, so the "Leave the game?" dialog would be hidden behind
  // it: leave fullscreen whenever a confirmation is waiting.
  const asking = leaveRequest.value !== null;
  useEffect(() => {
    if (asking && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [asking]);
  const toggleImmersive = () => {
    const on = !filling;
    setImmersive(on, pane);
    const el = stageEl.current;
    if (on && el?.requestFullscreen) {
      fsUsed.current = true;
      void el.requestFullscreen().catch(() => {
        fsUsed.current = false; // refused: the CSS-only mode stays
      });
    } else if (!on && document.fullscreenElement) {
      fsUsed.current = false;
      void document.exitFullscreen().catch(() => undefined);
    }
    frame.current?.contentWindow?.focus();
  };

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
    // The clipboard may be blocked; the log on screen stays selectable.
    if (!(await copyReport(game))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (stage.kind === 'blocked')
    return (
      <div class="rp-panel" role="alert">
        <p>{stage.message}</p>
        {stage.offline && <ExtrasPrompt extras={extras} />}
        <div class="rp-row">
          <button onClick={restart}>Try again</button>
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
          <button onClick={restart}>{stage.clean ? 'Play again' : 'Retry'}</button>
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
    <div ref={stageEl} class={`rp-stage${filling ? ' rp-immersive' : ''}`} data-gesture="capture">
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
      {!started && (
        <div class="rp-loading" role="status">
          <div class="rp-loading-cover">
            <Cover game={game} rev={0} />
          </div>
          <h2>{game.title ?? game.name}</h2>
          <progress
            max={100}
            value={progress?.value === undefined ? undefined : Math.round(progress.value * 100)}
          />
          <p>{progress?.text || 'Starting…'}</p>
        </div>
      )}
      <div class="rp-controls">
        {started && (
          <button
            class="rp-ctl rp-menu-touch"
            onClick={() => {
              sendEscape(frame.current, location.origin);
              frame.current?.contentWindow?.focus();
            }}
            aria-label="Game menu"
          >
            <StageIcon name="menu" />
          </button>
        )}
        <button
          class="rp-ctl rp-immersive-toggle"
          onClick={toggleImmersive}
          aria-pressed={filling}
          aria-label={filling ? 'Show the header' : 'Fill the screen'}
        >
          <StageIcon name={filling ? 'shrink' : 'expand'} />
        </button>
        <button class="rp-ctl rp-close" onClick={close} aria-label="Close game">
          <StageIcon name="close" />
        </button>
      </div>
      {started && !hintGone && (
        <div class="rp-rotate" role="note">
          <span>Rotate for a larger picture</span>
          <button
            class="rp-ctl"
            onClick={() => {
              writeRotateHintDismissed();
              setHintGone(true);
            }}
            aria-label="Dismiss hint"
          >
            <StageIcon name="close" />
          </button>
        </div>
      )}
      {stage.kind === 'running' && stage.frozen && (
        <div class="rp-banner" role="alert">
          <span>The game is not responding.</span>
          <button onClick={close}>Close game</button>
        </div>
      )}
      {stage.kind === 'running' && stage.webgl && (
        <div class="rp-banner" role="alert">
          <span>The graphics were lost.</span>
          <button onClick={restart}>Reload game</button>
        </div>
      )}
    </div>
  );
}
