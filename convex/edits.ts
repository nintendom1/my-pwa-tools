/** The one way boards change on the server: the same rules as the app, run on the stored row. */
import type { WithoutSystemFields } from 'convex/server';
import { v } from 'convex/values';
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
} from '../src/boards/model/ops';
import type { Author, Card } from '../src/boards/model/types';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, type MutationCtx, type QueryCtx } from './_generated/server';

type Table = 'boards' | 'cards' | 'comments';

/** A row as the app knows it. */
export function plain<T extends Doc<Table>>(doc: T) {
  const row: Partial<T> = { ...doc };
  delete row._id;
  delete row._creationTime;
  delete row.changedAt;
  return row as unknown as Omit<WithoutSystemFields<T>, 'changedAt'>;
}

export const boardRow = (ctx: QueryCtx, uid: string) =>
  ctx.db
    .query('boards')
    .withIndex('by_uid', (q) => q.eq('uid', uid))
    .unique();
export const cardRow = (ctx: QueryCtx, uid: string) =>
  ctx.db
    .query('cards')
    .withIndex('by_uid', (q) => q.eq('uid', uid))
    .unique();
export const commentRow = (ctx: QueryCtx, uid: string) =>
  ctx.db
    .query('comments')
    .withIndex('by_uid', (q) => q.eq('uid', uid))
    .unique();

type Stamped<T> = T & { at: number };

/** Throws OpError before writing anything if the change breaks a rule. */
export async function applyChange(ctx: MutationCtx, change: Stamped<Change>, actor: Author) {
  const { kind, uid } = targetOf(change);
  const changedAt = ctx.db.vars.commitTs;
  if (kind === 'board') {
    const row = await boardRow(ctx, uid);
    const before = row ? plain(row) : undefined;
    const after = applyToBoard(before, change as Stamped<BoardChange>, actor);
    if (after === before) return;
    if (row) await ctx.db.replace('boards', row._id, { ...after, changedAt });
    else await ctx.db.insert('boards', { ...after, changedAt });
  } else if (kind === 'card') {
    if (change.type === 'card.create' && !(await boardRow(ctx, change.card.boardUid)))
      throw new OpError('Board not found');
    const row = await cardRow(ctx, uid);
    const before = row ? plain(row) : undefined;
    const after = applyToCard(before, change as Stamped<CardChange>, actor);
    if (after === before) return;
    await updateFiles(ctx, before, after);
    if (row) await ctx.db.replace('cards', row._id, { ...after, changedAt });
    else await ctx.db.insert('cards', { ...after, changedAt });
    if (change.type === 'card.delete') await blankCardComments(ctx, uid, change.at);
  } else {
    if (change.type === 'comment.add') {
      const card = await cardRow(ctx, change.cardUid);
      if (!card || card.deletedAt || card.boardUid !== change.boardUid)
        throw new OpError('Card not found');
    }
    const row = await commentRow(ctx, uid);
    const before = row ? plain(row) : undefined;
    const after = applyToComment(before, change as Stamped<CommentChange>, actor);
    if (after === before) return;
    if (row) await ctx.db.replace('comments', row._id, { ...after, changedAt });
    else await ctx.db.insert('comments', { ...after, changedAt });
  }
}

const filesOf = (card?: Card) =>
  new Set((card?.images ?? []).flatMap((i) => [i.file, i.thumb]).filter((f) => f !== undefined));

/** Notes which stored pictures the card now has and deletes those it lost. */
async function updateFiles(ctx: MutationCtx, before: Card | undefined, after: Card) {
  const had = filesOf(before);
  const has = filesOf(after);
  const added: Id<'_storage'>[] = [];
  for (const file of has) {
    if (had.has(file)) continue;
    const storageId = ctx.db.system.normalizeId('_storage', file);
    if (
      !storageId ||
      !(await ctx.db.system.get('_storage', storageId)) ||
      (await fileRow(ctx, storageId))
    )
      throw new OpError('Picture not found');
    added.push(storageId);
  }
  for (const storageId of added) await ctx.db.insert('files', { storageId, cardUid: after.uid });
  for (const file of had) {
    if (has.has(file)) continue;
    const row = await fileRow(ctx, file as Id<'_storage'>);
    if (!row) continue;
    await ctx.db.delete('files', row._id);
    await ctx.storage.delete(row.storageId);
  }
}
export const fileRow = (ctx: QueryCtx, storageId: Id<'_storage'>) =>
  ctx.db
    .query('files')
    .withIndex('by_storageId', (q) => q.eq('storageId', storageId))
    .unique();

const COMMENT_BATCH = 100;
/** A deleted card takes its comments along; a very long thread is finished in the background. */
async function blankCardComments(ctx: MutationCtx, cardUid: string, at: number) {
  const rows = await ctx.db
    .query('comments')
    .withIndex('by_cardUid_and_deletedAt', (q) =>
      q.eq('cardUid', cardUid).eq('deletedAt', undefined),
    )
    .take(COMMENT_BATCH);
  for (const row of rows)
    await ctx.db.replace('comments', row._id, {
      ...plain(row),
      text: '',
      deletedAt: at,
      changedAt: ctx.db.vars.commitTs,
    });
  if (rows.length === COMMENT_BATCH)
    await ctx.scheduler.runAfter(0, internal.edits.blankMoreComments, { cardUid, at });
}
export const blankMoreComments = internalMutation({
  args: { cardUid: v.string(), at: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await blankCardComments(ctx, args.cardUid, args.at);
    return null;
  },
});
