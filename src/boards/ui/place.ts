/** Where a dropped card, or a moved column or label, ends up. */
import type { CardChange } from '../model/ops';
import type { Board, Card } from '../model/types';
import { columnOf, orderAt } from '../model/view';

/**
 * The new `order` values that put `item` at `index` of a sorted list, counted without the item.
 * Usually one. After about 50 drops into the same gap there is no number left between the
 * neighbours, and then the whole list is numbered afresh.
 */
export function reorder<T extends { order: number }>(
  sorted: T[],
  item: T,
  index: number,
): [T, number][] {
  const rest = sorted.filter((x) => x !== item);
  const order = orderAt(rest, index);
  if (order !== rest[index - 1]?.order && order !== rest[index]?.order) return [[item, order]];
  return rest.toSpliced(index, 0, item).map((x, i) => [x, i]);
}

export type Step = 'top' | 'up' | 'down';

/** Moves a card within its column, past the cards that are not archived. Empty at the ends. */
export function stepCard(board: Board, cards: Card[], cardUid: string, step: Step): CardChange[] {
  const { list, index } = placeOf(board, cards, cardUid);
  if (index < 0 || (step === 'down' ? index === list.length - 1 : index === 0)) return [];
  const next = { top: list[0], up: list[index - 1], down: list[index + 2] }[step];
  return moveCard(board, cards, cardUid, columnOf(board, list[index]!), next?.uid ?? null);
}

/** The current cards of the card's column, in order, and where it is among them. */
export function placeOf(board: Board, cards: Card[], cardUid: string) {
  const card = cards.find((c) => c.uid === cardUid);
  const column = card && columnOf(board, card);
  const list = cards.filter((c) => !c.archivedAt && columnOf(board, c) === column);
  return { list, index: list.findIndex((c) => c.uid === cardUid) };
}

/**
 * Moves a card in front of `nextUid`, or to the end of the column. `cards` is every card of the
 * board in order, so cards hidden by a filter keep their places too.
 */
export function moveCard(
  board: Board,
  cards: Card[],
  cardUid: string,
  columnId: string,
  nextUid: string | null,
): CardChange[] {
  const card = cards.find((c) => c.uid === cardUid);
  if (!card) return [];
  const column = cards.filter((c) => columnOf(board, c) === columnId);
  const rest = column.filter((c) => c !== card);
  const next = rest.findIndex((c) => c.uid === nextUid);
  return reorder(column, card, next < 0 ? rest.length : next).map(([c, order]) => ({
    type: 'card.update',
    cardUid: c.uid,
    patch: c === card ? { columnId, order } : { order },
  }));
}
