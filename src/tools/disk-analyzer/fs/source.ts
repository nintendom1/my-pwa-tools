// Filesystem abstraction. The scanner and probes only see these interfaces, so the same code runs
// against the File System Access API, a <input webkitdirectory> file list, and synthetic trees
// (tests and demo). Nothing here can write: there is deliberately no mutating method.

export type FsEntry =
  | { kind: 'dir'; name: string; dir: FsDir }
  | { kind: 'file'; name: string; stat: () => Promise<{ size: number; mtime: number }> };

export interface FsDir {
  /** May throw (permission revoked, locked folder): the scanner records it and moves on. */
  entries(): AsyncIterable<FsEntry>;
  /** Reads a byte range of a child file. Used only for headers, never whole large files. */
  read(name: string, start: number, length: number): Promise<Uint8Array>;
  /** True when both refer to the same directory (loop detection). */
  sameAs(other: FsDir): Promise<boolean>;
}
