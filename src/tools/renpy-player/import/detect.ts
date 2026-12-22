// Pure archive classification. Takes entry names only; decides what an import is and which parts
// of it are trusted. Imported HTML, JS, wasm and service workers are never used.
import type { ImportErrorCode } from '../types';
import { RUNTIME_VERSION } from '../runtime';
import { isSafePath } from './zip';

/** The runtime this build ships (docs/renpy-spike.md). */
export const PINNED_VERSION = RUNTIME_VERSION;

export type ArchiveKind = 'web-export' | 'bare' | 'desktop' | 'unknown';

export interface Classification {
  kind: ArchiveKind;
  /** Folder prefix shared by every entry ('' or 'name/'), stripped before looking at names. */
  prefix: string;
}

const RUNTIME_FILES = ['index.html', 'renpy.js', 'renpy-pre.js', 'renpy.wasm'];

function commonPrefix(names: string[]): string {
  const first = names.find((n) => n.includes('/'))?.split('/')[0];
  if (!first) return '';
  const p = `${first}/`;
  return names.every((n) => n.startsWith(p)) ? p : '';
}

/** Web export = outer zip with game.zip and runtime files; bare = the game.zip itself; desktop = a distribution. */
export function classifyArchive(names: string[]): Classification {
  for (const prefix of ['', commonPrefix(names)]) {
    const rel = new Set(
      names.filter((n) => n.startsWith(prefix)).map((n) => n.slice(prefix.length)),
    );
    const has = (n: string) => rel.has(n);
    const dir = (d: string) => [...rel].some((n) => n.startsWith(d));
    if (has('game.zip') && RUNTIME_FILES.some(has)) return { kind: 'web-export', prefix };
    if (has('main.py') && dir('renpy/') && dir('game/')) return { kind: 'bare', prefix };
    if (
      dir('renpy/') &&
      dir('game/') &&
      ([...rel].some((n) => /^[^/]+\.(sh|exe|py|app)$/i.test(n)) || dir('lib/'))
    )
      return { kind: 'desktop', prefix };
  }
  return { kind: 'unknown', prefix: '' };
}

/** "(8, 6, 2)" (the file Ren'Py writes) or "8.6.2" to "8.6.2"; null if unreadable. */
export function parseScriptVersion(text: string): string | null {
  const m = /^\s*\(?\s*(\d+)\s*[,.]\s*(\d+)\s*[,.]\s*(\d+)/.exec(text);
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
}

/**
 * game/renpyweb_remote_files.txt: pairs of lines, the path relative to game/ then a descriptor
 * ("image 1280,720", "music -"). Returns the safe paths, or the offending one.
 */
export function parseRemoteFiles(text: string): { paths: string[] } | { unsafe: string } {
  const lines = text.split(/\r?\n/);
  const paths: string[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const p = lines[i];
    if (!p) continue;
    if (!isSafePath(p) || p.endsWith('/')) return { unsafe: p };
    paths.push(p);
  }
  return { paths };
}

export interface ImportPlan {
  ok: true;
  kind: 'inzip' | 'web-export';
  /** Name of the inner game archive inside the outer one (web export only). */
  gameZipEntry: string;
  /** Progressive files to keep: path under game/ and the outer entry that holds it. */
  remote: { path: string; entry: string }[];
  /** Set when the game was built with another 8.x and the caller accepted that. */
  versionWarning?: string;
}
export interface ImportRefusal {
  ok: false;
  code: ImportErrorCode;
  message: string;
  /** Present for 'version-mismatch': the readable 8.x version found. */
  detectedVersion?: string;
}

export interface PlanInput {
  /** Names in the outer archive. */
  outerNames: string[];
  /** Names inside the game archive (the outer one itself for a bare import). */
  innerNames: string[];
  /** script_version.txt text from the game archive, if present. */
  scriptVersion: string | null;
  /** game/renpyweb_remote_files.txt text from the game archive, if present. */
  remoteList: string | null;
}

/** Decides whether the archive can be imported and exactly which parts are kept. */
export function planImport(
  input: PlanInput,
  opts: { allowVersion?: string } = {},
): ImportPlan | ImportRefusal {
  const outer = classifyArchive(input.outerNames);
  if (outer.kind === 'desktop')
    return {
      ok: false,
      code: 'desktop-distribution',
      message: 'This is a desktop distribution. Importing those is not supported yet.',
    };
  if (outer.kind === 'unknown')
    return {
      ok: false,
      code: 'not-web-export',
      message: "This does not look like a Ren'Py web export. Build one with Ren'Py's Web option.",
    };
  const prefix = outer.kind === 'web-export' ? outer.prefix : '';
  if (outer.kind === 'web-export') {
    const inner = classifyArchive(input.innerNames);
    if (inner.kind !== 'bare' || inner.prefix !== '')
      return {
        ok: false,
        code: 'not-web-export',
        message: "The game.zip inside this export is not a Ren'Py game archive.",
      };
  }

  const version = input.scriptVersion === null ? null : parseScriptVersion(input.scriptVersion);
  let versionWarning: string | undefined;
  if (version !== PINNED_VERSION) {
    if (version && /^8\./.test(version)) {
      if (opts.allowVersion !== version)
        return {
          ok: false,
          code: 'version-mismatch',
          detectedVersion: version,
          message: `Built with Ren'Py ${version}; this app runs ${PINNED_VERSION}. It may not work.`,
        };
      versionWarning = version;
    } else
      return {
        ok: false,
        code: 'unsupported-version',
        message: version
          ? `This game was built with Ren'Py ${version}; this app runs ${PINNED_VERSION}. Rebuild it with ${PINNED_VERSION}.`
          : `The game's Ren'Py version could not be read; this app runs ${PINNED_VERSION}.`,
      };
  }

  const list = input.remoteList === null ? { paths: [] } : parseRemoteFiles(input.remoteList);
  if ('unsafe' in list)
    return {
      ok: false,
      code: 'unsafe-path',
      message: `The game lists an unsafe file path: ${list.unsafe.slice(0, 80)}`,
    };

  if (outer.kind === 'bare') {
    if (list.paths.length > 0)
      return {
        ok: false,
        code: 'missing-remote-files',
        message:
          'This game keeps images or audio outside game.zip. Import the whole web export zip instead, or export with everything inside game.zip.',
      };
    return { ok: true, kind: 'inzip', gameZipEntry: '', remote: [], versionWarning };
  }

  const outerSet = new Set(input.outerNames);
  const remote: ImportPlan['remote'] = [];
  const missing: string[] = [];
  for (const path of list.paths) {
    const entry = `${prefix}game/${path}`;
    if (outerSet.has(entry)) remote.push({ path, entry });
    else missing.push(path);
  }
  if (missing.length > 0)
    return {
      ok: false,
      code: 'missing-remote-files',
      message: `The export is missing ${missing.length} game file(s), for example ${missing[0]}. Zip the whole web export folder, game/ included.`,
    };
  return {
    ok: true,
    kind: 'web-export',
    gameZipEntry: `${prefix}game.zip`,
    remote,
    versionWarning,
  };
}
