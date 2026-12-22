import { describe, expect, it } from 'vitest';
import { buildReport, parseStoredLog, plain, stamp } from './report';

describe('crash report', () => {
  it('reads stored logs, old ones included, and ignores junk', () => {
    expect(parseStoredLog('["a"]')).toEqual({ gameId: '', lines: ['a'] });
    expect(parseStoredLog('{"gameId":"g","reason":"x","lines":["a"]}')).toEqual({
      gameId: 'g',
      reason: 'x',
      lines: ['a'],
    });
    for (const junk of [null, '', '[]', 'null', '{"gameId":1,"lines":[]}', '{bad'])
      expect(parseStoredLog(junk)).toBeNull();
  });

  it('stamps lines and says plainly when no error was reported', () => {
    expect(plain('\u001b[97mNameError\u001b[0m: x')).toBe('NameError: x');
    expect(stamp('x', 3_725_000)).toBe('62:05 x');
    const ctx = { app: '1 (abc)', engine: '8.6.2', device: 'UA', screen: '1x1' };
    const game = { name: 'n', title: 'T', size: 2e6, engineVersion: '8.6.2' };
    const killed = buildReport(game, { gameId: 'g', lines: ['0:01 last'] }, ctx);
    expect(killed).toContain('T (2 MB');
    expect(killed).toContain('Ended: no error was reported');
    expect(killed.endsWith('\n0:01 last')).toBe(true);
    expect(buildReport(game, { gameId: 'g', reason: 'boom', lines: [] }, ctx)).toContain(
      'Ended: boom',
    );
  });
});
