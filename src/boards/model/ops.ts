/**
 * Every change to a board is an Op. The app applies ops at once, Convex applies the same ops with
 * this same code, and agents' tools produce ops too, so the rules live only here.
 */
import type {
  Author,
  Board,
  Card,
  CardImage,
  CheckItem,
  Column,
  Comment,
  Label,
  Priority,
} from './types';

export type ListName = 'columns' | 'categories' | 'types';

export type NewBoard = Omit<Board, 'archivedAt'>;
export type NewCard = Pick<Card, 'uid' | 'boardUid' | 'title' | 'columnId' | 'order'> &
  Partial<Pick<Card, 'body' | 'typeId' | 'categoryId' | 'priority' | 'checklist'>>;

/** `null` clears an optional field; a missing key leaves it alone. */
export interface CardPatch {
  title?: string;
  body?: string;
  columnId?: string;
  order?: number;
  typeId?: string | null;
  categoryId?: string | null;
  priority?: Priority;
  raisedBy?: Author;
  archived?: boolean;
}

export type BoardChange =
  | { type: 'board.create'; board: NewBoard }
  | {
      type: 'board.update';
      boardUid: string;
      patch: { name?: string; icon?: string; order?: number; archived?: boolean };
    }
  /** Adds the item, or replaces the one with the same id. */
  | { type: 'list.put'; boardUid: string; list: 'columns'; item: Column }
  | { type: 'list.put'; boardUid: string; list: 'categories' | 'types'; item: Label }
  | { type: 'list.remove'; boardUid: string; list: ListName; id: string };

export type CardChange =
  | { type: 'card.create'; card: NewCard }
  | { type: 'card.update'; cardUid: string; patch: CardPatch }
  | { type: 'card.delete'; cardUid: string }
  | { type: 'check.put'; cardUid: string; item: CheckItem }
  | { type: 'check.remove'; cardUid: string; id: string }
  | { type: 'image.add'; cardUid: string; image: CardImage }
  | { type: 'image.remove'; cardUid: string; id: string };

export type CommentChange =
  | { type: 'comment.add'; uid: string; boardUid: string; cardUid: string; text: string }
  | { type: 'comment.update'; commentUid: string; patch: { text?: string; robot?: boolean } }
  | { type: 'comment.delete'; commentUid: string };

export type Change = BoardChange | CardChange | CommentChange;
/** `opId` makes a resend harmless; `at` is when the change was made on the device. */
export type Op = Change & { opId: string; at: number };

export class OpError extends Error {}

const LIMITS = {
  name: 80,
  title: 200,
  body: 20_000,
  comment: 10_000,
  list: 60,
  checks: 100,
  images: 20,
};

function text(value: string, max: number, what: string): string {
  const v = value.trim();
  if (!v) throw new OpError(`${what} is empty`);
  if (v.length > max) throw new OpError(`${what} is longer than ${max} characters`);
  return v;
}
const body = (value: string): string => {
  if (value.length > LIMITS.body)
    throw new OpError(`Text is longer than ${LIMITS.body} characters`);
  return value;
};

function put<T extends { id: string }>(list: T[], item: T, max: number): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) return list.with(i, item);
  if (list.length >= max) throw new OpError(`At most ${max} items`);
  return [...list, item];
}
const without = <T extends { id: string }>(list: T[], id: string) =>
  list.filter((x) => x.id !== id);

/** Anything that loses data, and the robot mark, is for people only. */
const peopleOnly = (actor: Author, what: string) => {
  if (actor.robot) throw new OpError(`Agents can't ${what}`);
};

/** Which row an op touches. */
export function targetOf(op: Change): { kind: 'board' | 'card' | 'comment'; uid: string } {
  switch (op.type) {
    case 'board.create':
      return { kind: 'board', uid: op.board.uid };
    case 'board.update':
    case 'list.put':
    case 'list.remove':
      return { kind: 'board', uid: op.boardUid };
    case 'card.create':
      return { kind: 'card', uid: op.card.uid };
    case 'comment.add':
      return { kind: 'comment', uid: op.uid };
    case 'comment.update':
    case 'comment.delete':
      return { kind: 'comment', uid: op.commentUid };
    default:
      return { kind: 'card', uid: op.cardUid };
  }
}

export function applyToBoard(
  board: Board | undefined,
  op: BoardChange & { at: number },
  actor: Author,
): Board {
  if (op.type === 'board.create') {
    if (board) return board;
    if (!op.board.columns.length) throw new OpError('A board needs a column');
    return { ...op.board, name: text(op.board.name, LIMITS.name, 'Name') };
  }
  if (!board) throw new OpError('Board not found');
  switch (op.type) {
    case 'board.update': {
      const { archived, name, ...rest } = op.patch;
      const next: Board = { ...board, ...rest };
      if (name !== undefined) next.name = text(name, LIMITS.name, 'Name');
      if (archived !== undefined) peopleOnly(actor, 'archive boards');
      if (archived) next.archivedAt = op.at;
      if (archived === false) delete next.archivedAt;
      return next;
    }
    case 'list.put': {
      const name = text(op.item.name, LIMITS.name, 'Name');
      return op.list === 'columns'
        ? { ...board, columns: put(board.columns, { ...op.item, name }, LIMITS.list) }
        : { ...board, [op.list]: put(board[op.list], { ...op.item, name }, LIMITS.list) };
    }
    case 'list.remove':
      peopleOnly(actor, 'remove columns, categories or types');
      if (op.list === 'columns' && board.columns.length === 1 && board.columns[0]!.id === op.id)
        throw new OpError('A board needs a column');
      return { ...board, [op.list]: without<{ id: string }>(board[op.list], op.id) };
  }
}

export function applyToCard(
  card: Card | undefined,
  op: CardChange & { at: number },
  actor: Author,
): Card {
  if (op.type === 'card.create') {
    if (card) return card;
    if ((op.card.checklist?.length ?? 0) > LIMITS.checks)
      throw new OpError(`At most ${LIMITS.checks} items`);
    return {
      priority: 'medium',
      checklist: [],
      ...op.card,
      body: body(op.card.body ?? ''),
      title: text(op.card.title, LIMITS.title, 'Title'),
      images: [],
      raisedBy: actor,
      createdAt: op.at,
      updatedAt: op.at,
    };
  }
  if (!card || card.deletedAt) throw new OpError('Card not found');
  const next: Card = { ...card, updatedAt: op.at };
  switch (op.type) {
    case 'card.update': {
      const { title, body: newBody, typeId, categoryId, raisedBy, archived, ...rest } = op.patch;
      Object.assign(next, rest);
      if (title !== undefined) next.title = text(title, LIMITS.title, 'Title');
      if (newBody !== undefined) next.body = body(newBody);
      if (typeId === null) delete next.typeId;
      else if (typeId !== undefined) next.typeId = typeId;
      if (categoryId === null) delete next.categoryId;
      else if (categoryId !== undefined) next.categoryId = categoryId;
      if (raisedBy) {
        peopleOnly(actor, 'change who raised a card');
        next.raisedBy = { ...raisedBy, name: text(raisedBy.name, LIMITS.name, 'Name') };
      }
      if (archived) next.archivedAt = op.at;
      if (archived === false) delete next.archivedAt;
      return next;
    }
    case 'card.delete':
      peopleOnly(actor, 'delete cards');
      return { ...next, title: '', body: '', checklist: [], images: [], deletedAt: op.at };
    case 'check.put': {
      const item = { ...op.item, text: text(op.item.text, LIMITS.title, 'Item') };
      return { ...next, checklist: put(card.checklist, item, LIMITS.checks) };
    }
    case 'check.remove':
      return { ...next, checklist: without(card.checklist, op.id) };
    case 'image.add':
      return { ...next, images: put(card.images, op.image, LIMITS.images) };
    case 'image.remove':
      return { ...next, images: without(card.images, op.id) };
  }
}

export function applyToComment(
  comment: Comment | undefined,
  op: CommentChange & { at: number },
  actor: Author,
): Comment {
  if (op.type === 'comment.add') {
    if (comment) return comment;
    const { uid, boardUid, cardUid } = op;
    const value = text(op.text, LIMITS.comment, 'Comment');
    return { uid, boardUid, cardUid, text: value, author: actor, createdAt: op.at };
  }
  if (!comment || comment.deletedAt) throw new OpError('Comment not found');
  if (op.type === 'comment.delete') {
    peopleOnly(actor, 'delete comments');
    return { ...comment, text: '', deletedAt: op.at };
  }
  if (actor.robot && !comment.author.robot) throw new OpError("Agents can't edit your comments");
  const next = { ...comment };
  if (op.patch.text !== undefined) {
    next.text = text(op.patch.text, LIMITS.comment, 'Comment');
    next.editedAt = op.at;
  }
  if (op.patch.robot !== undefined) {
    peopleOnly(actor, 'change the robot mark');
    next.author = { ...comment.author, robot: op.patch.robot };
  }
  return next;
}
