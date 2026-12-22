import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';

export async function getOwner(ctx: QueryCtx): Promise<Doc<'users'> | null> {
  const id = await getAuthUserId(ctx);
  return id && ctx.db.get('users', id);
}

/** Every public function starts with this, except sign-in and setup. access.test.ts checks it. */
export async function requireOwner(ctx: QueryCtx): Promise<Doc<'users'>> {
  const owner = await getOwner(ctx);
  if (!owner) throw new ConvexError('Not signed in');
  return owner;
}
