import { setupConvexAuth } from '@convex-dev/auth/server';
import { setupUsernamePasskey } from '@convex-dev/auth/methods/username-passkey/server';
import { v } from 'convex/values';
import { components, internal } from './_generated/api';
import { env, internalMutation } from './_generated/server';

const site = new URL(env.SITE_URL);
/** Passkeys are bound to this domain and origin for good. */
export const PASSKEYS = { rpId: site.hostname, rpName: 'My PWA Tools', origin: site.origin };

const core = setupConvexAuth({
  component: components.auth,
  // The longest allowed. Every open app renews once per lifetime, so the default of a minute costs
  // 60 times the calls. In return, a stolen token works for up to an hour after signing out.
  accessTokenTtlSeconds: 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = core;

/**
 * Sign-in only. The library's sign-up functions are left out on purpose: whoever calls them gets an
 * account. The owner's account and passkeys start in setup.ts, with a code. The username-first
 * sign-in is left out too; the passkey itself says who it belongs to.
 */
export const {
  startAutofillSignInWithUsernamePasskey,
  finishSignInWithUsernamePasskey,
  listPasskeys,
  renamePasskey,
  startAddPasskey,
  verifyAddPasskey,
  finishAddPasskey,
  startRemovePasskey,
  finishRemovePasskey,
} = setupUsernamePasskey(core, {
  ...PASSKEYS,
  component: components.authPasskey,
  usernameComponent: components.authUsername,
}).attachUserCallbacks({ createUser: internal.auth.refuseSignUp });

/** Required by the library. Nothing exported can reach it, and it refuses if something ever does. */
export const refuseSignUp = internalMutation({
  args: {
    method: v.object({ name: v.literal('usernamePasskey'), profile: v.object({}) }),
  },
  returns: v.id('users'),
  handler: () => {
    throw new Error('Sign-up is closed');
  },
});
