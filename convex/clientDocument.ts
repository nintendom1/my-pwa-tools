/**
 * How an app that asks for access is identified: its client id is the address of a public document
 * with its name and the pages it may return to (OAuth client ID metadata documents).
 */

/** Exact hosts. Any app from elsewhere is refused before anything is fetched. */
const HOSTS = ['claude.ai', 'chatgpt.com'];
const MAX_BYTES = 10_000;
const TIMEOUT_MS = 4000;

export interface ClientDocument {
  name: string;
  redirectUris: string[];
}

export function isKnownClient(clientId: string): boolean {
  if (clientId.length > 500 || !URL.canParse(clientId)) return false;
  const url = new URL(clientId);
  // Comparing the whole text rules out ports, passwords, fragments and odd spellings.
  return HOSTS.includes(url.hostname) && clientId === `https://${url.hostname}${url.pathname}`;
}

export async function fetchClient(clientId: string): Promise<ClientDocument | null> {
  if (!isKnownClient(clientId)) return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(clientId, {
      redirect: 'manual',
      signal: abort.signal,
      headers: { Accept: 'application/json' },
    });
    if (response.status !== 200) return null;
    const text = await readText(response, MAX_BYTES);
    return text === null ? null : parseClient(JSON.parse(text), clientId);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The body, or null if it is longer than `max` bytes. Stops reading there. */
export async function readText(from: Request | Response, max: number): Promise<string | null> {
  if (!from.body) return '';
  const reader = from.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      void reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

const isStrings = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((s) => typeof s === 'string');

function parseClient(doc: Record<string, unknown> | null, clientId: string): ClientDocument | null {
  if (!doc || doc.client_id !== clientId || typeof doc.client_name !== 'string') return null;
  // Shown on the approval page and next to what the agent writes, so no invisible characters.
  const name = doc.client_name
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .trim()
    .slice(0, 60);
  if (!name || !isStrings(doc.redirect_uris)) return null;
  // The app must work without a client secret; ChatGPT says so only in the plural field.
  const methods = doc.token_endpoint_auth_methods_supported ?? [doc.token_endpoint_auth_method];
  if (!isStrings(methods) || !methods.includes('none')) return null;
  return { name, redirectUris: doc.redirect_uris };
}

const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(?=\/|$)/;
export const isLoopback = (uri: string) => LOOPBACK.test(uri);

/** Exact match, except that a program on the owner's own computer may use any port. */
export function allowsRedirect(client: ClientDocument, uri: string): boolean {
  if (uri.length > 1000 || uri.includes('#') || !URL.canParse(uri)) return false;
  if (!isLoopback(uri)) return uri.startsWith('https://') && client.redirectUris.includes(uri);
  const portless = (u: string) => u.replace(LOOPBACK, 'http://$1');
  return client.redirectUris.some((r) => isLoopback(r) && portless(r) === portless(uri));
}
