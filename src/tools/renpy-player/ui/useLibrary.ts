import { useCallback, useEffect, useState } from 'preact/hooks';
import { importFile } from '../import/importer';
import { startupPrompt, type StartupPrompt } from '../session';
import { resizeCover } from '../import/coverImage';
import {
  cleanOrphans,
  deleteGame,
  listGames,
  removeCover,
  removeSummary,
  saveCover,
  updateGame,
} from '../store';
import type { GameRecord } from '../types';
import { readMarker, readView, writeMarker, writeView } from './persist';
import type { ViewPrefs } from './sort';

let cached: GameRecord[] | null = null;

/** Called by the offline pane after Clear, so no stale list is shown or written back. */
export async function resetState(): Promise<void> {
  cached = null;
}

/** The library's data and actions: the stored games, import, remove and the startup prompt. */
export function useLibrary() {
  const [games, setGames] = useState<GameRecord[]>(cached ?? []);
  const [busy, setBusy] = useState<{ fraction: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<GameRecord | null>(null);
  const [prompt, setPrompt] = useState<StartupPrompt>(() => startupPrompt(readMarker()));

  const [prefs, setPrefsState] = useState<ViewPrefs>(readView);
  /** Bumped per game when its cover changes, so the thumbnail reloads. */
  const [coverRev, setCoverRev] = useState<Record<string, number>>({});

  const setPrefs = (p: Partial<ViewPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefsState(next);
    writeView(next);
  };

  const refresh = useCallback(async () => {
    cached = await listGames();
    setGames(cached);
  }, []);

  // Never launches anything: a leftover marker only produces the prompt.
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
      line = removeSummary(g.title ?? g.name, await deleteGame(g.id, { saves }));
    } catch {
      line = { ok: false, text: `"${g.title ?? g.name}" could not be removed. Try again.` };
    }
    await refresh().catch(() => undefined);
    setBusy(null);
    if (line.ok) setNotice(line.text);
    else setError(line.text);
  };

  const rename = async (g: GameRecord, title: string) => {
    const t = title.replace(/\s+/g, ' ').trim().slice(0, 80);
    // An empty or unchanged-to-file-name title goes back to the file name.
    await updateGame(g.id, { title: t && t !== g.name ? t : undefined }).catch(() => undefined);
    await refresh().catch(() => undefined);
  };

  const changeCover = async (g: GameRecord, file: File | null) => {
    if (busy) return;
    setError(null);
    setBusy({ fraction: 0, label: 'Updating the cover' }); // blocks Remove and Play meanwhile
    try {
      if (file) {
        const small = await resizeCover(file);
        if (!small) return setError('That file is not a PNG, JPEG or WebP image.');
        await saveCover(g.id, small);
        await updateGame(g.id, { hasCover: true });
      } else {
        await removeCover(g.id);
        await updateGame(g.id, { hasCover: false });
      }
      setCoverRev((r) => ({ ...r, [g.id]: (r[g.id] ?? 0) + 1 }));
    } catch {
      setError('The cover could not be changed.');
    } finally {
      await refresh().catch(() => undefined);
      setBusy(null);
    }
  };

  return {
    prefs,
    setPrefs,
    coverRev,
    rename,
    changeCover,
    refresh,
    games,
    busy,
    error,
    notice,
    removing,
    setRemoving,
    prompt,
    setPrompt,
    pick,
    remove,
  };
}
