// Import pipeline: read the ZIP directory, classify, pull out ONLY game.zip and game/** (never the
// export's HTML, JS or wasm), hash, check space and store. Failures become an ImportResult.
import {
  checkSpace,
  getGame,
  hashBlob,
  saveCover,
  saveGame,
  StoreError,
  updateGame,
} from '../store';
import type { GameRecord, ImportErrorCode, ImportResult } from '../types';
import { coverCandidates } from './cover';
import { resizeCover } from './coverImage';
import { extractTitle } from './title';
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
  opts: { allowVersion?: string } = {},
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
    const scriptVersion = await readText('game/script_version.txt');
    const plan = planImport(
      {
        outerNames,
        innerNames,
        scriptVersion,
        remoteList: await readText('game/renpyweb_remote_files.txt'),
      },
      opts,
    );
    if (!plan.ok)
      return {
        ok: false,
        code: plan.code,
        message: plan.message,
        ...(plan.detectedVersion ? { detectedVersion: plan.detectedVersion } : {}),
      };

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

    const name = displayName(fileName, id);
    const title = cls.kind === 'web-export' ? await readTitle(file, outer, cls.prefix) : null;
    const version = parseScriptVersion(scriptVersion ?? '') ?? '';
    const record: GameRecord = {
      id,
      name,
      ...(title && title !== name ? { title } : {}),
      size: gameBlob.size + remote.reduce((a, b) => a + b.size, 0),
      importedAt: Date.now(),
      engineVersion: version,
      kind: plan.kind,
      remoteFiles: plan.remote.map((r) => r.path),
      ...(plan.versionWarning ? { versionWarning: plan.versionWarning } : {}),
    };
    onProgress(0.85, 'Saving on this device');
    await saveGame(record, { game: gameBlob, remote });
    onProgress(0.95, 'Finding a cover');
    const hasCover = await storeCover(record, { file, outer, gameBlob, inner, cls });
    onProgress(1, 'Done');
    return { ok: true, game: hasCover ? { ...record, hasCover } : record };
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

/** index.html as text only (never parsed or run); null when absent, huge or without a title. */
async function readTitle(file: Blob, outer: ZipEntry[], prefix: string): Promise<string | null> {
  try {
    const e = find(outer, `${prefix}index.html`);
    if (!e || e.size > 2 * 1024 * 1024) return null;
    return extractTitle(await readEntryText(file, e));
  } catch {
    return null;
  }
}

/** Best effort: a missing or unreadable cover never fails the import. */
async function storeCover(
  record: GameRecord,
  src: {
    file: Blob;
    outer: ZipEntry[];
    gameBlob: Blob;
    inner: ZipEntry[];
    cls: { kind: string; prefix: string };
  },
): Promise<boolean> {
  try {
    const list = coverCandidates(
      src.outer.map((e) => e.name),
      src.inner.map((e) => e.name),
      src.cls.prefix,
      src.cls.kind === 'web-export',
    );
    for (const c of list) {
      const from = c.from === 'outer' ? src : { file: src.gameBlob, outer: src.inner };
      const entry = find(from.outer, c.name);
      if (!entry || entry.size > 16 * 1024 * 1024) continue;
      const small = await resizeCover(
        await readEntryBlob(from.file, entry).catch(() => new Blob()),
      );
      if (!small) continue;
      await saveCover(record.id, small);
      await updateGame(record.id, { hasCover: true });
      return true;
    }
  } catch {
    /* no cover */
  }
  return false;
}
