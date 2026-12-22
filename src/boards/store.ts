/**
 * Boards on this device. `base` is what the server last confirmed (or, before signing in, simply
 * the boards); `outbox` holds edits the server has not confirmed. Screens read base + outbox.
 */
import { batch, computed, signal } from '@preact/signals';
import { delMany, get, keys, update } from 'idb-keyval';
import {
  applyToBoard,
  applyToCard,
  applyToComment,
  OpError,
  targetOf,
  type BoardChange,
  type CardChange,
  type Change,
  type CommentChange,
  type Op,
} from './model/ops';
import type { Author, Board, Card, Comment } from './model/types';
import { byOrder, defaultBoard } from './model/view';

export interface Snapshot {
  boards: Record<string, Board>;
  cards: Record<string, Card>;
  comments: Record<string, Comment>;
}
interface Saved {
  base: Snapshot;
  outbox: Op[];
  /** Where to resume reading changes from the server; null before the first sync. */
  cursor: string | null;
  synced: boolean;
  me: string;
}

/** Declared in the registry's storage so "Clear" removes exactly this. */
export const STORAGE_KEY = 'boards/state';

const empty = (): Snapshot => ({ boards: {}, cards: {}, comments: {} });
export const newId = (): string => crypto.randomUUID();

const base = signal<Snapshot>(empty());
export const outbox = signal<Op[]>([]);
export const cursor = signal<string | null>(null);
/** The owner's display name, used on cards and comments. */
export const me = signal('Me');
/** True once signed in: edits then wait in the outbox until the server confirms them. */
export const synced = signal(false);
/** False until the saved boards are read. Editing before that would overwrite them. */
export const ready = signal(false);
/** The last edit that was refused, for a toast. */
export const refused = signal<string | null>(null);

export function applyOp(s: Snapshot, op: Op, actor: Author): Snapshot {
  const { kind, uid } = targetOf(op);
  if (kind === 'board') {
    const row = applyToBoard(s.boards[uid], op as BoardChange & Op, actor);
    return { ...s, boards: { ...s.boards, [uid]: row } };
  }
  if (kind === 'card') {
    const row = applyToCard(s.cards[uid], op as CardChange & Op, actor);
    return { ...s, cards: { ...s.cards, [uid]: row } };
  }
  const row = applyToComment(s.comments[uid], op as CommentChange & Op, actor);
  return { ...s, comments: { ...s.comments, [uid]: row } };
}

const actor = (): Author => ({ name: me.value, robot: false });

const view = computed(() =>
  outbox.value.reduce((s, op) => {
    try {
      return applyOp(s, op, actor());
    } catch {
      return s; // e.g. the card was deleted elsewhere; the server will refuse it too
    }
  }, base.value),
);

export const boards = computed(() =>
  Object.values(view.value.boards)
    .filter((b) => !b.archivedAt)
    .sort(byOrder),
);
export const archivedBoards = computed(() =>
  Object.values(view.value.boards)
    .filter((b) => b.archivedAt)
    .sort(byOrder),
);
export const boardOf = (uid: string): Board | undefined => view.value.boards[uid];
export const cardOf = (uid: string): Card | undefined => view.value.cards[uid];
/** All cards of a board that are not deleted, archived ones included, in order. */
export const cardsOf = (boardUid: string): Card[] =>
  Object.values(view.value.cards)
    .filter((c) => c.boardUid === boardUid && !c.deletedAt)
    .sort(byOrder);
export const commentsOf = (cardUid: string): Comment[] =>
  Object.values(view.value.comments)
    .filter((c) => c.cardUid === cardUid && !c.deletedAt)
    .sort((a, b) => a.createdAt - b.createdAt || (a.uid < b.uid ? -1 : 1));
/** How many comments each card has, counted in one pass. */
export const commentCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const c of Object.values(view.value.comments))
    if (!c.deletedAt) counts.set(c.cardUid, (counts.get(c.cardUid) ?? 0) + 1);
  return counts;
});

/** Applies changes at once. Returns false, and sets `refused`, if one breaks a rule. */
export function dispatch(...changes: Change[]): boolean {
  if (!ready.value) return false;
  const ops = changes.map((c) => ({ ...c, opId: newId(), at: Date.now() }) as Op);
  try {
    ops.reduce((s, op) => applyOp(s, op, actor()), view.value);
  } catch (e) {
    if (!(e instanceof OpError)) throw e;
    refused.value = e.message;
    return false;
  }
  accept(ops);
  tabs?.postMessage(ops satisfies TabMessage);
  void save();
  return true;
}

function accept(ops: Op[]): void {
  if (synced.value) outbox.value = [...outbox.value, ...ops];
  else base.value = ops.reduce((s, op) => applyOp(s, op, actor()), base.value);
}

/** Makes a board with the default columns and returns its uid. */
export function createBoard(name = 'New board'): string {
  const board = defaultBoard(newId, name, (boards.value.at(-1)?.order ?? 0) + 1);
  dispatch({ type: 'board.create', board });
  return board.uid;
}

// --- for sync ---------------------------------------------------------------

/**
 * First sign-in on this device: boards made here become edits to send, so they join the owner's
 * other boards through the same queue as everything else.
 */
export function startSyncing(): void {
  if (synced.value) return;
  const { boards: b, cards, comments } = base.value;
  const changes: (Change & { at: number })[] = [];
  for (const { archivedAt, ...board } of Object.values(b)) {
    const at = Date.now();
    changes.push({ type: 'board.create', board, at });
    if (archivedAt)
      changes.push({ type: 'board.update', boardUid: board.uid, patch: { archived: true }, at });
  }
  for (const c of Object.values(cards)) {
    if (c.deletedAt) continue;
    const { uid, boardUid, title, body, columnId, order, priority, checklist } = c;
    const { typeId, categoryId } = c;
    const card = {
      ...{ uid, boardUid, title, body, columnId, order, priority, checklist },
      ...(typeId && { typeId }),
      ...(categoryId && { categoryId }),
    };
    changes.push({ type: 'card.create', card, at: c.createdAt });
    for (const image of c.images)
      changes.push({ type: 'image.add', cardUid: uid, image, at: c.updatedAt });
    const patch = {
      ...(c.archivedAt && { archived: true }),
      ...((c.raisedBy.robot || c.raisedBy.name !== me.value) && { raisedBy: c.raisedBy }),
    };
    if (Object.keys(patch).length)
      changes.push({ type: 'card.update', cardUid: uid, patch, at: c.updatedAt });
  }
  for (const c of Object.values(comments)) {
    if (c.deletedAt) continue;
    const { uid, boardUid, cardUid, text } = c;
    changes.push({ type: 'comment.add', uid, boardUid, cardUid, text, at: c.createdAt });
    if (c.author.robot)
      changes.push({
        type: 'comment.update',
        commentUid: uid,
        patch: { robot: true },
        at: c.createdAt,
      });
  }
  batch(() => {
    outbox.value = changes.map((c) => ({ ...c, opId: newId() }) as Op);
    base.value = empty();
    synced.value = true;
  });
  void save().then(() => tabs?.postMessage('reload' satisfies TabMessage));
}

/** Rows from the server replace ours. */
export function merge(rows: Partial<Snapshot>, next?: string): void {
  batch(() => {
    const b = base.value;
    base.value = {
      boards: { ...b.boards, ...rows.boards },
      cards: { ...b.cards, ...rows.cards },
      comments: { ...b.comments, ...rows.comments },
    };
    if (next !== undefined) cursor.value = next;
  });
  void save();
}
/**
 * Confirmed or refused ops leave the outbox. Call it only once `merge` has seen their result (a
 * live subscription guarantees that), or the edit would vanish from the screen for a moment.
 */
export function settle(opIds: string[]): void {
  drop(opIds);
  // A tab that slept for very long must not send these again: the server forgets them after a year.
  tabs?.postMessage({ settled: opIds } satisfies TabMessage);
  void save();
}
/** Edits this tab knows the server has answered, so that `save` does not keep them. */
const settled = new Set<string>();
function drop(opIds: string[]): void {
  for (const id of opIds) settled.add(id);
  outbox.value = outbox.value.filter((op) => !settled.has(op.opId));
}

// --- on-device storage --------------------------------------------------------

let saving: Promise<void> | null = null;
let dirty = false;
let warned = false;
/** One write at a time; edits made meanwhile are picked up by one more write. */
export function save(): Promise<void> {
  if (!ready.value) return Promise.resolve();
  dirty = true;
  saving ??= (async () => {
    while (dirty) {
      dirty = false;
      const data: Saved = {
        base: base.value,
        outbox: outbox.value,
        cursor: cursor.value,
        synced: synced.value,
        me: me.value,
      };
      try {
        await update<Saved>(STORAGE_KEY, (stored) => withUnheard(stored, data));
        warned = false;
      } catch {
        if (!warned) refused.value = "Can't save on this device. Is it full? Keep the app open.";
        warned = true;
      }
    }
    saving = null;
  })();
  return saving;
}

/** Another tab may have just saved an edit that this one has not heard of yet: keep it. */
function withUnheard(stored: Saved | undefined, data: Saved): Saved {
  if (!stored?.synced || !data.synced) return data;
  const known = new Set(data.outbox.map((op) => op.opId));
  const unheard = stored.outbox.filter((op) => !known.has(op.opId) && !settled.has(op.opId));
  return unheard.length ? { ...data, outbox: [...data.outbox, ...unheard] } : data;
}

let loaded: Promise<void> | null = null;
export const load = (): Promise<void> => (loaded ??= read());
async function read(): Promise<void> {
  const s = await get<Saved>(STORAGE_KEY).catch(() => undefined);
  batch(() => {
    if (s) {
      base.value = s.base;
      outbox.value = s.outbox;
      cursor.value = s.cursor;
      synced.value = s.synced;
      me.value = s.me;
    }
    ready.value = true;
  });
}

/** Forgets everything on this device, pictures too (sign-out, or "Clear" in the storage pane). */
export async function reset(): Promise<void> {
  forget();
  await saving;
  await keys()
    .then((all) => delMany(all.filter((k) => String(k).startsWith('boards/'))))
    .catch(() => undefined);
  tabs?.postMessage('reset' satisfies TabMessage);
}
function forget(): void {
  batch(() => {
    base.value = empty();
    outbox.value = [];
    cursor.value = null;
    synced.value = false;
  });
}

/** Other tabs of the app follow along, so none of them saves old data over new. */
type TabMessage = Op[] | { settled: string[] } | 'reload' | 'reset';
const tabs =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('boards')
    : null;
if (tabs)
  tabs.onmessage = ({ data }: MessageEvent<TabMessage>) => {
    if (data === 'reset') forget();
    else if (data === 'reload') void read();
    else if ('settled' in data) drop(data.settled);
    else accept(data);
  };
