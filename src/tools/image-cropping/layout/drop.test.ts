import { describe, expect, it } from 'vitest';
import { dropAction } from './drop';

describe('external drop', () => {
  it('appends while there is a free slot, even when dropped on a photo', () => {
    expect(dropAction(4, 9, 1, 2)).toEqual({ kind: 'append' });
  });
  it('replaces only a single file dropped on a photo when the grid is full', () => {
    expect(dropAction(9, 9, 1, 3)).toEqual({ kind: 'replace', index: 3 });
    expect(dropAction(9, 9, 2, 3)).toEqual({ kind: 'append' });
    expect(dropAction(9, 9, 1, -1)).toEqual({ kind: 'append' });
  });
});
