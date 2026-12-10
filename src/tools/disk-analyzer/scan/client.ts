import type { Progress, ScanMeta, Settings, Snapshot } from '../types';
import type { WorkerIn, WorkerOut } from './scan.worker';

export interface ScanArgs {
  rootName: string;
  source: ScanMeta['source'];
  settings: Settings;
  previous: Snapshot | null;
  handle?: FileSystemDirectoryHandle;
  files?: File[];
}

export interface ScanResult {
  snapshot: Snapshot;
  /** A cancelled scan can be continued while this page stays open. */
  resumable: boolean;
}

/** Main-thread wrapper around the scan worker: progress, cancel, resume. */
export class ScanClient {
  private worker: Worker | null = null;

  constructor(private readonly onProgress: (p: Progress) => void) {}

  private run(msg: WorkerIn): Promise<ScanResult> {
    this.worker ??= new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
    const w = this.worker;
    return new Promise((resolve, reject) => {
      const done = () => {
        w.removeEventListener('message', onMsg);
        w.removeEventListener('error', onErr);
      };
      const onMsg = (e: MessageEvent<WorkerOut>) => {
        const d = e.data;
        if (d.type === 'progress') this.onProgress(d.p);
        else if (d.type === 'done') {
          done();
          if (!d.resumable) this.dispose();
          resolve({ snapshot: d.snapshot, resumable: d.resumable });
        } else {
          done();
          this.dispose();
          reject(new Error(d.message));
        }
      };
      const onErr = () => {
        done();
        this.dispose();
        reject(new Error('The scan worker stopped unexpectedly'));
      };
      w.addEventListener('message', onMsg);
      w.addEventListener('error', onErr);
      w.postMessage(msg);
    });
  }

  start(args: ScanArgs): Promise<ScanResult> {
    this.dispose();
    return this.run({ type: 'scan', ...args });
  }

  resume(): Promise<ScanResult> {
    return this.run({ type: 'resume' });
  }

  cancel(): void {
    this.worker?.postMessage({ type: 'cancel' } satisfies WorkerIn);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
