/** Everything that needs Convex to be loaded. Use it through client.ts. */
import { AuthClient, defaultStorage } from '@convex-dev/auth/browser';
import { ConvexClient, ConvexHttpClient } from 'convex/browser';
import { api } from '../../convex/_generated/api';
import { readSession, session } from './client';

type Tokens = Parameters<AuthClient['setSession']>[0];

let auth: Promise<AuthClient> | null = null;
let client: ConvexClient | null = null;

const authClient = (url: string) => (auth ??= startAuth(url));
async function startAuth(url: string): Promise<AuthClient> {
  // Not the live connection: that one waits for the very token this fetches.
  const http = new ConvexHttpClient(url);
  const a = new AuthClient({
    mode: 'spa',
    authApi: {
      refreshSession: (refreshToken) => http.mutation(api.auth.refreshSession, { refreshToken }),
      signOut: async (refreshToken) => {
        await http.mutation(api.auth.signOut, { refreshToken });
      },
    },
    storage: defaultStorage(),
    storageNamespace: url,
  });
  await a.init();
  let signedIn = a.getAccessToken() !== null;
  // Signing in or out, here or in another tab, or a session that ended on the server.
  a.subscribe(() => {
    session.value = readSession();
    const now = a.getAccessToken() !== null;
    if (now === signedIn) return;
    signedIn = now;
    if (!now) close();
    else if (client) authenticate(client, a);
  });
  return a;
}

function authenticate(c: ConvexClient, a: AuthClient): void {
  c.setAuth(async (options) => {
    // A token that can't be fetched because the network is down must not look like signing out,
    // and an error here would leave the connection waiting forever.
    for (;;) {
      try {
        return await a.fetchAccessToken(options);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if (c.closed) return null;
      }
    }
  });
}

export async function open(url: string): Promise<ConvexClient> {
  const a = await authClient(url);
  if (!client) {
    // Unsent edits are saved on the device, so there is nothing to warn about when leaving.
    client = new ConvexClient(url, { unsavedChangesWarning: false });
    if (a.getAccessToken() !== null) authenticate(client, a);
  }
  return client;
}

export function close(): void {
  void client?.close();
  client = null;
}

export const accessToken = async (url: string, refresh: boolean): Promise<string | null> =>
  (await authClient(url)).fetchAccessToken({ forceRefreshToken: refresh });

/** Keeps the session that a sign-in just made. */
export const adopt = async (url: string, tokens: Tokens): Promise<void> =>
  (await authClient(url)).setSession(tokens);

export const signOut = async (url: string): Promise<void> => (await authClient(url)).signOut();
