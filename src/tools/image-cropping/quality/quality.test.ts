import { describe, expect, it } from 'vitest';
import { effectiveDpi, levelFor } from './dpi';
import { encodeUnderCap, setJpegDpi } from '../export/jpeg';

describe('dpi', () => {
  it('uses the worst axis and classifies thresholds', () => {
    expect(effectiveDpi(1200, 600, 4, 3)).toBe(200);
    expect(levelFor(200)).toBe('ok');
    expect(levelFor(199)).toBe('warn');
    expect(levelFor(150)).toBe('warn');
    expect(levelFor(149)).toBe('low');
  });
});

describe('jpeg', () => {
  const jfif = Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9,
  ]);
  const bare = Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0, 2, 0xff, 0xd9]);

  it('patches existing JFIF density to 300 dpi', () => {
    const out = setJpegDpi(jfif, 300);
    // JFIF APP0: version (11-12) untouched, units = dpi (13), X density (14-15), Y density (16-17)
    expect(Array.from(out.slice(11, 18))).toEqual([jfif[11], jfif[12], 1, 1, 44, 1, 44]);
    expect(out.length).toBe(jfif.length);
  });

  it('inserts a JFIF segment when missing and keeps the rest intact', () => {
    const out = setJpegDpi(bare, 300);
    expect(out.length).toBe(bare.length + 18);
    expect([out[0], out[1], out[2], out[3]]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect(Array.from(out.slice(20))).toEqual(Array.from(bare.slice(2)));
  });

  it('lowers quality until under the cap', async () => {
    const seen: number[] = [];
    const r = await encodeUnderCap(async (q) => {
      seen.push(q);
      return new Uint8Array(Math.round(q * 1000));
    }, 860);
    expect(seen).toEqual([0.92, 0.88, 0.84]);
    expect(r.quality).toBe(0.84);
  });
});
