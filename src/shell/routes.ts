export const SETTINGS_ID = 'settings';

const BOARD = 'board:';
/** A board's workspace id, kept apart from tool ids. */
export const boardId = (uid: string): string => BOARD + uid;
/** The board a workspace id stands for, or null if it is not a board. */
export const boardUidOf = (id: string | undefined): string | null =>
  id?.startsWith(BOARD) ? id.slice(BOARD.length) : null;

const APPROVE = 'approve:';
/** The approval page an agent's app opens; null for any other workspace. Not in the menu. */
export const approvalOf = (id: string): string | null =>
  id.startsWith(APPROVE) ? id.slice(APPROVE.length) : null;

/** Splits `#/boards/<uid>` or `#/boards/<uid>/<cardUid>`; null for any other hash. */
export function parseBoardHash(hash: string): { board: string; card: string | null } | null {
  const m = hash.match(/^#\/boards\/([\w-]+)(?:\/([\w-]+))?/);
  return m && { board: m[1]!, card: m[2] ?? null };
}

export function hashFor(id: string): string {
  const board = boardUidOf(id);
  if (board) return `#/boards/${board}`;
  const approval = approvalOf(id);
  if (approval) return `#/approve/${approval}`;
  return id === SETTINGS_ID ? '#/settings' : `#/tools/${id}`;
}

/**
 * Which workspace a hash asks for. `ids` are the tools, then the boards; an unknown route falls
 * back to the first tool.
 */
export function parseHash(hash: string, ids: string[]): string {
  if (/^#\/settings\b/.test(hash)) return SETTINGS_ID;
  const approval = hash.match(/^#\/approve\/([\w-]+)/)?.[1];
  if (approval) return APPROVE + approval;
  const board = parseBoardHash(hash)?.board;
  const id = board ? boardId(board) : hash.match(/^#\/tools\/([\w-]+)/)?.[1];
  return id && ids.includes(id) ? id : (ids[0] ?? SETTINGS_ID);
}
