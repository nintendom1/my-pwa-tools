// Pure batch queue: runs files one after another; one failure never stops the rest.
import type { ImportResult } from '../types';

export interface QueueLine {
  name: string;
  /** 'imported' | 'already' for successes, 'failed' with the readable message otherwise. */
  status: 'imported' | 'already' | 'failed' | 'skipped';
  message: string;
}

export interface QueueDeps<F> {
  nameOf: (f: F) => string;
  /** Runs one file; may ask the user (version mismatch) and return the final result, or null to skip. */
  run: (f: F, index: number, total: number) => Promise<ImportResult | null>;
  /** True when the game was already stored before this import. */
  wasThere: (r: Extract<ImportResult, { ok: true }>) => boolean;
}

export async function runQueue<F>(files: F[], d: QueueDeps<F>): Promise<QueueLine[]> {
  const lines: QueueLine[] = [];
  for (let i = 0; i < files.length; i++) {
    const name = d.nameOf(files[i]!);
    try {
      const r = await d.run(files[i]!, i, files.length);
      if (!r) lines.push({ name, status: 'skipped', message: 'Skipped.' });
      else if (r.ok)
        lines.push(
          d.wasThere(r)
            ? { name, status: 'already', message: 'Already in your library.' }
            : { name, status: 'imported', message: 'Imported.' },
        );
      else lines.push({ name, status: 'failed', message: r.message });
    } catch (e) {
      lines.push({
        name,
        status: 'failed',
        message: e instanceof Error ? e.message : 'The import failed.',
      });
    }
  }
  return lines;
}
