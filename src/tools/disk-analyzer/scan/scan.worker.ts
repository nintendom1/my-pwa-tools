/// <reference lib="webworker" />
// Runs the scan, detection, header probes and hashing off the main thread so the UI never freezes.
import { FsaDir } from '../fs/fsaSource';
import { fileListDir } from '../fs/memorySource';
import type { Progress, ScanMeta, Settings, Snapshot } from '../types';
import { analyze } from './analyze';
import type { Scanner } from './scanner';

export type WorkerIn =
  | {
      type: 'scan';
      rootName: string;
      source: ScanMeta['source'];
      settings: Settings;
      previous: Snapshot | null;
      handle?: FileSystemDirectoryHandle;
      files?: File[];
    }
  | { type: 'resume' }
  | { type: 'cancel' };

export type WorkerOut =
  | { type: 'progress'; p: Progress }
  | { type: 'done'; snapshot: Snapshot; resumable: boolean }
  | { type: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let ctrl: AbortController | null = null;
let scanner: Scanner | null = null;
let last: Extract<WorkerIn, { type: 'scan' }> | null = null;
let lastFs: ReturnType<typeof fileListDir> | FsaDir | null = null;

async function run(msg: Extract<WorkerIn, { type: 'scan' }>) {
  ctrl = new AbortController();
  try {
    const fs = lastFs!;
    const { snapshot, scanner: sc } = await analyze({
      fs,
      rootName: msg.rootName,
      source: msg.source,
      settings: msg.settings,
      previous: msg.previous,
      signal: ctrl.signal,
      scanner: scanner ?? undefined,
      onProgress: (p) => ctx.postMessage({ type: 'progress', p } satisfies WorkerOut),
    });
    scanner = snapshot.meta.status === 'cancelled' ? sc : null;
    ctx.postMessage({ type: 'done', snapshot, resumable: scanner !== null } satisfies WorkerOut);
  } catch (e) {
    ctx.postMessage({
      type: 'error',
      message: (e as Error).message || 'Scan failed',
    } satisfies WorkerOut);
  }
}

ctx.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data;
  if (m.type === 'cancel') ctrl?.abort();
  else if (m.type === 'scan') {
    scanner = null;
    last = m;
    lastFs = m.handle ? new FsaDir(m.handle) : fileListDir(m.files ?? []);
    void run(m);
  } else if (m.type === 'resume' && last && scanner) void run(last);
};
