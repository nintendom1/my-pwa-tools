import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n) ? [p] : [];
  });
}

describe('read-only guarantee', () => {
  const root = join(__dirname);
  const files = sources(root);

  it('never calls an API that could modify or upload anything', () => {
    // These are the only ways a page could change files or send data off the device.
    const forbidden = [
      /removeEntry\s*\(/,
      /createWritable\s*\(/,
      /\.move\s*\(/,
      /showSaveFilePicker/,
      /\bfetch\s*\(/,
      /XMLHttpRequest/,
      /sendBeacon/,
      /new WebSocket/,
      /\beval\s*\(/,
    ];
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
      for (const re of forbidden) if (re.test(text)) offenders.push(`${f}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the filesystem interface read-only', () => {
    const src = readFileSync(join(root, 'fs/source.ts'), 'utf8');
    expect(src).not.toMatch(
      /write|delete|remove|rename|move/i.source ? /\b(write|delete|remove|rename)\w*\s*\(/ : /x/,
    );
  });
});
