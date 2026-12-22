// Contract types for the Ren'Py player tool (types only, no runtime code).

/** How the stored game archive was obtained. */
export type GameKind = 'inzip' | 'web-export';

/** One imported game as stored on the device. */
export interface GameRecord {
  /** Content hash of the stored game archive. */
  id: string;
  /** Display name. */
  name: string;
  /** Stored size in bytes. */
  size: number;
  /** Import time, ms since epoch. */
  importedAt: number;
  /** Ren'Py version the game was built with. */
  engineVersion: string;
  /** 'inzip' = bare game.zip; 'web-export' = whole export, only game.zip + game/** were kept. */
  kind: GameKind;
  /** Paths from renpyweb_remote_files.txt that the runtime fetches as game/<path>. */
  remoteFiles: string[];
  /** Optional fields below are written by later features; old records read fine without them. */
  /** Display title, when it differs from `name`. */
  title?: string;
  /** Last time the game was started, ms since epoch. */
  lastPlayedAt?: number;
  /** Total visible play time in ms. */
  playMs?: number;
  /** A cover image is stored beside the payload. */
  hasCover?: boolean;
  /** Set when the game was built with a different Ren'Py 8.x than the runtime. */
  versionWarning?: string;
}

/** Why an import was refused. */
export type ImportErrorCode =
  | 'not-a-zip'
  | 'malformed'
  | 'unsafe-path'
  | 'duplicate-entry'
  | 'too-many-entries'
  | 'too-large-expansion'
  | 'not-web-export'
  | 'desktop-distribution'
  | 'unsupported-version'
  | 'version-mismatch'
  | 'missing-remote-files'
  | 'storage-full'
  | 'unknown';

/** Outcome of an import attempt. */
export type ImportResult =
  | { ok: true; game: GameRecord }
  | { ok: false; code: ImportErrorCode; message: string; detectedVersion?: string };

/** Where a play session is. */
export type SessionPhase = 'importing' | 'launching' | 'running';

/** Marker kept in localStorage while a session is live; cleared on clean exit. */
export interface SessionMarker {
  gameId: string;
  phase: SessionPhase;
  /** Consecutive unclean endings for this game. */
  crashes: number;
}

/** Messages from the host page (iframe) to the shell. */
export type HostMessage =
  | { type: 'ready' }
  | { type: 'started' }
  | { type: 'log'; line: string }
  | { type: 'abort'; reason: string }
  | { type: 'error'; message: string }
  | { type: 'heartbeat' }
  | { type: 'webglcontextlost' }
  | { type: 'saved' }
  | { type: 'progress'; value?: number; text: string };

/** Messages from the shell to the host page. */
export type ShellMessage = { type: 'sync' } | { type: 'key'; key: 'Escape' };
