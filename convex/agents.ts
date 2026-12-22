/** Connected apps, for Settings > Agents. */
import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { disconnect as end } from './oauth';
import { requireOwner } from './owner';

export const list = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id('agents'),
      name: v.string(),
      /** The site that vouches for the app. */
      host: v.string(),
      access: v.union(v.literal('read'), v.literal('write')),
      createdAt: v.number(),
      /** To the hour. */
      lastUsedAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx) => {
    await requireOwner(ctx);
    const agents = await ctx.db.query('agents').order('desc').take(100);
    return agents.map((a) => ({
      id: a._id,
      name: a.name,
      host: new URL(a.clientId).host,
      access: a.access,
      createdAt: a._creationTime,
      ...(a.lastUsedAt !== undefined && { lastUsedAt: a.lastUsedAt }),
    }));
  },
});

export const disconnect = mutation({
  args: { id: v.id('agents') },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireOwner(ctx);
    await end(ctx, id);
    return null;
  },
});
