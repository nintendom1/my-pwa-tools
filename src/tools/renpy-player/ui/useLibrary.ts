import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { importFile } from '../import/importer';
import { startupPrompt, type StartupPrompt } from '../session';
import { resizeCover } from '../import/coverImage';
import {
  cleanOrphans,
  deleteGame,
  exportSaves,
  gameIsFree,
  getGame,
  restoreSaves,
  savesSize,
  listGames,
  removeCover,
  removeSummary,
  saveCover,
  updateGame,
} from '../store';
import type { GameRecord, ImportResult } from '../types';
import { runQueue, type QueueLine } from '../import/queue';
import {
  backupFileName,
  buildBackup,
  readBackup,
  type BackupManifest,
  type SaveEntry,
} from '../import/backup';
import { isPersisted } from '../../../shell/offline/probes';
import {
  readKeepAsked,
  readMarker,
  readView,
  writeKeepAsked,
  writeMarker,
  writeView,
} from './persist';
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
  const [restoring, setRestoring] = useState<{
    game: GameRecord;
    manifest: BackupManifest;
    entries: SaveEntry[];
  } | null>(null);
  const [keepNudge, setKeepNudge] = useState(false);
  const [saveSizes, setSaveSizes] = useState<Record<string, number>>({});
  const [savesRev, setSavesRev] = useState(0);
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

  const [versionAsk, setVersionAsk] = useState<{ name: string; version: string } | null>(null);
  const versionResolve = useRef<((ok: boolean) => void) | null>(null);
  const [results, setResults] = useState<QueueLine[]>([]);
  const answerVersion = (ok: boolean) => {
    versionResolve.current?.(ok);
    versionResolve.current = null;
    setVersionAsk(null);
  };

  /** Imports the files one after another; each ends in a result line. */
  const pick = async (input: File | File[]) => {
    const files = Array.isArray(input) ? input : [input];
    if (busy || files.length === 0) return;
    setError(null);
    setNotice(null);
    setResults([]);
    setPrompt({ kind: 'none' });
    writeMarker({ gameId: '', phase: 'importing', crashes: 0 });
    setBusy({ fraction: 0, label: 'Starting' });
    const known = new Set(games.map((g) => g.id));
    let imported = 0;
    let wasNew = false; // set by run() for the file it just handled; read by wasThere()
    const lines = await runQueue(files, {
      nameOf: (f) => f.name,
      wasThere: () => !wasNew,
      run: async (file, i, total) => {
        const prefix = total > 1 ? `${i + 1} of ${total}: ${file.name}` : '';
        const progress = (fraction: number, label: string) =>
          setBusy({ fraction, label: prefix ? `${prefix} · ${label}` : label });
        let r: ImportResult = await importFile(file, file.name, progress);
        if (!r.ok && r.code === 'version-mismatch' && r.detectedVersion) {
          const version = r.detectedVersion;
          // Stay busy while asking: no second import, Remove or backup may start meanwhile.
          setBusy({ fraction: 0, label: 'Waiting for your answer' });
          const go = await new Promise<boolean>((res) => {
            versionResolve.current = res;
            setVersionAsk({ name: file.name, version });
          });
          setBusy({ fraction: 0, label: prefix || 'Starting' });
          if (!go) return null;
          r = await importFile(file, file.name, progress, { allowVersion: version });
        }
        wasNew = r.ok && !known.has(r.game.id);
        if (r.ok && wasNew) {
          known.add(r.game.id);
          imported++;
        }
        return r;
      },
    });
    writeMarker(null);
    setBusy(null);
    setResults(lines);
    if (lines.length === 1 && lines[0]!.status === 'failed') setError(lines[0]!.message);
    if (imported > 0) {
      await refresh();
      // One-time nudge after the first successful import, only if storage is not already kept.
      if (!readKeepAsked()) {
        const kept = await isPersisted();
        if (kept === false) setKeepNudge(true);
        else writeKeepAsked();
      }
    }
  };

  // Leaving the tool while the version prompt is open counts as Cancel, so the queue can finish.
  useEffect(
    () => () => {
      versionResolve.current?.(false);
    },
    [],
  );

  const dismissKeep = () => {
    writeKeepAsked();
    setKeepNudge(false);
  };

  // Per-game saves size; recomputed when the list changes (the library is only shown while no game runs).
  useEffect(() => {
    let gone = false;
    void Promise.all(games.map(async (g) => [g.id, await savesSize(g.id)] as const)).then(
      (rows) => !gone && setSaveSizes(Object.fromEntries(rows)),
    );
    return () => {
      gone = true;
    };
  }, [games, savesRev]);

  // A restore panel for a game that has since been removed has nothing to restore into.
  useEffect(() => {
    if (restoring && !games.some((g) => g.id === restoring.game.id)) setRestoring(null);
  }, [games, restoring]);

  const backup = async (g: GameRecord) => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy({ fraction: 0, label: 'Backing up saves' });
    try {
      if (!(await gameIsFree(g.id)))
        return setError('This game is open in another tab or window. Close it and try again.');
      const { entries } = await exportSaves(g.id);
      if (!entries.some((e) => e.contents)) return setError('This game has no saves to back up.');
      const blob = buildBackup(
        {
          format: 1,
          gameId: g.id,
          title: g.title ?? g.name,
          engineVersion: g.engineVersion,
          exportedAt: new Date().toISOString(),
        },
        entries,
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backupFileName(g.title ?? g.name);
      a.hidden = true;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
      setNotice(`Saved a backup of the saves of "${g.title ?? g.name}".`);
    } catch {
      setError('The saves could not be read. Close other tabs using this app and try again.');
    } finally {
      setBusy(null);
    }
  };

  const pickBackup = async (g: GameRecord, file: File) => {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy({ fraction: 0, label: 'Reading the backup' });
    try {
      const r = await readBackup(file);
      if ('code' in r) setError(r.message);
      else setRestoring({ game: g, manifest: r.manifest, entries: r.entries });
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    const r = restoring;
    setRestoring(null);
    if (!r || busy) return;
    setBusy({ fraction: 0, label: 'Restoring saves' });
    try {
      if (!(await getGame(r.game.id)))
        return setError('This game was removed, so its saves were not restored.');
      if (!(await gameIsFree(r.game.id)))
        return setError('This game is open in another tab or window. Close it and try again.');
      await restoreSaves(r.game.id, r.entries);
      setSavesRev((n) => n + 1);
      setNotice(`Restored the saves of "${r.game.title ?? r.game.name}".`);
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes('storage')
          ? e.message
          : 'The saves could not be restored. Close other tabs using this app and try again.',
      );
    } finally {
      setBusy(null);
    }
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
    results,
    versionAsk,
    answerVersion,
    remove,
    backup,
    pickBackup,
    restoring,
    setRestoring,
    restore,
    keepNudge,
    dismissKeep,
    saveSizes,
  };
}
