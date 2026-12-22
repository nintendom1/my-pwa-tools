/// <reference types="vite/client" />
/** Shared by the tests: a test backend, a pretend passkey device, and a signed-in owner. */
import { registerCore, sessionIdentity } from '@convex-dev/auth/test';
import { registerPasskey } from '@convex-dev/auth/components/passkey/test';
import { registerUsername } from '@convex-dev/auth/components/username/test';
import rateLimiter from '@convex-dev/rate-limiter/test';
import { convexTest } from 'convex-test';
import { api, internal } from './_generated/api';
import schema from './schema';
import { base64url, hash } from './secrets';

export const modules = import.meta.glob(['./**/*.{ts,js}', '!./**/*.*.ts']);

export function backend() {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPasskey(t);
  registerUsername(t);
  rateLimiter.register(t);
  return t;
}
export type Backend = ReturnType<typeof backend>;

const { hostname, origin } = new URL(process.env.SITE_URL!);
const sha256 = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const bytes = (...parts: (string | number[] | Uint8Array)[]) =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : [...p])),
  );

/** Makes a passkey and signs with it, as a phone would. */
export async function device(at = origin) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const id = crypto.getRandomValues(new Uint8Array(32));
  const rp = await sha256(bytes(hostname));
  const clientData = (type: string, challenge: string) =>
    bytes(JSON.stringify({ type, challenge, origin: at, crossOrigin: false }));
  const base = {
    id: base64url(id),
    rawId: base64url(id),
    type: 'public-key' as const,
    clientExtensionResults: {},
  };
  return {
    create(challenge: string) {
      // CBOR by hand: the public key {1: 2, 3: -7, -1: 1, -2: x, -3: y} ...
      const x = point.slice(1, 33);
      const y = point.slice(33);
      const key = bytes([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32], x, [0x22, 0x58, 32], y);
      const zeros = new Uint8Array(20); // counter and device model
      const authData = bytes(rp, [0x45], zeros, [0, id.length], id, key);
      // ... inside {fmt: "none", attStmt: {}, authData}.
      const attestation = bytes(
        [0xa3, 0x63],
        'fmt',
        [0x64],
        'none',
        [0x67],
        'attStmt',
        [0xa0, 0x68],
        'authData',
        [0x58, authData.length],
        authData,
      );
      return {
        ...base,
        response: {
          clientDataJSON: base64url(clientData('webauthn.create', challenge)),
          attestationObject: base64url(attestation),
        },
      };
    },
    async get(challenge: string) {
      const authData = bytes(rp, [0x05, 0, 0, 0, 0]);
      const client = clientData('webauthn.get', challenge);
      const raw = new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          keys.privateKey,
          bytes(authData, await sha256(client)),
        ),
      );
      // WebAuthn wants the two numbers as DER integers: no leading zeros, no sign bit.
      const integer = (n: Uint8Array) => {
        const short = n.slice(n.findIndex((b) => b !== 0));
        const body = short[0]! & 0x80 ? [0, ...short] : [...short];
        return [2, body.length, ...body];
      };
      const der = [...integer(raw.slice(0, 32)), ...integer(raw.slice(32))];
      return {
        ...base,
        response: {
          clientDataJSON: base64url(client),
          authenticatorData: base64url(authData),
          signature: base64url(bytes([0x30, der.length], der)),
        },
      };
    },
  };
}
type Device = Awaited<ReturnType<typeof device>>;

export async function newCode(t: Backend, code: string) {
  await t.mutation(internal.setup.create, { hash: await hash(code.replaceAll('-', '')) });
  return code;
}

/** Adds a passkey with a setup code, the way the setup screen does. */
export async function addPasskey(t: Backend, phone: Device, code = 'ABCD-EFGH-JKMN') {
  await newCode(t, code);
  const opened = await t.mutation(api.setup.open, { code });
  if (!opened.ok) throw new Error(opened.error);
  const response = phone.create(opened.options.challenge);
  return await t.mutation(api.setup.finish, { code, response });
}

export async function signIn(t: Backend, phone: Device) {
  const { options } = await t.mutation(api.auth.startAutofillSignInWithUsernamePasskey, {});
  const response = await phone.get(options.challenge);
  const result = await t.mutation(api.auth.finishSignInWithUsernamePasskey, { response });
  if (result.status !== 'complete') throw new Error(result.userError.error);
  return t.withIdentity(sessionIdentity(result.tokens));
}

export async function ownerOf(t: Backend) {
  const phone = await device();
  await addPasskey(t, phone);
  return await signIn(t, phone);
}
export type Owner = Awaited<ReturnType<typeof ownerOf>>;
