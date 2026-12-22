import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PINNED_VERSION } from './import/detect';
import { RUNTIME_BYTES, RUNTIME_CACHE_NAME, RUNTIME_FILES, RUNTIME_VERSION } from './runtime';

// The lock file is read from disk here, independent of runtime.ts, so a stale copy goes red.
const lock = JSON.parse(readFileSync('scripts/renpy/runtime.lock.json', 'utf8')) as {
  version: string;
  files: string[];
};

describe('runtime.ts', () => {
  it('matches scripts/renpy/runtime.lock.json and is the only version source', () => {
    expect(RUNTIME_VERSION).toBe(lock.version);
    expect(RUNTIME_FILES).toEqual(lock.files);
    expect(RUNTIME_CACHE_NAME).toBe(`renpy-runtime-${lock.version}`);
    expect(PINNED_VERSION).toBe(lock.version);
    expect(RUNTIME_BYTES).toBeGreaterThan(0);
  });
});
