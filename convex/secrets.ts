/** Random values, hashes and derived codes. Only hashes are ever stored. */
import { env } from './_generated/server';

const encode = (text: string) => new TextEncoder().encode(text);

export function base64url(bytes: Uint8Array | ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** base64url SHA-256, which is also what PKCE's S256 asks for. */
export const hash = async (text: string) =>
  base64url(await crypto.subtle.digest('SHA-256', encode(text)));

/**
 * The same input always gives the same secret, so a repeated request can get the same answer without
 * the secret being stored. Nobody can work it out without AGENT_SECRET.
 */
export async function derive(purpose: 'code' | 'access' | 'refresh', from: string) {
  if (env.AGENT_SECRET.length < 32) throw new Error('AGENT_SECRET is too short');
  const key = await crypto.subtle.importKey(
    'raw',
    encode(env.AGENT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64url(await crypto.subtle.sign('HMAC', key, encode(`${purpose}:${from}`)));
}
