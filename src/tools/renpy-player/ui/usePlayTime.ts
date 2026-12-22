import { useEffect, useRef } from 'preact/hooks';
import { updateGame } from '../store';
import type { GameRecord } from '../types';

/**
 * Writes lastPlayedAt on start and adds visible time to playMs on hide, on unmount and on flush.
 * `flush` resolves once the time is stored, so the list can refresh after it.
 */
export function usePlayTime(game: GameRecord): () => Promise<void> {
  const since = useRef<number | null>(null);
  const base = useRef(game.playMs ?? 0);
  const flush = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    const start = () => {
      since.current ??= Date.now();
    };
    flush.current = async () => {
      if (since.current === null) return;
      const ms = Date.now() - since.current;
      since.current = document.visibilityState === 'visible' ? Date.now() : null;
      base.current += ms;
      await updateGame(game.id, { playMs: base.current }).catch(() => undefined);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') start();
      else void flush.current();
    };
    void updateGame(game.id, { lastPlayedAt: Date.now() }).catch(() => undefined);
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (since.current !== null) {
        const ms = Date.now() - since.current;
        since.current = null;
        base.current += ms;
        void updateGame(game.id, { playMs: base.current }).catch(() => undefined);
      }
    };
  }, [game.id]);

  return () => flush.current();
}
