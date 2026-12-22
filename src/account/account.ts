/** What the owner can do with their account. Every failure comes out as a `Problem` to show. */
import { signal } from '@preact/signals';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import type { ConvexClient } from 'convex/browser';
import { ConvexError } from 'convex/values';
import { api } from '../../convex/_generated/api';
import { load, me, save, startSyncing } from '../boards/store';
import { BACKEND, connect } from './client';
import { adopt } from './connection';

/** Its message is shown to the owner as it is. */
export class Problem extends Error {}
/** The owner closed the passkey prompt. Nothing to report. */
export class Canceled extends Error {}

const TEXT: Record<string, string> = {
  UNKNOWN_CREDENTIAL:
    "That passkey isn't known here. Use another one, or set this device up with a code.",
  CHALLENGE_EXPIRED: 'That took too long. Try again.',
  PROTOCOL_ERROR: "The passkey wasn't accepted. Try again.",
  NOT_LOGGED_IN: "You're signed out. Sign in again.",
  TOO_MANY_PASSKEYS: 'You have as many passkeys as there can be. Remove one first.',
  LAST_PASSKEY: 'This is your only passkey. Add another one before you remove it.',
  PASSKEY_NOT_FOUND: 'That passkey was already removed.',
  WRONG_CODE: "That code isn't right, or it was already used or is too old. Make a new one.",
  TOO_MANY_TRIES: 'Too many wrong codes. Wait a minute, then try again.',
  PASSKEY_FAILED: "The passkey couldn't be saved. Make a new code and try again.",
};
const problem = (code: string) => new Problem(TEXT[code] ?? 'Something went wrong. Try again.');

/** The live connection waits for the network forever, so every call needs a limit. */
export function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  const limit = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () => reject(new Problem('No answer from the server. Check your connection and try again.')),
      ms,
    );
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export const isSignedOutError = (e: unknown): boolean =>
  e instanceof ConvexError && e.data === 'Not signed in';

async function ask<T>(call: (convex: ConvexClient) => Promise<T>): Promise<T> {
  try {
    return await within(connect().then(call), 15_000);
  } catch (e) {
    if (e instanceof Problem) throw e;
    if (isSignedOutError(e)) throw problem('NOT_LOGGED_IN');
    if (e instanceof ConvexError && typeof e.data === 'string') throw new Problem(e.data);
    console.error(e);
    throw problem('');
  }
}

// --- passkey prompts ----------------------------------------------------------

/** The passkey prompt that is open, so that the screen can explain it and close it. */
export const prompting = signal<{ making: boolean; cancel: () => void } | null>(null);

/**
 * A password manager's extension may answer in place of the browser. Bitwarden keeps the request
 * until its own window is answered and ignores being canceled, so `cancel` also stops waiting.
 */
export async function prompt<T>(making: boolean, run: () => Promise<T>): Promise<T> {
  if (!browserSupportsWebAuthn()) throw new Problem("This browser can't use passkeys.");
  prompting.peek()?.cancel();
  let cancel = () => {};
  const canceled = new Promise<never>((_, reject) => {
    cancel = () => {
      reject(new Canceled());
      WebAuthnAbortService.cancelCeremony();
    };
  });
  const mine = (prompting.value = { making, cancel });
  try {
    return await Promise.race([run(), canceled]);
  } catch (e) {
    if (e instanceof Canceled) throw e;
    const name = e instanceof Error ? e.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') throw new Canceled();
    if (name === 'InvalidStateError')
      throw new Problem('This device already has a passkey for My PWA Tools.');
    if (name === 'SecurityError') throw new Problem("Passkeys don't work at this address.");
    console.error(e);
    throw new Problem("The passkey prompt didn't open. Try again.");
  } finally {
    if (prompting.peek() === mine) prompting.value = null;
  }
}

// The server accepts exactly these fields, and browsers add more.
const usePasskey = (options: object) =>
  prompt(false, async () => {
    const { id, rawId, type, response } = await startAuthentication({
      optionsJSON: options as PublicKeyCredentialRequestOptionsJSON,
    });
    const { clientDataJSON, authenticatorData, signature, userHandle } = response;
    return {
      ...{ id, rawId, type, clientExtensionResults: {} },
      response: {
        ...{ clientDataJSON, authenticatorData, signature },
        ...(userHandle && { userHandle }),
      },
    };
  });
const makePasskey = (options: object) =>
  prompt(true, async () => {
    const { id, rawId, type, response } = await startRegistration({
      optionsJSON: options as PublicKeyCredentialCreationOptionsJSON,
    });
    const { clientDataJSON, attestationObject, transports } = response;
    return {
      ...{ id, rawId, type, clientExtensionResults: {} },
      response: { clientDataJSON, attestationObject, ...(transports && { transports }) },
    };
  });

// --- signing in ---------------------------------------------------------------

export async function signIn(): Promise<void> {
  const { options } = await ask((c) =>
    c.mutation(api.auth.startAutofillSignInWithUsernamePasskey, {}),
  );
  const response = await usePasskey(options);
  const result = await ask((c) =>
    c.mutation(api.auth.finishSignInWithUsernamePasskey, { response }),
  );
  if (result.status === 'error') throw problem(result.userError.error);
  // Before the session starts: once syncing runs, the server's rows would look like ours.
  await load();
  startSyncing();
  await adopt(BACKEND!, result.tokens);
  // Only for display, so signing in does not wait for it or fail with it.
  void readName().catch(() => undefined);
}

/** `open` uses a code up, so a closed prompt can be reopened with what it returned. */
let opened: { code: string; options: object; until: number } | null = null;

/** Makes this device's passkey with a code from `npm run setup-code`. Sign in afterwards. */
export async function setUp(code: string): Promise<void> {
  if (opened?.code !== code || Date.now() > opened.until) {
    const result = await ask((c) => c.mutation(api.setup.open, { code }));
    if (!result.ok) throw problem(result.error);
    opened = { code, options: result.options, until: Date.now() + 100_000 };
  }
  const response = await makePasskey(opened.options);
  opened = null;
  const result = await ask((c) => c.mutation(api.setup.finish, { code, response }));
  if (!result.ok) throw problem(result.error);
}

// --- signed in ----------------------------------------------------------------

export async function readName(): Promise<string> {
  const owner = await ask((c) => c.query(api.me.get, {}));
  if (!owner) throw problem('NOT_LOGGED_IN');
  setName(owner.name);
  return owner.name;
}
export async function rename(name: string): Promise<void> {
  await ask((c) => c.mutation(api.me.rename, { name }));
  setName(name.trim());
}
function setName(name: string): void {
  if (name === me.peek()) return;
  me.value = name;
  void save();
}

export async function passkeys() {
  const result = await ask((c) => c.query(api.auth.listPasskeys, {}));
  if (!result.success) throw problem(result.userError.error);
  return result.passkeys;
}

/** Asks for a passkey the owner already has, then makes the new one. */
export async function addPasskey(): Promise<void> {
  const start = await ask((c) => c.mutation(api.auth.startAddPasskey, {}));
  if (!start.success) throw problem(start.userError.error);
  const proof = await usePasskey(start.options);
  const next = await ask((c) => c.mutation(api.auth.verifyAddPasskey, { response: proof }));
  if (!next.success) throw problem(next.userError.error);
  const response = await makePasskey(next.options);
  const end = await ask((c) => c.mutation(api.auth.finishAddPasskey, { response }));
  if (!end.success) throw problem(end.userError.error);
}

/** Asks for a different passkey than the one that goes. */
export async function removePasskey(passkeyId: string): Promise<void> {
  const start = await ask((c) => c.mutation(api.auth.startRemovePasskey, { passkeyId }));
  if (!start.success) throw problem(start.userError.error);
  const response = await usePasskey(start.options);
  const end = await ask((c) => c.mutation(api.auth.finishRemovePasskey, { passkeyId, response }));
  if (!end.success) throw problem(end.userError.error);
}

export const agents = () => ask((c) => c.query(api.agents.list, {}));
export type Agent = Awaited<ReturnType<typeof agents>>[number];
export const disconnect = (id: Agent['id']) =>
  ask((c) => c.mutation(api.agents.disconnect, { id }));
