// File System Access API implementation of FsDir. Read-only: only getFile/getFileHandle and
// directory iteration are used. (A unit test greps this tool's source for mutating calls.)
import type { FsDir, FsEntry } from './source';

/** Minimal typings: lib.dom doesn't ship the picker or permission APIs. */
export interface FsaDirHandle extends FileSystemDirectoryHandle {
  queryPermission?(d: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(d: { mode: 'read' }): Promise<PermissionState>;
}
declare global {
  interface Window {
    showDirectoryPicker?: (o?: { mode?: 'read'; id?: string }) => Promise<FsaDirHandle>;
  }
}

export const supportsFsa = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export class FsaDir implements FsDir {
  constructor(readonly handle: FileSystemDirectoryHandle) {}

  async *entries(): AsyncIterable<FsEntry> {
    for await (const [name, h] of this.handle.entries()) {
      if (h.kind === 'directory') {
        yield { kind: 'dir', name, dir: new FsaDir(h as FileSystemDirectoryHandle) };
      } else {
        const fh = h as FileSystemFileHandle;
        yield {
          kind: 'file',
          name,
          stat: async () => {
            const f = await fh.getFile();
            return { size: f.size, mtime: f.lastModified };
          },
        };
      }
    }
  }

  async read(name: string, start: number, length: number): Promise<Uint8Array> {
    const f = await (await this.handle.getFileHandle(name)).getFile();
    return new Uint8Array(await f.slice(start, start + length).arrayBuffer());
  }

  async sameAs(other: FsDir): Promise<boolean> {
    return other instanceof FsaDir && this.handle.isSameEntry(other.handle);
  }
}

/** Opens the folder picker (user gesture required). Read-only access. */
export async function pickDirectory(): Promise<FsaDirHandle | null> {
  if (!window.showDirectoryPicker) return null;
  try {
    return await window.showDirectoryPicker({ mode: 'read', id: 'disk-analyzer' });
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return null;
    throw e;
  }
}

export async function hasPermission(h: FsaDirHandle, ask: boolean): Promise<boolean> {
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
  if (!ask || !h.requestPermission) return false;
  return (await h.requestPermission({ mode: 'read' })) === 'granted';
}
