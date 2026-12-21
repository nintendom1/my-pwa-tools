import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedExtras, isUsableResponse } from './probes';
import {
  buildSizeSegments,
  buildToolReports,
  formatBytes,
  toolDataBytes,
  toolReadiness,
} from './report';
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

  it('is unavailable without an active service worker, even with nothing to download', () => {
    expect(toolReadiness(false, [], new Set(), false)).toBe('unavailable');
    expect(toolReadiness(false, [extra('a')], new Set(), false)).toBe('unavailable');
    expect(toolReadiness(false, [], new Set(), true)).toBe('needs-download');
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

  it("adds the caches of a tool's extras to its offline bytes", () => {
    const tools = [{ id: 't', offline: { extras: [extra('heic-decoder')], storage } }];
    const [t] = buildToolReports(tools, true, new Map(), entries);
    expect(t).toMatchObject({ dataBytes: 120, offlineBytes: 1020 });
    expect(buildToolReports(tools, true, new Map(), null)[0]?.offlineBytes).toBe('unknown');
  });
});

describe('buildSizeSegments', () => {
  const r = (toolId: string, offlineBytes: number | 'unknown') => ({ toolId, offlineBytes });

  it('sums to 100%, sorts by size and merges tiny segments into Other', () => {
    const segs = buildSizeSegments(
      [r('a', 300), r('b', 5), r('c', 4), r('empty', 0), r('bad', 'unknown')],
      700,
      { a: 'Alpha' },
    );
    expect(segs.map((s) => s.id)).toEqual(['app', 'a', 'other']);
    expect(segs[1]?.label).toBe('Alpha');
    expect(segs[2]?.bytes).toBe(9);
    expect(segs.reduce((sum, s) => sum + s.fraction, 0)).toBeCloseTo(1);
  });

  it('is empty when nothing has a size', () => {
    expect(buildSizeSegments([r('a', 0)], null)).toEqual([]);
  });
});

describe('cached extras validation', () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubCache = (res: Response) => {
    const deleted: string[] = [];
    const cache = {
      match: () => Promise.resolve(res),
      delete: (u: string) => (deleted.push(u), Promise.resolve(true)),
    };
    vi.stubGlobal('window', { caches: {} });
    vi.stubGlobal('caches', {
      has: () => Promise.resolve(true),
      open: () => Promise.resolve(cache),
    });
    return deleted;
  };
  const withUrl = { ...extra('dec'), urls: () => Promise.resolve(['https://x/dec.wasm']) };

  it('treats a cached HTML page as missing and evicts it', async () => {
    const html = new Response('<html>', { headers: { 'content-type': 'text/html' } });
    const deleted = stubCache(html);
    expect([...((await cachedExtras([withUrl])) ?? [])]).toEqual([]);
    expect(deleted).toEqual(['https://x/dec.wasm']);
  });

  it('accepts a real file', async () => {
    stubCache(new Response('x', { headers: { 'content-type': 'application/wasm' } }));
    expect([...((await cachedExtras([withUrl])) ?? [])]).toEqual(['dec']);
  });

  it('rejects errors and html in isUsableResponse', () => {
    expect(isUsableResponse(new Response('x', { status: 404 }))).toBe(false);
    expect(isUsableResponse(new Response('x', { headers: { 'content-type': 'Text/HTML' } }))).toBe(
      false,
    );
    expect(isUsableResponse(new Response('x'))).toBe(true);
  });
});
