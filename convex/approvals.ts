/**
 * The owner's answer to an app that asks for access. Every function returns where the request
 * stands, and none of them fails on a repeat: a double tap, a resend or a lost reply gets the same
 * answer as the first time.
 */
import { v, type Infer } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { mutation, type MutationCtx } from './_generated/server';
import { isLoopback } from './clientDocument';
import { issuer } from './oauth';
import { requireOwner } from './owner';
import { derive, hash } from './secrets';

const CODE_MS = 10 * 60_000;

const standing = v.union(
  v.object({
    status: v.literal('pending'),
    clientName: v.string(),
    /** The site that vouches for the app. */
    clientHost: v.string(),
    /** Where the owner is sent after answering. */
    redirectHost: v.string(),
    /** True for a program on this computer: any program there could pose as it, so say so. */
    local: v.boolean(),
  }),
  /** Send the owner to `url`. */
  v.object({ status: v.literal('approved'), url: v.string() }),
  v.object({ status: v.literal('denied'), url: v.string() }),
  /** The app has its access. */
  v.object({ status: v.literal('done') }),
  v.object({ status: v.literal('expired') }),
);

const find = (ctx: MutationCtx, requestId: string) =>
  ctx.db
    .query('approvals')
    .withIndex('by_requestId', (q) => q.eq('requestId', requestId))
    .unique();

const codeOf = (row: Doc<'approvals'>) => derive('code', row.requestId);

function returnUrl(row: Doc<'approvals'>, answer: Record<string, string>): string {
  const url = new URL(row.redirectUri);
  for (const [key, value] of Object.entries(answer)) url.searchParams.set(key, value);
  if (row.state !== undefined) url.searchParams.set('state', row.state);
  url.searchParams.set('iss', issuer());
  return url.href;
}

async function standingOf(row: Doc<'approvals'> | null): Promise<Infer<typeof standing>> {
  if (row?.status === 'done') return { status: 'done' };
  if (!row || row.expiresAt <= Date.now()) return { status: 'expired' };
  if (row.status === 'approved')
    return { status: 'approved', url: returnUrl(row, { code: await codeOf(row) }) };
  if (row.status === 'denied')
    return { status: 'denied', url: returnUrl(row, { error: 'access_denied' }) };
  return {
    status: 'pending',
    clientName: row.clientName,
    clientHost: new URL(row.clientId).host,
    redirectHost: new URL(row.redirectUri).host,
    local: isLoopback(row.redirectUri),
  };
}

/**
 * For opening the page, and for checking after a lost reply.
 * A mutation although it only reads: the answer depends on the clock, and the page must ask once
 * instead of following along, or approving would change the screen under the owner.
 */
export const read = mutation({
  args: { requestId: v.string() },
  returns: standing,
  handler: async (ctx, { requestId }) => {
    await requireOwner(ctx);
    return await standingOf(await find(ctx, requestId));
  },
});

export const approve = mutation({
  args: { requestId: v.string(), access: v.union(v.literal('read'), v.literal('write')) },
  returns: standing,
  handler: async (ctx, { requestId, access }) => {
    await requireOwner(ctx);
    const row = await find(ctx, requestId);
    if (row?.status === 'pending' && row.expiresAt > Date.now()) {
      const codeHash = await hash(await codeOf(row));
      const expiresAt = Date.now() + CODE_MS;
      await ctx.db.patch('approvals', row._id, { status: 'approved', access, codeHash, expiresAt });
    }
    return await standingOf(await find(ctx, requestId));
  },
});

export const deny = mutation({
  args: { requestId: v.string() },
  returns: standing,
  handler: async (ctx, { requestId }) => {
    await requireOwner(ctx);
    const row = await find(ctx, requestId);
    if (row?.status === 'pending' && row.expiresAt > Date.now())
      await ctx.db.patch('approvals', row._id, { status: 'denied' });
    return await standingOf(await find(ctx, requestId));
  },
});
