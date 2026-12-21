// Import pipeline: read the ZIP directory, classify, pull out ONLY game.zip and game/** (never the
// export's HTML, JS or wasm), hash, check space and store. Failures become an ImportResult.
import { checkSpace, getGame, hashBlob, saveGame, StoreError } from '../store';
import type { GameRecord, ImportErrorCode, ImportResult } from '../types';
import { classifyArchive, parseScriptVersion, planImport } from './detect';
import { readEntryBlob, readEntryText, readZipEntries, ZipError, type ZipEntry } from './zip';

const fail = (code: ImportErrorCode, message: string): ImportResult => ({
  ok: false,
  code,
  message,
});

const find = (entries: ZipEntry[], name: string) => entries.find((e) => e.name === name);

export async function importFile(
  file: Blob,
  fileName: string,
  onProgress: (fraction: number, label: string) => void,
): Promise<ImportResult> {
  try {
    onProgress(0.02, 'Reading the archive');
    const outer = await readZipEntries(file);
    const outerNames = outer.map((e) => e.name);
    const cls = classifyArchive(outerNames);

    let gameBlob: Blob = file;
    let inner = outer;
    if (cls.kind === 'web-export') {
      const gz = find(outer, `${cls.prefix}game.zip`)!;
      onProgress(0.05, 'Unpacking game.zip');
      gameBlob = await readEntryBlob(file, gz);
      inner = await readZipEntries(gameBlob);
    }
    const innerNames = inner.map((e) => e.name);
    const readText = async (name: string) => {
      const e = find(inner, name);
      return e ? readEntryText(gameBlob, e) : null;
    };
    const plan = planImport({
      outerNames,
      innerNames,
      scriptVersion: await readText('game/script_version.txt'),
      remoteList: await readText('game/renpyweb_remote_files.txt'),
    });
    if (!plan.ok) return fail(plan.code, plan.message);

    onProgress(0.15, 'Checking the game');
    const id = await hashBlob(gameBlob);
    const existing = await getGame(id);
    if (existing) return { ok: true, game: existing };

    const sizes = plan.remote.map((r) => find(outer, r.entry)!.size);
    await checkSpace(gameBlob.size + sizes.reduce((a, b) => a + b, 0));

    const remote: Blob[] = [];
    for (let i = 0; i < plan.remote.length; i++) {
      onProgress(0.2 + (0.6 * i) / Math.max(plan.remote.length, 1), 'Unpacking game files');
      remote.push(await readEntryBlob(file, find(outer, plan.remote[i]!.entry)!));
    }

    const version = parseScriptVersion((await readText('game/script_version.txt')) ?? '') ?? '';
    const record: GameRecord = {
      id,
      name: displayName(fileName, id),
      size: gameBlob.size + remote.reduce((a, b) => a + b.size, 0),
      importedAt: Date.now(),
      engineVersion: version,
      kind: plan.kind,
      remoteFiles: plan.remote.map((r) => r.path),
    };
    onProgress(0.85, 'Saving on this device');
    await saveGame(record, { game: gameBlob, remote });
    onProgress(1, 'Done');
    return { ok: true, game: record };
  } catch (e) {
    if (e instanceof ZipError) return fail(e.code, e.message);
    if (e instanceof StoreError)
      return fail(
        e.code === 'storage-full' ? 'storage-full' : 'unknown',
        e.code === 'storage-full'
          ? 'Not enough free storage. Free some space (or keep this app’s data in Settings) and try again.'
          : e.message,
      );
    return fail('unknown', e instanceof Error ? e.message : 'The import failed.');
  }
}

function displayName(fileName: string, id: string): string {
  const base = fileName.replace(/\.zip$/i, '').trim();
  return !base || /^game$/i.test(base) ? `Game ${id.slice(0, 6)}` : base.slice(0, 80);
}
