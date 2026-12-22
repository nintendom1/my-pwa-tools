/** Sorting, filtering and defaults shared by the board screen and the agents' tools. */
import type { NewBoard } from './ops';
import type { Board, Card, Label, Priority } from './types';

type Ordered = { order: number };
const idOf = (x: object) => ('uid' in x ? String(x.uid) : 'id' in x ? String(x.id) : '');
/** Ties (two devices adding at once) fall back to the id, so every device shows the same order. */
export const byOrder = <T extends Ordered>(a: T, b: T): number =>
  a.order - b.order || (idOf(a) < idOf(b) ? -1 : 1);

/** An order value that places something at `index` in an already sorted list. */
export function orderAt(sorted: Ordered[], index: number): number {
  const before = sorted[index - 1]?.order;
  const after = sorted[index]?.order;
  if (before === undefined) return after === undefined ? 0 : after - 1;
  return after === undefined ? before + 1 : (before + after) / 2;
}

export const columnsOf = (board: Board) => [...board.columns].sort(byOrder);

/** The card's column, or the first one if its column was removed. */
export const columnOf = (board: Board, card: Card): string =>
  board.columns.some((c) => c.id === card.columnId) ? card.columnId : columnsOf(board)[0]!.id;

/** Empty or missing lists mean "any". NONE matches cards without a category or type. */
export const NONE = 'none';
export interface CardFilter {
  columnIds?: string[];
  categoryIds?: string[];
  typeIds?: string[];
  priorities?: Priority[];
  text?: string;
  /** Show archived cards instead of current ones. */
  archived?: boolean;
}

export function matches(board: Board, card: Card, f: CardFilter): boolean {
  if (card.deletedAt || !!card.archivedAt !== !!f.archived) return false;
  const known = (list: Label[], id?: string) => (id && list.some((l) => l.id === id) ? id : NONE);
  const any = (wanted: string[] | undefined, value: string) =>
    !wanted?.length || wanted.includes(value);
  if (!any(f.columnIds, columnOf(board, card))) return false;
  if (!any(f.categoryIds, known(board.categories, card.categoryId))) return false;
  if (!any(f.typeIds, known(board.types, card.typeId))) return false;
  if (!any(f.priorities, card.priority)) return false;
  const q = f.text?.trim().toLowerCase();
  return !q || `${card.title}\n${card.body}`.toLowerCase().includes(q);
}

const COLUMNS: [string, string][] = [
  ['Backlog', 'Just added. Not sorted yet.'],
  ['Planned', 'Ready and waiting its turn.'],
  ['Building', 'Being worked on now.'],
  ['Try it out', 'Live. Check that it works.'],
  ['Done', 'Shipped and working.'],
];

export function defaultBoard(newId: () => string, name: string, order: number): NewBoard {
  return {
    uid: newId(),
    name,
    icon: '📋',
    order,
    columns: COLUMNS.map(([n, blurb], i) => ({ id: newId(), name: n, blurb, order: i })),
    categories: [],
    types: (['Feature', 'Bug', 'Chore'] as const).map((n, i) => ({
      id: newId(),
      name: n,
      color: ([1, 5, 6] as const)[i]!,
      order: i,
    })),
  };
}
