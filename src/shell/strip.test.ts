import { describe, expect, it } from 'vitest';
import { stripSide } from './strip';

describe('strip beside the camera', () => {
  it.each([
    ['iPhone Duo, closed or open in landscape', 0, 84, 'right'],
    ['iPhone Duo, turned the other way', 84, 0, 'left'],
    ['iPhone Duo, open and upright', 0, 0, null],
    ['another iPhone in landscape', 59, 59, null],
    ['a notch on one side only', 44, 0, null],
  ] as const)('%s', (_, left, right, side) => {
    expect(stripSide(left, right)).toBe(side);
  });
});
