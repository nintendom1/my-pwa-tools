import { describe, expect, it } from 'vitest';
import { buildToolReports, formatBytes, toolDataBytes, toolReadiness } from './report';
import type { OfflineExtra, RawEntry, ToolOffline } from './types';

const extra = (id: string): OfflineExtra => ({
  id,
  label: id.toUpperCase(),
  cacheName: id,
  urls: () => Promise.resolve([]),
});

describe('formatBytes', () => {
  it('formats sizes and unknown', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(12_000)).toBe('12 KB');
    expect(formatBytes(1_500_000)).toBe('1.5 MB');
    expect(formatBytes('unknown')).toBe('Unknown');
  });
});

describe('toolReadiness', () => {
  it('is ready only with a complete precache and every extra cached', () => {
    expect(toolReadiness(true, [], new Set())).toBe('ready');
    expect(toolReadiness(true, [extra('a')], new Set(['a']))).toBe('ready');
    expect(toolReadiness(true, [extra('a'), extra('b')], new Set(['a']))).toBe('needs-download');
    expect(toolReadiness(false, [], new Set())).toBe('needs-download');
  });

  it('falls back to unknown when a probe is missing', () => {
    expect(toolReadiness(null, [], null)).toBe('unknown');
    expect(toolReadiness(true, [extra('a')], null)).toBe('unknown');
  });
});

describe('per-tool data', () => {
  const storage: ToolOffline['storage'] = { idbKeyPrefixes: ['mine/'], cacheNames: ['mine-cache'] };
  const entries: RawEntry[] = [
    { kind: 'idb', key: 'mine/a', bytes: 100 },
    { kind: 'idb', key: 'other/a', bytes: 5000 },
    { kind: 'cache', key: 'mine-cache', bytes: 20 },
    { kind: 'cache', key: 'heic-decoder', bytes: 900 },
    { kind: 'localStorage', key: 'mine/a', bytes: 7 },
  ];

  it('counts only declared storage', () => {
    expect(toolDataBytes(storage, entries)).toBe(120);
    expect(toolDataBytes(undefined, entries)).toBe(0);
    expect(toolDataBytes(storage, null)).toBe('unknown');
  });

  it('builds a report per tool', () => {
    const tools = [{ id: 't', offline: { extras: [extra('x')], storage } }, { id: 'plain' }];
    const [t, plain] = buildToolReports(tools, true, new Map(), entries);
    expect(t).toMatchObject({ readiness: 'needs-download', missingExtras: ['X'], dataBytes: 120 });
    expect(plain).toMatchObject({ readiness: 'ready', missingExtras: [], dataBytes: 0 });
  });
});
