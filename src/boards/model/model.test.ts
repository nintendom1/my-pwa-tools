import { describe, expect, it } from 'vitest';
import { applyToBoard, applyToCard, applyToComment, OpError } from './ops';
import type { Author, Board, Card } from './types';
import { byOrder, columnOf, defaultBoard, matches, NONE, orderAt } from './view';

const me: Author = { name: 'Sam', robot: false };
const bot: Author = { name: 'Claude', robot: true };
let n = 0;
const id = () => `id${n++}`;
const at = 1000;

const board: Board = {
  ...defaultBoard(id, 'Demo', 0),
  categories: [{ id: 'web', name: 'Web', color: 1, order: 0 }],
};
const first = board.columns[0]!.id;
const make = (over: Partial<Card> = {}): Card => ({
  ...applyToCard(
    undefined,
    {
      type: 'card.create',
      at,
      card: { uid: id(), boardUid: board.uid, title: 'Fix it', columnId: first, order: 0 },
    },
    me,
  ),
  ...over,
});

describe('edit rules', () => {
  it('replaying a create keeps later edits', () => {
    const card = make({ title: 'Edited' });
    const again = applyToCard(
      card,
      {
        type: 'card.create',
        at,
        card: { uid: card.uid, boardUid: board.uid, title: 'Old', columnId: first, order: 0 },
      },
      me,
    );
    expect(again.title).toBe('Edited');
  });

  it('null clears a field and a missing key leaves it alone', () => {
    const card = make({ categoryId: 'web', typeId: 't' });
    const next = applyToCard(
      card,
      { type: 'card.update', at, cardUid: card.uid, patch: { categoryId: null } },
      me,
    );
    expect(next.categoryId).toBeUndefined();
    expect(next.typeId).toBe('t');
  });

  it('marks agents as robots and keeps deleting and the mark for people', () => {
    const add = {
      type: 'comment.add',
      at,
      uid: 'c',
      boardUid: board.uid,
      cardUid: 'x',
      text: 'Done',
    } as const;
    const comment = applyToComment(undefined, add, bot);
    expect(comment.author).toEqual(bot);
    const unmark = {
      type: 'comment.update',
      at,
      commentUid: 'c',
      patch: { robot: false },
    } as const;
    expect(() => applyToComment(comment, unmark, bot)).toThrow(OpError);
    expect(applyToComment(comment, unmark, me).author.robot).toBe(false);
    const mine = applyToComment(undefined, add, me);
    expect(() =>
      applyToComment(
        mine,
        { type: 'comment.update', at, commentUid: 'c', patch: { text: 'x' } },
        bot,
      ),
    ).toThrow(OpError);
    expect(() => applyToCard(make(), { type: 'card.delete', at, cardUid: 'x' }, bot)).toThrow(
      OpError,
    );
  });

  it('never removes the last column', () => {
    const one = { ...board, columns: [board.columns[0]!] };
    expect(() =>
      applyToBoard(
        one,
        {
          type: 'list.remove',
          at,
          boardUid: board.uid,
          list: 'columns',
          id: first,
        },
        me,
      ),
    ).toThrow(OpError);
  });
});

describe('order and filters', () => {
  it('places a card at any index', () => {
    const list = [{ order: 0 }, { order: 1 }];
    for (const [index, check] of [
      [0, (o: number) => o < 0],
      [1, (o: number) => o > 0 && o < 1],
      [2, (o: number) => o > 1],
    ] as const)
      expect(check(orderAt(list, index))).toBe(true);
    expect(
      [
        { id: 'b', order: 1 },
        { id: 'a', order: 1 },
      ].sort(byOrder)[0]!.id,
    ).toBe('a');
  });

  it('shows cards of a removed column in the first one', () => {
    expect(columnOf(board, make({ columnId: 'gone' }))).toBe(first);
  });

  it('filters by category, text and archive', () => {
    const web = make({ categoryId: 'web', body: 'White space on top' });
    expect(matches(board, web, { categoryIds: ['web'], text: 'white SPACE' })).toBe(true);
    expect(matches(board, web, { categoryIds: [NONE] })).toBe(false);
    expect(matches(board, make({ categoryId: 'removed' }), { categoryIds: [NONE] })).toBe(true);
    expect(matches(board, make({ archivedAt: 1 }), {})).toBe(false);
  });
});
