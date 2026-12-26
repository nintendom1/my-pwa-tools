import { describe, expect, it } from 'vitest';
import { categories } from './categories';
import { parsePhrase, step } from './phrases';

describe('phrases', () => {
  it('covers the part in brackets, wherever it is', () => {
    expect(parsePhrase('You deserve to be [loved]')).toEqual({
      before: 'You deserve to be ',
      hidden: 'loved',
      after: '',
    });
    expect(parsePhrase('Go to [the beach] with me')).toEqual({
      before: 'Go to ',
      hidden: 'the beach',
      after: ' with me',
    });
  });

  it.each([
    'No brackets',
    'Empty []',
    'Blank [ ]',
    '[Two] of [them]',
    'Never [closed',
    '[[Twice]]',
  ])('names a phrase it cannot read: %s', (line) => expect(() => parsePhrase(line)).toThrow(line));

  it('goes around at both ends', () => {
    expect(step(18, 1, 19)).toBe(0);
    expect(step(0, -1, 19)).toBe(18);
    expect(step(0, 1, 1)).toBe(0);
  });
});

describe('categories', () => {
  it('have their own ids', () => {
    const ids = categories.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(categories.map((c) => [c.id, c] as const))('%s can be shown', (_, { name, phrases }) => {
    expect(name).not.toBe('');
    expect(phrases.length).toBeGreaterThan(0);
    phrases.forEach(parsePhrase);
  });
});
