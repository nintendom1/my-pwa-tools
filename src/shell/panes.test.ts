import { describe, expect, it } from 'vitest';
import { hasRoom, settle } from './panes';

describe('room for two sides', () => {
  const none = { left: 0, right: 0 };
  it.each([
    ['iPhone Duo open in landscape', 951, 669, { left: 0, right: 84 }, true],
    ['iPhone Duo open and upright', 669, 869, none, true],
    ['iPhone Duo closed and upright', 466, 678, { left: 0, right: 84 }, false],
    ['iPhone Duo closed in landscape', 678, 466, { left: 84, right: 0 }, false],
    ['iPhone upright', 402, 812, none, false],
    ['iPhone in landscape', 874, 402, { left: 62, right: 62 }, true],
    ['desktop', 1280, 800, none, true],
  ])('%s', (_, width, height, insets, room) => {
    expect(hasRoom({ width, height }, insets)).toBe(room);
  });
});

describe('letting go of the divider', () => {
  it('snaps when close to a half or a third', () => {
    expect(settle(0.47, 1200, 'row')).toBe(1 / 2);
    expect(settle(0.7, 1200, 'row')).toBe(2 / 3);
    expect(settle(0.42, 1200, 'row')).toBe(0.42);
  });
  it('keeps both sides usable, so a third may not be on offer', () => {
    expect(settle(0.3, 800, 'row')).toBe(300 / 800);
    expect(settle(0.66, 700, 'row')).toBeCloseTo(1 - 300 / 700);
  });
  it('closes the side it is dragged onto', () => {
    expect(settle(0.05, 1000, 'row')).toBe('first');
    expect(settle(0.95, 1000, 'column')).toBe('second');
  });
});
