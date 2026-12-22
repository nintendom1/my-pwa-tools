/**
 * The open card of a board. In the main pane it is part of the address, `#/boards/<uid>/<cardUid>`.
 * The router treats that as the same workspace, so opening a card never reloads the board, and Back
 * closes the card. In the other side of a split it is kept in the pane only.
 */
import { main, suffix, type Pane } from './panes';
import { parseBoardHash } from './routes';

/** Takes the main pane's card from the address. */
export function readCard(): void {
  if (main.peek()) main.peek()!.card.value = parseBoardHash(location.hash)?.card ?? null;
}

/**
 * Opens a card of the pane's board, or closes it with null. An old link may name a card that is
 * gone or belongs to another board, so check `pane.card` before showing it.
 */
export function openCard(pane: Pane, uid: string | null): void {
  const open = pane.card.peek();
  if (uid === open) return;
  // Set now rather than on hashchange, so closing twice quickly can't go back twice.
  pane.card.value = uid;
  const board = parseBoardHash(location.hash)?.board;
  if (pane !== main.peek() || !board) return;
  if (uid && !open) {
    location.hash = `#/boards/${board}/${uid}${suffix()}`;
    history.replaceState({ openedCard: true }, '');
  } else if (!uid && (history.state as { openedCard?: boolean } | null)?.openedCard) {
    history.back();
  } else {
    // From one card to another, or closing a card that was opened by a link: no entry to add or
    // go back to, so the address changes in place.
    history.replaceState(history.state, '', `#/boards/${board}${uid ? `/${uid}` : ''}${suffix()}`);
  }
}
