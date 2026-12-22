/** Keeps the owner's devices and the server the same: `apply` sends edits, `changes` reads news. */
import { ConvexError, v, type Infer } from 'convex/values';
import { OpError } from '../src/boards/model/ops';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { internalQuery, mutation, query } from './_generated/server';
import { applyChange, plain } from './edits';
import { requireOwner } from './owner';
import { board, card, comment, op } from './validators';

const MAX_OPS = 50;
const PAGE_ROWS = 200;
/** Convex answers may be 16 MB at most; full-length cards would get there before 200 rows. */
const PAGE_CHARS = 2_000_000;

const opResult = v.object({ opId: v.string(), error: v.optional(v.string()) });

/** Applies each edit on its own. A refused one comes back with an error and the rest go on. */
export const apply = mutation({
  args: { ops: v.array(op) },
  returns: v.array(opResult),
  handler: async (ctx, { ops }) => {
    const owner = await requireOwner(ctx);
    if (ops.length > MAX_OPS) throw new ConvexError(`At most ${MAX_OPS} edits at a time`);
    const actor = { name: owner.name, robot: false };
    const now = Date.now();
    const results: Infer<typeof opResult>[] = [];
    for (const { opId, ...change } of ops) {
      const seen = await ctx.db
        .query('appliedOps')
        .withIndex('by_opId', (q) => q.eq('opId', opId))
        .unique();
      let error = seen?.error;
      if (!seen) {
        try {
          // A device with a fast clock must not write into the future.
          await applyChange(ctx, { ...change, at: Math.min(change.at, now) }, actor);
        } catch (e) {
          if (!(e instanceof OpError)) throw e;
          error = e.message;
        }
        await ctx.db.insert('appliedOps', { opId, ...(error !== undefined && { error }) });
      }
      results.push({ opId, ...(error !== undefined && { error }) });
    }
    return results;
  },
});

/**
 * Whether `apply` can read an edit at all. It turns down the whole call if not, and production
 * hides the reason, but the app may only give up an edit when it is sure of it.
 */
export const wellFormed = query({
  args: { op: v.any() },
  returns: v.boolean(),
  handler: async (ctx, args): Promise<boolean> => {
    await requireOwner(ctx);
    try {
      await ctx.runQuery(internal.sync.readOp, { op: args.op });
      return true;
    } catch {
      return false;
    }
  },
});
export const readOp = internalQuery({ args: { op }, returns: v.null(), handler: async () => null });

/**
 * A page of rows in order of change. Everything one commit wrote has the same time, so a page only
 * ends between two times; ending inside one would lose the rest.
 */
async function page<T extends Doc<'boards' | 'cards' | 'comments'>>(
  changed: AsyncIterable<T>,
  after: bigint,
) {
  const rows: ReturnType<typeof plain<T>>[] = [];
  let chars = 0;
  let last = after;
  for await (const doc of changed) {
    const time = doc.changedAt as bigint; // a query only ever sees committed times
    if (time !== last && (rows.length >= PAGE_ROWS || chars >= PAGE_CHARS))
      return { rows, last, more: true };
    const row = plain(doc);
    rows.push(row);
    chars += JSON.stringify(row).length;
    last = time;
  }
  return { rows, last, more: false };
}

/** One position per table, since each moves on at its own speed. Anything unreadable starts over. */
const START = '0.0.0';
const positions = (cursor: string | null) =>
  (/^\d+\.\d+\.\d+$/.test(cursor ?? '') ? cursor! : START).split('.').map(BigInt) as [
    bigint,
    bigint,
    bigint,
  ];

export const changes = query({
  args: { cursor: v.union(v.string(), v.null()) },
  returns: v.object({
    boards: v.array(board),
    cards: v.array(card),
    comments: v.array(comment),
    cursor: v.string(),
    /** Ask again with the new cursor right away. */
    more: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const [b, c, m] = positions(args.cursor);
    const boards = await page(
      ctx.db.query('boards').withIndex('by_changedAt', (q) => q.gt('changedAt', b)),
      b,
    );
    const cards = await page(
      ctx.db.query('cards').withIndex('by_changedAt', (q) => q.gt('changedAt', c)),
      c,
    );
    const comments = await page(
      ctx.db.query('comments').withIndex('by_changedAt', (q) => q.gt('changedAt', m)),
      m,
    );
    return {
      boards: boards.rows,
      cards: cards.rows,
      comments: comments.rows,
      cursor: [boards.last, cards.last, comments.last].join('.'),
      more: boards.more || cards.more || comments.more,
    };
  },
});
