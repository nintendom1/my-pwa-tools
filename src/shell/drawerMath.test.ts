import { describe, expect, it } from 'vitest';
import { progressFrom, shouldOpen } from './drawerMath';

describe('drawer math', () => {
  it('clamps progress to [0,1]', () => {
    expect(progressFrom(false, -50, 300)).toBe(0);
    expect(progressFrom(false, 900, 300)).toBe(1);
    expect(progressFrom(true, -150, 300)).toBeCloseTo(0.5);
  });

  it('opens past 40% and closes when dragged 40% back', () => {
    expect(shouldOpen(0.41, 0, false)).toBe(true);
    expect(shouldOpen(0.39, 0, false)).toBe(false);
    expect(shouldOpen(0.59, 0, true)).toBe(false);
    expect(shouldOpen(0.61, 0, true)).toBe(true);
  });

  it('lets a fast flick override position', () => {
    expect(shouldOpen(0.05, 0.9, false)).toBe(true);
    expect(shouldOpen(0.95, -0.9, true)).toBe(false);
  });
});
