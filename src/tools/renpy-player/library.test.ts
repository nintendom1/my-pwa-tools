import { describe, expect, it } from 'vitest';
import { coverCandidates, initials, sniffRaster } from './import/cover';
import { extractTitle } from './import/title';
import { parseViewPrefs, sortGames } from './ui/sort';
import type { GameRecord } from './types';

describe('coverCandidates', () => {
  it('ranks the export files before game/gui, outer remote files before game.zip', () => {
    const outer = [
      'g/web-icon.png',
      'g/icons/icon-512x512.png',
      'g/web-presplash.jpg',
      'g/web-presplash.svg',
      'g/game/gui/main_menu.png',
      'g/game.zip',
    ];
    const inner = ['game/gui/main_menu.png', 'game/gui/window_icon.png'];
    expect(coverCandidates(outer, inner, 'g/', true).map((c) => `${c.from}:${c.name}`)).toEqual([
      'outer:g/web-presplash.jpg',
      'outer:g/icons/icon-512x512.png',
      'outer:g/web-icon.png',
      'outer:g/game/gui/main_menu.png',
      'inner:game/gui/window_icon.png',
    ]);
  });

  it('uses only game/gui inside a bare game.zip and never svg', () => {
    expect(coverCandidates(['web-icon.png'], ['game/gui/window_icon.png'], '', false)).toEqual([
      { from: 'inner', name: 'game/gui/window_icon.png' },
    ]);
    expect(sniffRaster(new TextEncoder().encode('<svg xmlns='))).toBeNull();
    expect(sniffRaster(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toBe('png');
    expect(initials('the great game')).toBe('TG');
  });
});

describe('extractTitle', () => {
  it('reads and decodes a plain title', () => {
    expect(extractTitle('<html><head><TITLE> My &amp; Game\n</title>')).toBe('My & Game');
    expect(extractTitle('<html></html>')).toBeNull();
  });

  it('never returns markup from hostile input', () => {
    const t = extractTitle(
      '<title>&lt;img src=x onerror=alert(1)&gt;<script>x()</script>Hi</title>',
    );
    expect(t).not.toMatch(/[<>]/);
    expect(extractTitle('<title><b>Bold</b>&#60;i&#62;</title>')).not.toMatch(/[<>]/);
    expect(extractTitle(`<title>${'a'.repeat(500)}</title>`)!.length).toBeLessThanOrEqual(80);
  });

  it('drops direction overrides and lone surrogates', () => {
    expect(extractTitle('<title>ab\u202ecd&#xD800;ef</title>')).toBe('ab cd ef');
  });
});

const g = (id: string, o: Partial<GameRecord>): GameRecord => ({
  id,
  name: id,
  size: 1,
  importedAt: 1,
  engineVersion: '8.6.2',
  kind: 'web-export',
  remoteFiles: [],
  ...o,
});

describe('sortGames', () => {
  const list = [
    g('b', { importedAt: 3, size: 5, lastPlayedAt: 10 }),
    g('a', { importedAt: 1, size: 9, title: 'Zed' }),
    g('c', { importedAt: 2, size: 7, lastPlayedAt: 20 }),
  ];
  const ids = (k: Parameters<typeof sortGames>[1]) => sortGames(list, k).map((x) => x.id);
  it('orders by each key without mutating', () => {
    expect(ids('recent')).toEqual(['c', 'b', 'a']);
    expect(ids('name')).toEqual(['b', 'c', 'a']);
    expect(ids('added')).toEqual(['b', 'c', 'a']);
    expect(ids('size')).toEqual(['a', 'c', 'b']);
    expect(list[0]!.id).toBe('b');
  });
  it('falls back to defaults for bad stored prefs', () => {
    expect(parseViewPrefs('{"view":"x","sort":"y"}')).toEqual({ view: 'grid', sort: 'recent' });
    expect(parseViewPrefs('{"view":"list","sort":"size"}')).toEqual({ view: 'list', sort: 'size' });
  });
});
