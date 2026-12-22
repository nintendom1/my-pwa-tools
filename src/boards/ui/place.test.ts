import { describe, expect, it } from 'vitest';
import { applyToCard } from '../model/ops';
import type { Card } from '../model/types';
import { byOrder, defaultBoard } from '../model/view';
import { moveCard, reorder, stepCard } from './place';

let n = 0;
const board = defaultBoard(() => `id${n++}`, 'Demo', 0);
const [a, b] = board.columns.map((c) => c.id) as [string, string];
const me = { name: 'Sam', robot: false };
const make = (uid: string, columnId: string, order: number): Card =>
  applyToCard(
    undefined,
    { type: 'card.create', at: 1, card: { uid, boardUid: board.uid, title: uid, columnId, order } },
    me,
  );
/** Applies a move the way the store does and returns the column's cards in order. */
function after(cards: Card[], ...move: [uid: string, column: string, next: string | null]) {
  const changes = moveCard(board, cards, ...move);
  const moved = cards.map((c) =>
    changes
      .filter((x) => x.type === 'card.update' && x.cardUid === c.uid)
      .reduce((card, x) => applyToCard(card, { ...x, at: 2 }, me), c),
  );
  return moved.sort(byOrder);
}
const names = (cards: Card[], column: string) =>
  cards.filter((c) => c.columnId === column).map((c) => c.uid);

describe('placing a dropped card', () => {
  const cards = [make('x', a, 0), make('y', a, 1), make('z', a, 2), make('w', b, 0)];

  it('moves within a column, across columns and to the end', () => {
    expect(names(after(cards, 'z', a, 'x'), a)).toEqual(['z', 'x', 'y']);
    expect(names(after(cards, 'x', a, null), a)).toEqual(['y', 'z', 'x']);
    expect(names(after(cards, 'y', b, 'w'), b)).toEqual(['y', 'w']);
  });

  it('changes one card only while there is room', () => {
    expect(moveCard(board, cards, 'z', a, 'y')).toHaveLength(1);
  });

  it('keeps the wanted order after many drops into the same gap', () => {
    let list = cards;
    for (let i = 0; i < 80; i++) {
      const [, second, third] = names(list, a);
      list = after(list, third!, a, second!);
      expect(names(list, a)).toEqual(['x', third, second]);
    }
  });

  it('separates cards that share an order', () => {
    const tied = [make('x', a, 1), make('y', a, 1), make('z', a, 2)];
    expect(names(after(tied, 'z', a, 'y'), a)).toEqual(['x', 'z', 'y']);
  });
});

it('steps past current cards only, and stops at the ends', () => {
  const cards = [make('x', a, 0), { ...make('old', a, 1), archivedAt: 1 }, make('y', a, 2)];
  const more = [...cards, make('z', a, 3)];
  const step = (...args: [string, 'top' | 'up' | 'down']) => {
    const [change, ...rest] = stepCard(board, more, ...args);
    if (change?.type !== 'card.update') return change;
    expect(rest).toEqual([]);
    const moved = more.map((c) => (c.uid === args[0] ? { ...c, order: change.patch.order! } : c));
    return moved
      .sort(byOrder)
      .filter((c) => !c.archivedAt)
      .map((c) => c.uid)
      .join('');
  };
  expect(step('y', 'up')).toBe('yxz');
  expect(step('x', 'down')).toBe('yxz');
  expect(step('y', 'down')).toBe('xzy');
  expect(step('z', 'top')).toBe('zxy');
  expect(step('x', 'up')).toBeUndefined();
  expect(step('x', 'top')).toBeUndefined();
  expect(step('z', 'down')).toBeUndefined();
});

it('moves a column one step', () => {
  const list = [{ order: 0 }, { order: 1 }, { order: 2 }];
  expect(reorder(list, list[2]!, 1)).toEqual([[list[2], 0.5]]);
});
