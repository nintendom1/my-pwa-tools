/**
 * How the owner gets their first passkey, or a new one after losing the last. `npm run setup-code`
 * stores the hash of a code; whoever types that code may add one passkey to the only account.
 *
 *   setup.open({ code })             uses the code up and returns options for making a passkey
 *   setup.finish({ code, response }) stores that passkey; the app then signs in with it as usual
 *
 * Both steps need the code, so nobody else can slip in while a sign-up is open.
 */
import { v } from 'convex/values';
import { components } from './_generated/api';
import { internalMutation, mutation, type MutationCtx } from './_generated/server';
import { PASSKEYS } from './auth';
import { limiter } from './limits';
import { base64url, hash } from './secrets';

const CODE_MS = 15 * 60_000;
const OPEN_MS = 2 * 60_000;

export const create = internalMutation({
  args: { hash: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    // A new code replaces the old one.
    for (const old of await ctx.db.query('setupCodes').take(100))
      await ctx.db.delete('setupCodes', old._id);
    await ctx.db.insert('setupCodes', { hash: args.hash, expiresAt: Date.now() + CODE_MS });
    return null;
  },
});

/** Codes are shown in groups and typed by hand. */
const clean = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

const problem = v.object({
  ok: v.literal(false),
  error: v.union(v.literal('WRONG_CODE'), v.literal('TOO_MANY_TRIES'), v.literal('PASSKEY_FAILED')),
});
const failed = (error: 'WRONG_CODE' | 'TOO_MANY_TRIES' | 'PASSKEY_FAILED') =>
  ({ ok: false, error }) as const;

/** The code's row, or why not. Refusals are returned, not thrown, so that wrong tries are counted. */
async function findCode(ctx: MutationCtx, code: string, step: 'open' | 'finish') {
  if (!(await limiter.check(ctx, 'wrongSetupCode')).ok) return failed('TOO_MANY_TRIES');
  const codeHash = await hash(clean(code));
  const row = await ctx.db
    .query('setupCodes')
    .withIndex('by_hash', (q) => q.eq('hash', codeHash))
    .unique();
  const now = Date.now();
  const usable =
    row &&
    (step === 'open'
      ? row.openedAt === undefined && now < row.expiresAt
      : row.openedAt !== undefined && now < row.openedAt + OPEN_MS);
  if (usable) return { ok: true, row } as const;
  await limiter.limit(ctx, 'wrongSetupCode');
  return failed('WRONG_CODE');
}

/** The only place that creates a user, and only while there is none. */
async function theOwner(ctx: MutationCtx) {
  const owner = await ctx.db.query('users').first();
  if (owner) return owner._id;
  const userId = await ctx.db.insert('users', { name: 'Me' });
  // Shown next to the passkey in the browser's list; adding more passkeys needs one.
  await ctx.runMutation(components.authUsername.public.setUsername, { userId, username: 'Owner' });
  return userId;
}

export const open = mutation({
  args: { code: v.string() },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      /** Goes to `navigator.credentials.create` (PublicKeyCredentialCreationOptionsJSON). */
      options: v.object({
        rp: v.object({ id: v.string(), name: v.string() }),
        user: v.object({ id: v.string(), name: v.string(), displayName: v.string() }),
        challenge: v.string(),
        pubKeyCredParams: v.array(v.object({ alg: v.number(), type: v.literal('public-key') })),
        timeout: v.number(),
        excludeCredentials: v.array(v.object({ id: v.string(), type: v.literal('public-key') })),
        authenticatorSelection: v.object({
          residentKey: v.literal('required'),
          requireResidentKey: v.boolean(),
          userVerification: v.literal('required'),
        }),
        attestation: v.literal('none'),
      }),
    }),
    problem,
  ),
  handler: async (ctx, args) => {
    const found = await findCode(ctx, args.code, 'open');
    if (!found.ok) return found;
    await ctx.db.patch('setupCodes', found.row._id, { openedAt: Date.now() });
    const { challenge, userHandle } = await ctx.runMutation(
      components.authPasskey.registration.startRegistrationForExistingUser,
      { verifiedUserId: await theOwner(ctx) },
    );
    return {
      ok: true as const,
      options: {
        rp: { id: PASSKEYS.rpId, name: PASSKEYS.rpName },
        user: { id: base64url(userHandle), name: 'Owner', displayName: 'Owner' },
        challenge: base64url(challenge),
        // ES256 and RS256, the two that the passkey component verifies.
        pubKeyCredParams: [-7, -257].map((alg) => ({ alg, type: 'public-key' as const })),
        timeout: OPEN_MS,
        // Empty on purpose: a device that still lists a lost passkey must be able to make a new one.
        excludeCredentials: [],
        authenticatorSelection: {
          residentKey: 'required' as const,
          requireResidentKey: true,
          userVerification: 'required' as const,
        },
        attestation: 'none' as const,
      },
    };
  },
});

export const finish = mutation({
  args: {
    code: v.string(),
    response: v.object({
      id: v.string(),
      rawId: v.string(),
      type: v.literal('public-key'),
      response: v.object({
        clientDataJSON: v.string(),
        attestationObject: v.string(),
        transports: v.optional(v.array(v.string())),
      }),
      clientExtensionResults: v.object({}),
    }),
  },
  returns: v.union(v.object({ ok: v.literal(true) }), problem),
  handler: async (ctx, args) => {
    const found = await findCode(ctx, args.code, 'finish');
    if (!found.ok) return found;
    const result = await ctx.runMutation(
      components.authPasskey.registration._internal_dangerous_finishRegistrationForExistingUser,
      {
        // "Dangerous" because it trusts this id. The code proves the caller is the owner.
        verifiedUserId: await theOwner(ctx),
        expectedRpId: PASSKEYS.rpId,
        expectedOrigin: PASSKEYS.origin,
        response: args.response,
      },
    );
    if (!result.success) return failed('PASSKEY_FAILED');
    await ctx.db.delete('setupCodes', found.row._id);
    return { ok: true as const };
  },
});
