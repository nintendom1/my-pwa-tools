import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation } from './_generated/server';
import { fileRow } from './edits';

const DAY = 24 * 60 * 60_000;
const BATCH = 500;
/** Sent again after this, an edit would run twice and could undo newer work. The rows are tiny. */
const SENT_MS = 365 * DAY;
/** How long an uploaded picture may wait for the edit that puts it on a card. */
const UPLOAD_MS = 30 * DAY;

/** Once a day: removes what nothing needs any more. Goes on in a new transaction if there is a lot. */
export const daily = internalMutation({
  args: { filesAfter: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const ops = await ctx.db
      .query('appliedOps')
      .withIndex('by_creation_time', (q) => q.lt('_creationTime', now - SENT_MS))
      .take(BATCH);
    for (const row of ops) await ctx.db.delete('appliedOps', row._id);
    const approvals = await ctx.db
      .query('approvals')
      .withIndex('by_expiresAt', (q) => q.lt('expiresAt', now - DAY))
      .take(BATCH);
    for (const row of approvals) await ctx.db.delete('approvals', row._id);
    const tokens = await ctx.db
      .query('agentTokens')
      .withIndex('by_refreshExpiresAt', (q) => q.lt('refreshExpiresAt', now))
      .take(BATCH);
    for (const row of tokens) await ctx.db.delete('agentTokens', row._id);

    // A picture leaves its card together with its file, so only an upload that no card ever took
    // can be left over. Each is looked at once it is old enough; two more days cover missed runs.
    const old = now - UPLOAD_MS;
    const files = await ctx.db.system
      .query('_storage')
      .withIndex('by_creation_time', (q) =>
        q.gt('_creationTime', args.filesAfter ?? old - 2 * DAY).lt('_creationTime', old),
      )
      .take(BATCH);
    for (const file of files)
      if (!(await fileRow(ctx, file._id))) await ctx.storage.delete(file._id);

    if ([ops, approvals, tokens, files].some((rows) => rows.length === BATCH))
      await ctx.scheduler.runAfter(0, internal.cleanup.daily, {
        filesAfter: files.at(-1)?._creationTime ?? old,
      });
    return null;
  },
});
