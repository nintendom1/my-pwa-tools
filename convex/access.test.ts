import { makeFunctionReference } from 'convex/server';
import { describe, expect, it, vi } from 'vitest';
import { api } from './_generated/api';
import { addPasskey, backend, device, modules, newCode, ownerOf, signIn } from './test.setup';

/** Anyone may call these. Adding to this list is a decision about who can see the boards. */
const OPEN = [
  'auth:finishSignInWithUsernamePasskey',
  'auth:isAuthenticated', // false
  'auth:refreshSession', // needs a refresh token
  'auth:signOut', // needs a refresh token
  'auth:startAutofillSignInWithUsernamePasskey',
  'me:get', // null
  'setup:finish', // needs a code
  'setup:open', // needs a code
];
const requestId = 'x';
const credential = {
  id: 'AA',
  rawId: 'AA',
  type: 'public-key',
  clientExtensionResults: {},
};
const made = { ...credential, response: { clientDataJSON: 'AA', attestationObject: 'AA' } };
const signed = {
  ...credential,
  response: { clientDataJSON: 'AA', authenticatorData: 'AA', signature: 'AA' },
};
/** Everything else, with valid arguments, so that only the sign-in check can refuse. */
const OWNER_ONLY: Record<string, object> = {
  'agents:disconnect': {}, // needs a real id, filled in below
  'agents:list': {},
  'approvals:approve': { requestId, access: 'write' },
  'approvals:deny': { requestId },
  'approvals:read': { requestId },
  'auth:finishAddPasskey': { response: made },
  'auth:finishRemovePasskey': { passkeyId: 'x', response: signed },
  'auth:listPasskeys': {},
  'auth:renamePasskey': { passkeyId: 'x', name: 'x' },
  'auth:startAddPasskey': {},
  'auth:startRemovePasskey': { passkeyId: 'x' },
  'auth:verifyAddPasskey': { response: signed },
  'files:uploadUrl': {},
  'me:rename': { name: 'x' },
  'sync:apply': { ops: [] },
  'sync:changes': { cursor: null },
  'sync:wellFormed': { op: {} },
};

type Registered = { isPublic?: boolean; isQuery?: boolean; isMutation?: boolean };
async function publicFunctions() {
  const found: Record<string, Registered> = {};
  for (const [path, load] of Object.entries(modules)) {
    if (path.includes('_generated')) continue;
    for (const [name, fn] of Object.entries((await load()) as Record<string, Registered>))
      if (fn?.isPublic) found[`${path.slice(2, -3)}:${name}`] = fn;
  }
  return found;
}

describe('who gets in', () => {
  it('refuses every function to anyone but the owner', async () => {
    const t = backend();
    const owner = await ownerOf(t);
    const agent = await t.run((ctx) =>
      ctx.db.insert('agents', { name: 'A', clientId: 'https://claude.ai/x', access: 'read' }),
    );
    OWNER_ONLY['agents:disconnect'] = { id: agent };
    const functions = await publicFunctions();
    expect(Object.keys(functions).sort()).toEqual([...OPEN, ...Object.keys(OWNER_ONLY)].sort());

    // A session that is not in the backend, as after signing out.
    const stranger = t.withIdentity({ subject: 'nobody' });
    for (const [name, args] of Object.entries(OWNER_ONLY))
      for (const caller of [t, stranger]) {
        const answer = functions[name]!.isQuery
          ? caller.query(makeFunctionReference<'query'>(name), args)
          : caller.mutation(makeFunctionReference<'mutation'>(name), args);
        const refusal = await answer.then(JSON.stringify, String);
        expect(refusal, name).toMatch(/Not signed in|"NOT_LOGGED_IN"/);
      }
    expect(await t.query(api.me.get, {})).toBeNull();
    expect(await owner.query(api.me.get, {})).toEqual({ name: 'Me' });
    expect(await owner.query(api.agents.list, {})).toHaveLength(1);
  });

  it('keeps one owner: a new code adds a passkey to the same account', async () => {
    const t = backend();
    const [phone, laptop] = [await device(), await device()];
    expect(await addPasskey(t, phone)).toEqual({ ok: true });
    await (await signIn(t, phone)).mutation(api.me.rename, { name: 'Sam' });
    expect(await addPasskey(t, laptop, 'WXYZ-WXYZ-WXYZ')).toEqual({ ok: true });
    const again = await signIn(t, laptop);
    expect(await again.query(api.me.get, {})).toEqual({ name: 'Sam' });
    expect(await t.run((ctx) => ctx.db.query('users').collect())).toHaveLength(1);
  });

  it('refuses a passkey without a fresh code, from another site or twice', async () => {
    vi.useFakeTimers();
    const t = backend();
    const phone = await device();
    expect(await t.mutation(api.setup.open, { code: '' })).toMatchObject({ error: 'WRONG_CODE' });
    // Knowing that a sign-up is open is not enough.
    const code = await newCode(t, 'ABCD-EFGH-JKMN');
    const opened = await t.mutation(api.setup.open, { code: 'abcd efgh jkmn' });
    if (!opened.ok) throw new Error();
    const made = phone.create(opened.options.challenge);
    const wrong = await t.mutation(api.setup.finish, { code: 'AAAA-AAAA-AAAA', response: made });
    expect(wrong).toMatchObject({ error: 'WRONG_CODE' });
    // The code opens once, and only for two minutes.
    expect(await t.mutation(api.setup.open, { code })).toMatchObject({ error: 'WRONG_CODE' });
    vi.advanceTimersByTime(121_000);
    const late = await t.mutation(api.setup.finish, { code, response: made });
    expect(late).toMatchObject({ error: 'WRONG_CODE' });

    const elsewhere = await device('https://evil.example');
    expect(await addPasskey(t, elsewhere)).toMatchObject({ error: 'PASSKEY_FAILED' });
    await expect(signIn(t, phone)).rejects.toThrow('UNKNOWN_CREDENTIAL');

    // Guessing stops working after a few tries, for right codes too.
    for (let i = 0; i < 10; i++) await t.mutation(api.setup.open, { code: `${i}` });
    await newCode(t, code);
    expect(await t.mutation(api.setup.open, { code })).toMatchObject({ error: 'TOO_MANY_TRIES' });
    vi.useRealTimers();
  });
});
