import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { getOwner, requireOwner } from './owner';

/** Null while signed out, so the app can ask without an error. */
export const get = query({
  args: {},
  returns: v.union(v.object({ name: v.string() }), v.null()),
  handler: async (ctx) => {
    const owner = await getOwner(ctx);
    return owner && { name: owner.name };
  },
});

/** The name on cards and comments from now on. */
export const rename = mutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const name = args.name.trim();
    if (!name || name.length > 80) throw new ConvexError('A name has 1 to 80 characters');
    await ctx.db.patch('users', owner._id, { name });
    return null;
  },
});
