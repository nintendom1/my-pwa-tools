import { describe, expect, it } from 'vitest';
import { motionTokens } from '../../motion/tokens';
import { parseSettings } from '../../shell/settings';
import { applyPreset, exportJson, importJson, parsePresets } from './presets';

describe('stored and imported values', () => {
  it('ignores corrupt storage', () => {
    expect(parsePresets('{nope')).toEqual({});
    expect(parseSettings('{nope')).toEqual({ reducedMotion: false });
    expect(parseSettings('{"version":1,"reducedMotion":"yes"}')).toEqual({ reducedMotion: false });
  });

  it('clamps numbers and drops junk', () => {
    const raw = JSON.stringify({
      version: 1,
      presets: { wild: { blinkMs: 99999, blurPx: 'big', evil: 1 } },
    });
    expect(parsePresets(raw)).toEqual({ wild: { blinkMs: 800 } });
  });

  it('round-trips an export without touching production tokens', () => {
    const tuned = applyPreset({ blurPx: 3 });
    expect(applyPreset(importJson(exportJson(tuned))!)).toEqual(tuned);
    expect(motionTokens.loading.blurPx).toBe(17);
    expect(importJson('{"hello":1}')).toBeNull();
  });
});
