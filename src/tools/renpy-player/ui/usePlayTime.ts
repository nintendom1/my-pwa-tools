import { useEffect, useRef } from 'preact/hooks';
import { updateGame } from '../store';
import type { GameRecord } from '../types';

/**
 * Counts time only while the game is running and the page is visible: writes lastPlayedAt when it
 * starts running and adds the elapsed time to playMs on hide, stop, unmount and flush. The returned
 * `flush` resolves once the time is stored, so the list can refresh after it.
 */
export function usePlayTime(game: GameRecord, running: boolean): () => Promise<void> {
  const since = useRef<number | null>(null);
  const base = useRef(game.playMs ?? 0);
  const live = useRef(running);
  live.current = running;

  const store = (): Promise<void> => {
    if (since.current === null) return Promise.resolve();
    base.current += Date.now() - since.current;
    since.current = live.current && document.visibilityState === 'visible' ? Date.now() : null;
    return updateGame(game.id, { playMs: base.current }).then(
      () => undefined,
      () => undefined,
    );
  };
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        if (live.current) since.current ??= Date.now();
      } else void storeRef.current();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      live.current = false;
      void storeRef.current();
    };
  }, [game.id]);

  useEffect(() => {
    if (running) {
      void updateGame(game.id, { lastPlayedAt: Date.now() }).catch(() => undefined);
      if (document.visibilityState === 'visible') since.current ??= Date.now();
    } else void storeRef.current();
  }, [running, game.id]);

  return () => storeRef.current();
}
