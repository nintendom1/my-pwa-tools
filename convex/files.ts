/** Pictures. They have no open links: every read needs the owner's session. */
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env, httpAction, internalQuery, mutation } from './_generated/server';
import { getOwner, requireOwner } from './owner';

export const uploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const find = internalQuery({
  args: { id: v.string() },
  returns: v.union(v.id('_storage'), v.literal('missing'), v.literal('signed out')),
  handler: async (ctx, { id }): Promise<Id<'_storage'> | 'missing' | 'signed out'> => {
    if (!(await getOwner(ctx))) return 'signed out';
    const storageId = ctx.db.system.normalizeId('_storage', id);
    return storageId && (await ctx.db.system.get('_storage', storageId)) ? storageId : 'missing';
  },
});

const cors = () => ({
  'Access-Control-Allow-Origin': new URL(env.SITE_URL).origin,
  'Cache-Control': 'no-store', // the app keeps its own copy and erases it on sign-out
});

export const PREFIX = '/files/';
export const download = httpAction(async (ctx, request) => {
  const id = new URL(request.url).pathname.slice(PREFIX.length);
  const found: string = await ctx.runQuery(internal.files.find, { id });
  const blob =
    found === 'missing' || found === 'signed out'
      ? null
      : await ctx.storage.get(found as Id<'_storage'>);
  if (!blob)
    return new Response(null, { status: found === 'signed out' ? 401 : 404, headers: cors() });
  return new Response(blob, {
    headers: {
      ...cors(),
      'Content-Type': blob.type || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

export const preflight = httpAction(async () => {
  return new Response(null, {
    status: 204,
    headers: {
      ...cors(),
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Authorization',
      'Access-Control-Max-Age': '86400',
    },
  });
});
