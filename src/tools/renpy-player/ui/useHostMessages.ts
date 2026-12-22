import { useEffect } from 'preact/hooks';
import { appendLog, beginSession, isFrozen, withPhase } from '../session';
import type { GameRecord, HostMessage } from '../types';
import { parseProgress } from './stageView';
import { readMarker, writeLog, writeMarker } from './persist';
import type { PlayerShared } from './playerTypes';

/**
 * Listens to the host page (log, started, heartbeat, abort, error), runs the freeze watchdog and
 * flushes saves when the page is hidden. Returns `syncSaves`, which asks the game to flush its
 * saves and waits briefly for the answer.
 */
export function useHostMessages(
  game: GameRecord,
  frame: { current: HTMLIFrameElement | null },
  onCrashes: (n: number) => void,
  { live, setStage, setLog, setProgress, setStarted }: PlayerShared,
): () => Promise<void> {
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
        case 'progress': {
          const p = parseProgress(m);
          if (p) setProgress(p);
          break;
        }
        case 'started':
          setProgress(null);
          setStarted(true);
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
  }, [game, onCrashes, frame, live, setStage, setLog, setProgress, setStarted]);

  return () =>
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
}
