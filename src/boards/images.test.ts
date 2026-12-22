import { describe, expect, it } from 'vitest';
import { fit, unused } from './images';

describe('pictures', () => {
  it('shrinks to the longest side, keeps the shape and never enlarges', () => {
    expect(fit(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fit(3000, 4000, 480)).toEqual({ w: 360, h: 480 });
    expect(fit(300, 200, 1600)).toEqual({ w: 300, h: 200 });
    expect(fit(9000, 2, 480)).toEqual({ w: 480, h: 1 });
  });

  it('cleans up only pictures that no card has', () => {
    const stored = [
      'boards/state',
      'boards/image/kept',
      'boards/thumb/kept',
      'boards/image/gone',
      'boards/thumb/gone',
      'image-cropping/gone',
      7,
    ];
    expect(unused(stored, new Set(['kept']))).toEqual(['boards/image/gone', 'boards/thumb/gone']);
  });
});
