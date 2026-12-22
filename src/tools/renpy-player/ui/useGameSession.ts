import { useEffect, useState } from 'preact/hooks';
import { holdUpdate } from '../../../shell/sw';
import { beginSession } from '../session';
import { holdGameLock, loadPayload, StoreError } from '../store';
import type { GameRecord } from '../types';
import { buildHostHtml, checkRuntime, runtimeBase, withVideoType } from '../player/host';
import { lendVideos } from '../player/videoUnlock';
import { readMarker, writeMarker } from './persist';
import type { PlayerShared } from './playerTypes';

const errorText = (e: unknown): string =>
  e instanceof StoreError
    ? e.message
    : e instanceof Error
      ? e.message
      : 'The game could not be started.';

/**
 * Prepares and launches a game: session marker, runtime check, payload blob URLs and the host
 * page. Every attempt (Retry, Reload game) runs it again and returns a fresh srcdoc.
 */
export function useGameSession(
  game: GameRecord,
  attempt: number,
  { live, setStage, setLog, setProgress, setStarted }: PlayerShared,
): string | null {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    const release = holdUpdate();
    const unlock = holdGameLock(game.id);
    const returnVideos = lendVideos();
    setStage({ kind: 'preparing' });
    setHtml(null);
    setProgress(null);
    setStarted(false);
    live.current.log = [];
    live.current.startedAt = Date.now();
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
        game.remoteFiles.forEach((p, i) => (remote[p] = mk(withVideoType(p, payload.remote[i]!))));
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
      returnVideos();
      release();
      unlock();
    };
  }, [game, attempt, live, setStage, setLog, setProgress, setStarted]);

  return html;
}
