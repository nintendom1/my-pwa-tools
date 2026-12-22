/**
 * How an app gets access (OAuth 2.1 with PKCE, as MCP asks for):
 *   1. /oauth/authorize notes the request and opens the approval page in the app.
 *   2. The owner approves there (approvals.ts) and is sent back to the app with a one-time code.
 *   3. /oauth/token swaps the code for an access token (an hour) and a refresh token, which is
 *      replaced at every renewal.
 */
import { v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { env, httpAction, internalMutation, type MutationCtx } from './_generated/server';
import { allowsRedirect, fetchClient, isKnownClient, readText } from './clientDocument';
import { limiter } from './limits';
import { derive, hash, randomToken } from './secrets';

const REQUEST_MS = 30 * 60_000; // long enough to sign in on the way
const ACCESS_MS = 60 * 60_000;
const DAY = 24 * 60 * 60_000;
const REFRESH_MS = 90 * DAY;
/** How long a used refresh token is remembered, to notice a copy. */
const USED_MS = 30 * DAY;
/** A reply that got lost may be asked for again this long after. */
const GRACE_MS = 60_000;

export const issuer = () => process.env.CONVEX_SITE_URL!;
export const resource = () => `${issuer()}/mcp`;
export const RESOURCE_METADATA = '/.well-known/oauth-protected-resource/mcp';

export const resourceMetadata = httpAction(async () =>
  Response.json({
    resource: resource(),
    authorization_servers: [issuer()],
    bearer_methods_supported: ['header'],
    resource_name: 'My PWA Tools',
  }),
);

export const serverMetadata = httpAction(async () =>
  Response.json({
    issuer: issuer(),
    authorization_endpoint: `${issuer()}/oauth/authorize`,
    token_endpoint: `${issuer()}/oauth/token`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    scopes_supported: ['offline_access'],
  }),
);

/** The parameter, or '' if it is missing or given twice. */
const one = (params: URLSearchParams, name: string): string => {
  const all = params.getAll(name);
  return all.length === 1 ? all[0]! : '';
};

/** Always lands on our own page: sending anyone to an unapproved address would be an open redirect. */
const toApp = (page: string) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: `${env.SITE_URL}#/approve/${page}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });

export const authorize = httpAction(async (ctx, request) => {
  const params = new URL(request.url).searchParams;
  const clientId = one(params, 'client_id');
  if (!isKnownClient(clientId)) return toApp('error-unknown-app');
  if (!(await limiter.limit(ctx, 'authorize')).ok) return toApp('error-busy');
  const client = await fetchClient(clientId);
  if (!client) return toApp('error-unavailable');
  const redirectUri = one(params, 'redirect_uri');
  if (!allowsRedirect(client, redirectUri)) return toApp('error-unknown-app');
  const codeChallenge = one(params, 'code_challenge');
  const state = one(params, 'state');
  if (
    one(params, 'response_type') !== 'code' ||
    one(params, 'code_challenge_method') !== 'S256' ||
    !/^[\w-]{43}$/.test(codeChallenge) ||
    // There is only one, so leaving it out is harmless. Another one is not.
    (params.has('resource') && one(params, 'resource') !== resource()) ||
    params.getAll('state').length > 1 ||
    state.length > 2000
  )
    return toApp('error-bad-request');
  const requestId = randomToken();
  await ctx.runMutation(internal.oauth.saveRequest, {
    requestId,
    clientId,
    clientName: client.name,
    redirectUri,
    codeChallenge,
    ...(params.has('state') && { state }),
  });
  return toApp(requestId);
});

export const saveRequest = internalMutation({
  args: {
    requestId: v.string(),
    clientId: v.string(),
    clientName: v.string(),
    redirectUri: v.string(),
    codeChallenge: v.string(),
    state: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert('approvals', {
      ...args,
      status: 'pending',
      expiresAt: Date.now() + REQUEST_MS,
    });
    return null;
  },
});

// --- tokens -------------------------------------------------------------------

const reply = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
const refuse = (error: string) => reply(400, { error });

export const token = httpAction(async (ctx, request) => {
  const text = await readText(request, 10_000);
  if (text === null) return refuse('invalid_request');
  const params = new URLSearchParams(text);
  const grant = one(params, 'grant_type');
  const clientId = one(params, 'client_id');
  if (!clientId || params.getAll('resource').length > 1) return refuse('invalid_request');
  // The same as in step 1.
  if (params.has('resource') && one(params, 'resource') !== resource())
    return refuse('invalid_target');

  let refresh: string;
  let result: Issued;
  if (grant === 'authorization_code') {
    const code = one(params, 'code');
    const verifier = one(params, 'code_verifier');
    if (!code || !verifier) return refuse('invalid_request');
    // Worked out from the code, so asking twice gives the same pair instead of a second one.
    refresh = await derive('refresh', code);
    result = await ctx.runMutation(internal.oauth.redeem, {
      codeHash: await hash(code),
      codeChallenge: await hash(verifier),
      clientId,
      redirectUri: one(params, 'redirect_uri'),
      accessHash: await hash(await derive('access', refresh)),
      refreshHash: await hash(refresh),
    });
  } else if (grant === 'refresh_token') {
    const presented = one(params, 'refresh_token');
    if (!presented) return refuse('invalid_request');
    // The same for renewals.
    refresh = await derive('refresh', presented);
    result = await ctx.runMutation(internal.oauth.renew, {
      presentedHash: await hash(presented),
      clientId,
      accessHash: await hash(await derive('access', refresh)),
      refreshHash: await hash(refresh),
    });
  } else return refuse('unsupported_grant_type');

  if (result === null) return refuse('invalid_grant');
  return reply(200, {
    access_token: await derive('access', refresh),
    token_type: 'Bearer',
    expires_in: result,
    refresh_token: refresh,
  });
});

/** Seconds the access token is good for, or null when refused. A throw would undo a disconnect. */
const issued = v.union(v.number(), v.null());
type Issued = Infer<typeof issued>;
const pair = { accessHash: v.string(), refreshHash: v.string() };
const seconds = (until: number) => Math.max(0, Math.floor((until - Date.now()) / 1000));

async function addTokens(
  ctx: MutationCtx,
  agentId: Id<'agents'>,
  { accessHash, refreshHash }: { accessHash: string; refreshHash: string },
) {
  const now = Date.now();
  await ctx.db.insert('agentTokens', {
    agentId,
    accessHash,
    refreshHash,
    accessExpiresAt: now + ACCESS_MS,
    refreshExpiresAt: now + REFRESH_MS,
  });
  return seconds(now + ACCESS_MS);
}

/**
 * For a code or refresh token that comes back after its one use. That is fine if the reply got
 * lost: soon after, and nobody has used what it held. Otherwise two parties hold the same secret,
 * and one of them should not, so the app is disconnected.
 */
async function repeat(
  ctx: MutationCtx,
  agentId: Id<'agents'>,
  refreshHash: string,
): Promise<Issued> {
  if (!(await ctx.db.get('agents', agentId))) return null;
  const given = await tokensOf(ctx, refreshHash);
  if (given && given.usedAt === undefined && Date.now() < given._creationTime + GRACE_MS)
    return seconds(given.accessExpiresAt);
  await disconnect(ctx, agentId);
  return null;
}

const tokensOf = (ctx: MutationCtx, refreshHash: string) =>
  ctx.db
    .query('agentTokens')
    .withIndex('by_refreshHash', (q) => q.eq('refreshHash', refreshHash))
    .unique();

export const redeem = internalMutation({
  args: {
    codeHash: v.string(),
    codeChallenge: v.string(),
    clientId: v.string(),
    redirectUri: v.string(),
    ...pair,
  },
  returns: issued,
  handler: async (ctx, args): Promise<Issued> => {
    const row = await ctx.db
      .query('approvals')
      .withIndex('by_codeHash', (q) => q.eq('codeHash', args.codeHash))
      .unique();
    if (
      !row?.access ||
      row.clientId !== args.clientId ||
      row.redirectUri !== args.redirectUri ||
      row.codeChallenge !== args.codeChallenge
    )
      return null;
    if (row.agentId) return await repeat(ctx, row.agentId, args.refreshHash);
    if (row.status !== 'approved' || row.expiresAt <= Date.now()) return null;
    const agentId = await ctx.db.insert('agents', {
      name: row.clientName,
      clientId: row.clientId,
      access: row.access,
    });
    await ctx.db.patch('approvals', row._id, { status: 'done', agentId });
    return await addTokens(ctx, agentId, args);
  },
});

export const renew = internalMutation({
  args: { presentedHash: v.string(), clientId: v.string(), ...pair },
  returns: issued,
  handler: async (ctx, args): Promise<Issued> => {
    const now = Date.now();
    const row = await tokensOf(ctx, args.presentedHash);
    const agent = row && (await ctx.db.get('agents', row.agentId));
    if (!agent || agent.clientId !== args.clientId || row.refreshExpiresAt <= now) return null;
    if (row.usedAt !== undefined) return await repeat(ctx, agent._id, args.refreshHash);
    await ctx.db.patch('agentTokens', row._id, { usedAt: now, refreshExpiresAt: now + USED_MS });
    return await addTokens(ctx, agent._id, args);
  },
});

/** Its tokens stop working with it, and the daily cleanup removes them. */
export async function disconnect(ctx: MutationCtx, agentId: Id<'agents'>) {
  if (await ctx.db.get('agents', agentId)) await ctx.db.delete('agents', agentId);
}
