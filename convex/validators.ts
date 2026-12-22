/** The shapes in src/boards/model as Convex validators. The checks below fail to compile if they drift. */
import { v, type Infer } from 'convex/values';
import type { Change, Op } from '../src/boards/model/ops';
import type { Board, Card, Comment } from '../src/boards/model/types';

const author = v.object({ name: v.string(), robot: v.boolean() });
const priority = v.union(v.literal('low'), v.literal('medium'), v.literal('high'));
const color = v.union(
  v.literal(1),
  v.literal(2),
  v.literal(3),
  v.literal(4),
  v.literal(5),
  v.literal(6),
);
const column = v.object({
  id: v.string(),
  name: v.string(),
  blurb: v.optional(v.string()),
  order: v.number(),
});
const label = v.object({ id: v.string(), name: v.string(), color, order: v.number() });
const checkItem = v.object({ id: v.string(), text: v.string(), done: v.boolean() });
const image = v.object({
  id: v.string(),
  w: v.number(),
  h: v.number(),
  file: v.optional(v.string()),
  thumb: v.optional(v.string()),
});

const newBoard = v.object({
  uid: v.string(),
  name: v.string(),
  icon: v.string(),
  order: v.number(),
  columns: v.array(column),
  categories: v.array(label),
  types: v.array(label),
});
export const board = newBoard.extend({ archivedAt: v.optional(v.number()) });

export const card = v.object({
  uid: v.string(),
  boardUid: v.string(),
  title: v.string(),
  body: v.string(),
  columnId: v.string(),
  order: v.number(),
  typeId: v.optional(v.string()),
  categoryId: v.optional(v.string()),
  priority,
  raisedBy: author,
  createdAt: v.number(),
  updatedAt: v.number(),
  checklist: v.array(checkItem),
  images: v.array(image),
  archivedAt: v.optional(v.number()),
  deletedAt: v.optional(v.number()),
});

export const comment = v.object({
  uid: v.string(),
  boardUid: v.string(),
  cardUid: v.string(),
  text: v.string(),
  author,
  createdAt: v.number(),
  editedAt: v.optional(v.number()),
  deletedAt: v.optional(v.number()),
});

const newCard = v.object({
  uid: v.string(),
  boardUid: v.string(),
  title: v.string(),
  columnId: v.string(),
  order: v.number(),
  body: v.optional(v.string()),
  typeId: v.optional(v.string()),
  categoryId: v.optional(v.string()),
  priority: v.optional(priority),
  checklist: v.optional(v.array(checkItem)),
});
const cardPatch = v.object({
  title: v.optional(v.string()),
  body: v.optional(v.string()),
  columnId: v.optional(v.string()),
  order: v.optional(v.number()),
  typeId: v.optional(v.union(v.string(), v.null())),
  categoryId: v.optional(v.union(v.string(), v.null())),
  priority: v.optional(priority),
  raisedBy: v.optional(author),
  archived: v.optional(v.boolean()),
});
const boardPatch = v.object({
  name: v.optional(v.string()),
  icon: v.optional(v.string()),
  order: v.optional(v.number()),
  archived: v.optional(v.boolean()),
});

const stamp = { opId: v.string(), at: v.number() };
const cardUid = v.string();
const boardUid = v.string();
const id = v.string();
export const op = v.union(
  v.object({ ...stamp, type: v.literal('board.create'), board: newBoard }),
  v.object({ ...stamp, type: v.literal('board.update'), boardUid, patch: boardPatch }),
  v.object({
    ...stamp,
    type: v.literal('list.put'),
    boardUid,
    list: v.literal('columns'),
    item: column,
  }),
  v.object({
    ...stamp,
    type: v.literal('list.put'),
    boardUid,
    list: v.union(v.literal('categories'), v.literal('types')),
    item: label,
  }),
  v.object({
    ...stamp,
    type: v.literal('list.remove'),
    boardUid,
    list: v.union(v.literal('columns'), v.literal('categories'), v.literal('types')),
    id,
  }),
  v.object({ ...stamp, type: v.literal('card.create'), card: newCard }),
  v.object({ ...stamp, type: v.literal('card.update'), cardUid, patch: cardPatch }),
  v.object({ ...stamp, type: v.literal('card.delete'), cardUid }),
  v.object({ ...stamp, type: v.literal('check.put'), cardUid, item: checkItem }),
  v.object({ ...stamp, type: v.literal('check.remove'), cardUid, id }),
  v.object({ ...stamp, type: v.literal('image.add'), cardUid, image }),
  v.object({ ...stamp, type: v.literal('image.remove'), cardUid, id }),
  v.object({
    ...stamp,
    type: v.literal('comment.add'),
    uid: v.string(),
    boardUid,
    cardUid,
    text: v.string(),
  }),
  v.object({
    ...stamp,
    type: v.literal('comment.update'),
    commentUid: v.string(),
    patch: v.object({ text: v.optional(v.string()), robot: v.optional(v.boolean()) }),
  }),
  v.object({ ...stamp, type: v.literal('comment.delete'), commentUid: v.string() }),
);

/** Assignable both ways, and with the same keys (a missing optional field is assignable). */
type Keys<T> = T extends unknown ? keyof T : never;
type Same<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? [Keys<A>] extends [Keys<B>]
      ? [Keys<B>] extends [Keys<A>]
        ? true
        : false
      : false
    : false
  : false;
type Of<T, K extends Change['type']> = Extract<T, { type: K }>;
/** Compared per op type, so a mismatch names the op that drifted. */
type SameOps = { [K in Change['type']]: Same<Of<Infer<typeof op>, K>, Of<Op, K>> };
type All<T extends Record<string, true>> = T;
export type Checked = All<{
  board: Same<Infer<typeof board>, Board>;
  card: Same<Infer<typeof card>, Card>;
  comment: Same<Infer<typeof comment>, Comment>;
}> &
  All<SameOps> &
  All<{
    cardPatch: Same<Infer<typeof cardPatch>, Of<Op, 'card.update'>['patch']>;
    boardPatch: Same<Infer<typeof boardPatch>, Of<Op, 'board.update'>['patch']>;
    newCard: Same<Infer<typeof newCard>, Of<Op, 'card.create'>['card']>;
    image: Same<Infer<typeof image>, Card['images'][number]>;
    column: Same<Infer<typeof column>, Board['columns'][number]>;
  }>;
