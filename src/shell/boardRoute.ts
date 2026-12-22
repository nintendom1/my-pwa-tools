/**
 * The card part of a board's address, `#/boards/<uid>/<cardUid>`. The router treats it as the same
 * workspace, so opening a card never reloads the board, and Back closes the card.
 */
import { signal } from '@preact/signals';
import { parseBoardHash } from './routes';

const inBrowser = typeof window !== 'undefined';
const read = () => (inBrowser ? (parseBoardHash(location.hash)?.card ?? null) : null);

/**
 * The card in the address, or null. An old link may name a card that is gone or belongs to
 * another board, so check it before showing it.
 */
export const boardCard = signal<string | null>(read());
if (inBrowser) window.addEventListener('hashchange', () => (boardCard.value = read()));

/** Opens a card of the board on screen, or closes it with null. */
export function openCard(uid: string | null): void {
  const board = parseBoardHash(location.hash)?.board;
  const open = boardCard.peek();
  if (!board || uid === open) return;
  // Set now rather than on hashchange, so closing twice quickly can't go back twice.
  boardCard.value = uid;
  if (uid && !open) {
    location.hash = `#/boards/${board}/${uid}`;
    history.replaceState({ openedCard: true }, '');
  } else if (!uid && (history.state as { openedCard?: boolean } | null)?.openedCard) {
    history.back();
  } else {
    // From one card to another, or closing a card that was opened by a link: no entry to add or
    // go back to, so the address changes in place.
    history.replaceState(history.state, '', `#/boards/${board}${uid ? `/${uid}` : ''}`);
  }
}
