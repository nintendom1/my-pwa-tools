/**
 * The owner's session and the connection to Convex. This file is small and always loaded; Convex
 * itself (connection.ts) loads only when something calls `connect`.
 */
import { signal } from '@preact/signals';
import type { ConvexClient } from 'convex/browser';

/** Missing when the app is built without a backend: everything stays on the device then. */
export const BACKEND = import.meta.env.VITE_CONVEX_URL as string | undefined;
/** Where the backend serves pictures and agents (HTTP, not the live connection). */
export const BACKEND_SITE =
  (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined) ??
  BACKEND?.replace(/\.convex\.cloud$/, '.convex.site');

/** Where @convex-dev/auth keeps the session, so we can tell without loading it. */
const KEY = `__convexAuthRefreshToken_${BACKEND?.replace(/[^a-zA-Z0-9]/g, '')}`;
export function readSession(): 'in' | 'out' {
  try {
    return BACKEND && localStorage.getItem(KEY) ? 'in' : 'out';
  } catch {
    return 'out'; // storage is blocked, or a test without a browser
  }
}

/** Whether this device is signed in. It may still be offline. */
export const session = signal(readSession());
if (typeof window !== 'undefined')
  window.addEventListener('storage', () => (session.value = readSession())); // another tab

const connection = () => import('./connection');

/**
 * The shared live connection, opened on first use. Ask for it each time instead of keeping it:
 * after `closeConnection` the old one never answers.
 */
export async function connect(): Promise<ConvexClient> {
  if (!BACKEND) throw new Error("Syncing isn't set up in this version of the app");
  return (await connection()).open(BACKEND);
}

/** For when the app is hidden. Calls still waiting for an answer never get one. */
export async function closeConnection(): Promise<void> {
  if (BACKEND) (await connection()).close();
}

/** For requests to BACKEND_SITE, as `Authorization: Bearer <token>`. Null when signed out. */
export async function accessToken(refresh = false): Promise<string | null> {
  if (!BACKEND || session.peek() === 'out') return null;
  return (await connection()).accessToken(BACKEND, refresh);
}

/** Ends the session and erases this device's boards. Works offline too. */
export async function signOut(): Promise<void> {
  if (!BACKEND) return;
  await (await connection()).signOut(BACKEND);
  // After the session, so that syncing has stopped and can't bring anything back.
  await (await import('../boards/store')).reset();
}
