import { useEffect, useRef, useState } from 'preact/hooks';
import { confirmLeave, setLeaveGuard } from '../../../shell/leaveGuard';
import { ExtrasPrompt } from '../../../shell/offline/ExtrasPrompt';
import { useExtras } from '../../../shell/offline/useExtras';
import { holdUpdate } from '../../../shell/sw';
import { appendLog, beginSession, isFrozen, probablyTooLarge, withPhase } from '../session';
import { loadPayload, StoreError } from '../store';
import type { GameRecord, HostMessage } from '../types';
import { buildHostHtml, checkRuntime, runtimeBase } from '../player/host';
import { readLog, readMarker, writeLog, writeMarker } from './persist';

type Stage =
  | { kind: 'preparing' }
  | { kind: 'running'; frozen: boolean; webgl: boolean }
  | { kind: 'blocked'; message: string; offline?: boolean }
  | { kind: 'stopped'; reason: string; clean: boolean };

interface Props {
  game: GameRecord;
  /** Unclean endings in a row so far (carried across Retry). */
  crashes: number;
  onCrashes: (n: number) => void;
  onBack: () => void;
  onDeleted: (id: string) => void;
}

const errorText = (e: unknown): string =>
  e instanceof StoreError
    ? e.message
    : e instanceof Error
      ? e.message
      : 'The game could not be started.';

export function Player({ game, crashes, onCrashes, onBack }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState<Stage>({ kind: 'preparing' });
  const [html, setHtml] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const extras = useExtras('renpy-player', () => setAttempt((n) => n + 1));
  const live = useRef({ lastBeat: Date.now(), log: [] as string[], crashes });
  live.current.crashes = crashes;

  // Prepare and launch; every attempt (Retry, Reload game) runs this again with a fresh iframe.
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    const release = holdUpdate();
    setStage({ kind: 'preparing' });
    setHtml(null);
    live.current.log = [];
    setLog([]);
    writeMarker(
      beginSession(
        readMarker() ?? { gameId: game.id, phase: 'launching', crashes: live.current.crashes },
        game.id,
        'launching',
      ),
    );
    void (async () => {
      const status = await checkRuntime();
      if (cancelled) return;
      if (status !== 'ok') {
        writeMarker(null);
        return setStage({
          kind: 'blocked',
          offline: status === 'offline',
          message:
            status === 'offline'
              ? 'The game engine is not available offline yet.'
              : import.meta.env.DEV
                ? 'The game engine is not in this build. Run `npm run renpy:fetch` and restart `npm run dev`.'
                : 'The game engine is not in this build.',
        });
      }
      try {
        const payload = await loadPayload(game);
        if (cancelled) return;
        const mk = (b: Blob) => {
          const u = URL.createObjectURL(b);
          urls.push(u);
          return u;
        };
        const remote: Record<string, string> = {};
        game.remoteFiles.forEach((p, i) => (remote[p] = mk(payload.remote[i]!)));
        live.current.lastBeat = Date.now();
        setHtml(
          buildHostHtml({
            gameId: game.id,
            gameZipUrl: mk(payload.game),
            remote,
            runtime: new URL(runtimeBase(), location.href).href,
            origin: location.origin,
          }),
        );
        setStage({ kind: 'running', frozen: false, webgl: false });
      } catch (e) {
        writeMarker(null);
        setStage({ kind: 'blocked', message: errorText(e) });
      }
    })();
    return () => {
      cancelled = true;
      writeMarker(null);
      urls.forEach((u) => URL.revokeObjectURL(u));
      release();
    };
  }, [game, attempt]);

  // Messages from the host page and the freeze watchdog.
  useEffect(() => {
    let flushed = 0;
    const flush = () => writeLog(live.current.log);
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data as HostMessage;
      switch (m?.type) {
        case 'log':
          live.current.log = appendLog(live.current.log, m.line);
          if (Date.now() - flushed > 2000) {
            flushed = Date.now();
            flush();
          }
          break;
        case 'started':
          writeMarker(withPhase(beginSession(readMarker(), game.id, 'running'), 'running'));
          break;
        case 'heartbeat':
          live.current.lastBeat = Date.now();
          setStage((s) => (s.kind === 'running' && s.frozen ? { ...s, frozen: false } : s));
          break;
        case 'webglcontextlost':
          setStage((s) => (s.kind === 'running' ? { ...s, webgl: true } : s));
          break;
        case 'abort':
        case 'error': {
          const reason = m.type === 'abort' ? m.reason : m.message;
          const clean = m.type === 'abort' && reason.startsWith('exit');
          flush();
          setLog(live.current.log);
          if (clean) writeMarker(null);
          else {
            onCrashes(live.current.crashes + 1);
            writeMarker(null);
          }
          setStage({ kind: 'stopped', reason, clean });
          break;
        }
      }
    };
    window.addEventListener('message', onMessage);
    const tick = setInterval(() => {
      const frozen = isFrozen(
        Date.now(),
        live.current.lastBeat,
        document.visibilityState === 'visible',
      );
      setStage((s) => (s.kind === 'running' && s.frozen !== frozen ? { ...s, frozen } : s));
    }, 1000);
    const onVisible = () => {
      live.current.lastBeat = Date.now();
      if (document.visibilityState === 'hidden')
        frame.current?.contentWindow?.postMessage({ type: 'sync' }, location.origin);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onVisible);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onVisible);
      clearInterval(tick);
    };
  }, [game, onCrashes]);

  /** Asks the game to flush its saves and waits briefly for the answer. */
  const syncSaves = () =>
    new Promise<void>((resolve) => {
      const w = frame.current?.contentWindow;
      if (!w) return resolve();
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        window.removeEventListener('message', wait);
        resolve();
      };
      const wait = (e: MessageEvent) => {
        if (e.source === w && (e.data as HostMessage)?.type === 'saved') done();
      };
      window.addEventListener('message', wait);
      w.postMessage({ type: 'sync' }, location.origin);
      const timer = setTimeout(done, 1500);
    });
  const live_ = stage.kind === 'running' || stage.kind === 'preparing';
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
    onBack();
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
          title={game.name}
          srcdoc={html}
          allow="autoplay; fullscreen; gamepad"
          onLoad={() => frame.current?.contentWindow?.focus()}
        />
      )}
      <div class="rp-edge" aria-hidden="true" />
      {stage.kind === 'preparing' && <p class="rp-status">Starting {game.name}…</p>}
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
