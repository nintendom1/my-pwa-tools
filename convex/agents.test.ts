import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Change, Op } from '../src/boards/model/ops';
import { defaultBoard } from '../src/boards/model/view';
import { api } from './_generated/api';
import { hash } from './secrets';
import { backend, ownerOf, type Backend, type Owner } from './test.setup';

const CLIENT = 'https://claude.ai/oauth/test-client';
const BACK = 'https://claude.ai/callback';
const RESOURCE = 'https://backend.example/mcp';
const VERIFIER = 'v'.repeat(50);
const document = {
  client_id: CLIENT,
  client_name: 'Test\u202e agent',
  redirect_uris: [BACK, 'http://localhost/callback'],
  token_endpoint_auth_method: 'none',
};
const fetched = vi.fn(async (): Promise<Response> => Response.json(document));

let t: Backend;
let owner: Owner;
beforeEach(async () => {
  vi.stubGlobal('fetch', fetched);
  fetched.mockClear();
  t = backend();
  owner = await ownerOf(t);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Opens the authorize address and returns what follows `#/approve/`. */
async function ask(over: Record<string, string> = {}, without: string[] = []) {
  const params = await askParams(over);
  for (const name of without) params.delete(name);
  const response = await t.fetch(`/oauth/authorize?${params}`);
  expect(response.status).toBe(303);
  const [app, page] = response.headers.get('location')!.split('#/approve/');
  expect(app).toBe('https://app.example/tools/');
  return page!;
}
const askParams = async (over: Record<string, string> = {}) =>
  new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: BACK,
    response_type: 'code',
    code_challenge: await hash(VERIFIER),
    code_challenge_method: 'S256',
    resource: RESOURCE,
    state: 'their state',
    scope: 'offline_access',
    ...over,
  });
const post = (body: Record<string, string>) =>
  t.fetch('/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT, resource: RESOURCE, ...body }).toString(),
  });
const redeem = (code: string, over: Record<string, string> = {}) =>
  post({
    grant_type: 'authorization_code',
    code,
    code_verifier: VERIFIER,
    redirect_uri: BACK,
    ...over,
  });
const renew = (refresh_token: string) => post({ grant_type: 'refresh_token', refresh_token });
interface Tokens {
  access_token: string;
  refresh_token: string;
}
async function approve(requestId: string, access: 'read' | 'write' = 'write') {
  const answer = await owner.mutation(api.approvals.approve, { requestId, access });
  if (answer.status !== 'approved') throw new Error(answer.status);
  return new URL(answer.url).searchParams;
}
async function connect(access: 'read' | 'write' = 'write'): Promise<Tokens> {
  const code = (await approve(await ask(), access)).get('code')!;
  return (await redeem(code)).json();
}

const mcp = (token: string, method: string, params: object = {}, headers = {}) =>
  t.fetch('/mcp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
async function call(token: string, name: string, input: object = {}) {
  const response = await mcp(token, 'tools/call', { name, arguments: input });
  const { result } = await response.json();
  const text: string = result.content[0].text;
  return result.isError ? { error: text } : JSON.parse(text);
}

describe('connecting an agent', () => {
  it('goes from a 401 to working tools', async () => {
    const refused = await t.fetch('/mcp', { method: 'POST', body: '{}' });
    expect(refused.status).toBe(401);
    const link = /resource_metadata="https:\/\/backend\.example(.*)"/.exec(
      refused.headers.get('www-authenticate')!,
    )![1]!;
    expect(await (await t.fetch(link)).json()).toMatchObject({ resource: RESOURCE });

    const requestId = await ask();
    expect(await owner.mutation(api.approvals.read, { requestId })).toEqual({
      status: 'pending',
      clientName: 'Test agent',
      clientHost: 'claude.ai',
      redirectHost: 'claude.ai',
      local: false,
    });
    const back = await approve(requestId);
    expect(back.get('state')).toBe('their state');
    expect(back.get('iss')).toBe('https://backend.example');
    const code = back.get('code')!;
    expect((await redeem(code, { code_verifier: 'w'.repeat(50) })).status).toBe(400);
    const tokens: Tokens = await (await redeem(code)).json();
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });

    const hello = await mcp(tokens.access_token, 'initialize', { protocolVersion: '2025-06-18' });
    expect((await hello.json()).result).toMatchObject({
      protocolVersion: '2025-06-18',
      serverInfo: { name: 'my-pwa-tools' },
      instructions: expect.stringContaining('boards_list'),
    });
    expect((await t.fetch('/mcp')).status).toBe(405);
    // Neither codes nor tokens are stored.
    const stored = JSON.stringify(
      await t.run(async (ctx) => [
        await ctx.db.query('approvals').collect(),
        await ctx.db.query('agentTokens').collect(),
      ]),
    );
    for (const secret of [code, tokens.access_token, tokens.refresh_token])
      expect(stored).not.toContain(secret);
  });

  it('gives the same answer when approved twice, until the app has its access', async () => {
    const requestId = await ask();
    const approveIt = () => owner.mutation(api.approvals.approve, { requestId, access: 'read' });
    const first = await approveIt();
    expect(first.status).toBe('approved');
    expect(await approveIt()).toEqual(first);
    expect(await owner.mutation(api.approvals.deny, { requestId })).toEqual(first);
    await redeem((await approve(requestId)).get('code')!);
    expect(await approveIt()).toEqual({ status: 'done' });
    expect(await owner.mutation(api.approvals.read, { requestId })).toEqual({ status: 'done' });

    const other = await ask();
    const denied = await owner.mutation(api.approvals.deny, { requestId: other });
    expect(denied).toMatchObject({ url: expect.stringContaining('error=access_denied') });
    expect(
      await owner.mutation(api.approvals.approve, { requestId: other, access: 'read' }),
    ).toEqual(denied);
    expect(await owner.mutation(api.approvals.read, { requestId: 'made up' })).toEqual({
      status: 'expired',
    });
  });

  it('refuses unknown apps and other return addresses', async () => {
    for (const client_id of [
      'https://claude.ai.evil.example/x',
      'https://claude.ai:444/x',
      'https://claude.ai@evil.example/x',
      'http://claude.ai/x',
      'https://sub.chatgpt.com/x',
    ])
      expect(await ask({ client_id })).toBe('error-unknown-app');
    expect(fetched).not.toHaveBeenCalled();
    for (const redirect_uri of [
      'https://claude.ai/callback2',
      'https://evil.example/callback',
      'http://localhost.evil.example/callback',
      'http://localhost:80@evil.example/callback',
      'http://localhost:9999/other',
    ])
      expect(await ask({ redirect_uri })).toBe('error-unknown-app');
    for (const resource of ['https://other.example/mcp', ''])
      expect(await ask({ resource })).toBe('error-bad-request');
    const twice = new URLSearchParams([...(await askParams()), ['resource', RESOURCE]]);
    const answer = await t.fetch(`/oauth/authorize?${twice}`);
    expect(answer.headers.get('location')).toMatch(/error-bad-request$/);
    expect(await ask({}, ['resource'])).toMatch(/^[\w-]{43}$/); // left out: there is only one
    expect(await ask({ code_challenge_method: 'plain' })).toBe('error-bad-request');
    // A program on the owner's computer picks its own port, and the owner is told.
    const requestId = await ask({ redirect_uri: 'http://localhost:51234/callback' });
    expect(await owner.mutation(api.approvals.read, { requestId })).toMatchObject({ local: true });

    fetched.mockResolvedValueOnce(new Response(null, { status: 302 }));
    expect(await ask()).toBe('error-unavailable');
    fetched.mockResolvedValueOnce(Response.json({ ...document, pad: 'x'.repeat(20_000) }));
    expect(await ask()).toBe('error-unavailable');
  });

  it('renews access, forgives a lost reply and notices a copied token', async () => {
    vi.useFakeTimers();
    const first = await connect();
    const second: Tokens = await (await renew(first.refresh_token)).json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    vi.advanceTimersByTime(30_000);
    expect(await (await renew(first.refresh_token)).json()).toMatchObject({
      access_token: second.access_token,
      refresh_token: second.refresh_token,
    });
    vi.advanceTimersByTime(3_700_000);
    expect((await mcp(second.access_token, 'ping')).status).toBe(401); // expired
    const third: Tokens = await (await renew(second.refresh_token)).json();
    expect((await mcp(third.access_token, 'ping')).status).toBe(200);

    const reused = await renew(first.refresh_token);
    expect([reused.status, await reused.json()]).toEqual([400, { error: 'invalid_grant' }]);
    expect((await mcp(third.access_token, 'ping')).status).toBe(401);
    expect(await owner.query(api.agents.list, {})).toEqual([]);
  });

  it('forgives a lost reply to the first exchange, and ends the access of a copied code', async () => {
    vi.useFakeTimers();
    const code = (await approve(await ask())).get('code')!;
    const first: Tokens = await (await redeem(code)).json();
    vi.advanceTimersByTime(30_000);
    // Someone who only saw the code gets nothing, and changes nothing.
    expect((await redeem(code, { code_verifier: 'w'.repeat(50) })).status).toBe(400);
    expect(await (await redeem(code)).json()).toEqual({ ...first, expires_in: 3570 });
    expect(await owner.query(api.agents.list, {})).toHaveLength(1);
    expect((await mcp(first.access_token, 'ping')).status).toBe(200);
    vi.advanceTimersByTime(31_000);
    expect(await (await redeem(code)).json()).toEqual({ error: 'invalid_grant' });
    expect((await mcp(first.access_token, 'ping')).status).toBe(401);
    expect(await owner.query(api.agents.list, {})).toEqual([]);
  });

  it('ends the access of a code that comes back after a renewal', async () => {
    const code = (await approve(await ask())).get('code')!;
    const first: Tokens = await (await redeem(code)).json();
    const second: Tokens = await (await renew(first.refresh_token)).json();
    expect(await (await redeem(code)).json()).toEqual({ error: 'invalid_grant' });
    expect((await mcp(second.access_token, 'ping')).status).toBe(401);
  });

  it('answers calls from the web apps it lets in, and no other page', async () => {
    const { access_token: token } = await connect();
    const from = async (Origin: string) => {
      const response = await mcp(token, 'ping', {}, { Origin });
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
      return response.status;
    };
    for (const origin of ['https://claude.ai', 'https://chatgpt.com'])
      expect(await from(origin), origin).toBe(200);
    for (const origin of [
      'https://claude.ai.evil.example',
      'https://sub.claude.ai',
      'http://claude.ai',
      'https://claude.ai:444',
      'https://app.example',
      'null',
    ])
      expect(await from(origin), origin).toBe(403);
  });

  it('stops a disconnected agent at once', async () => {
    const tokens = await connect();
    expect((await mcp(tokens.access_token, 'ping')).status).toBe(200);
    const [agent] = await owner.query(api.agents.list, {});
    expect(agent).toMatchObject({ name: 'Test agent', host: 'claude.ai', access: 'write' });
    await owner.mutation(api.agents.disconnect, { id: agent!.id });
    expect((await mcp(tokens.access_token, 'ping')).status).toBe(401);
    expect(await (await renew(tokens.refresh_token)).json()).toEqual({ error: 'invalid_grant' });
  });
});

describe('what an agent can do', () => {
  let n = 0;
  const board = defaultBoard(() => `id${n++}`, 'Demo board', 0);
  const makeBoard = () => {
    const op: Op = { type: 'board.create', board, opId: 'make', at: 1 };
    return owner.mutation(api.sync.apply, { ops: [op] });
  };

  it('works on a board by name, marked as a robot', async () => {
    await makeBoard();
    const { access_token: token } = await connect();
    expect((await call(token, 'boards_list')).boards[0]).toMatchObject({ name: 'Demo board' });
    await call(token, 'boards_update_board', {
      board: 'demo board',
      categories: [{ name: 'Web' }],
      columns: [{ existing: 'done', position: 1 }],
    });
    const created = await call(token, 'boards_create_card', {
      ...{ board: 'Demo board', title: 'Fix it', category: 'web', type: 'Bug' },
      ...{ column: 'Planned', checklist: ['One', 'Two'] },
    });
    const { card } = created;
    const link = `https://app.example/tools/#/boards/${board.uid}/${card}`;
    expect(created.link).toBe(link);
    await call(token, 'boards_add_comment', { card, text: 'On it' });
    const full = await call(token, 'boards_get_card', { card });
    expect(full).toMatchObject({
      link,
      ...{ column: 'Planned', category: 'Web', type: 'Bug', raisedBy: 'Test agent (agent)' },
      comments: [{ author: 'Test agent (agent)', text: 'On it' }],
    });
    await call(token, 'boards_update_card', {
      ...{ card, category: 'none', checklist: [{ id: full.checklist[0].id, done: true }] },
    });
    await call(token, 'boards_move_card', { card, column: 'Building' });

    const found = await call(token, 'boards_get', { board: board.uid, columns: ['building'] });
    expect(found).toMatchObject({ total: 1, cards: [{ id: card, checklist: '1/2 done' }] });
    expect(found.cards[0].category).toBeUndefined();
    expect(found.board.columns[0].name).toBe('Done');
    expect((await call(token, 'boards_get', { board: 'Demo board', types: ['Chore'] })).total).toBe(
      0,
    );

    // Errors say what would have worked, and a tool that fails halfway changes nothing.
    expect(await call(token, 'boards_move_card', { card, column: 'Nope' })).toEqual({
      error: 'Unknown column "Nope". Valid: Backlog, Planned, Building, Try it out, Done',
    });
    const half = { card, title: 'Changed', checklist: [{ text: ' ' }] };
    expect(await call(token, 'boards_update_card', half)).toEqual({ error: 'Item is empty' });
    expect((await call(token, 'boards_get_card', { card })).title).toBe('Fix it');
    expect((await call(token, 'boards_create_card', { board: 'Demo board' })).error).toContain(
      'title',
    );
  });

  it('puts cards at the top or bottom of what a column shows', async () => {
    await makeBoard();
    const [first, second, , , done] = board.columns.map((c) => c.id);
    const send = (...changes: Change[]) =>
      owner.mutation(api.sync.apply, {
        ops: changes.map((c) => ({ ...c, opId: crypto.randomUUID(), at: Date.now() }) as Op),
      });
    const at = (uid: string, columnId: string, order: number): Change => ({
      type: 'card.create',
      card: { uid, boardUid: board.uid, title: uid, columnId, order },
    });
    const archived = (cardUid: string): Change => ({
      type: 'card.update',
      cardUid,
      patch: { archived: true },
    });
    await send(
      ...[at('a', first!, 1), at('b', first!, 2)],
      // Shown in the first column, because theirs goes away.
      ...[at('low', done!, -5), at('high', done!, 7)],
      { type: 'list.remove', boardUid: board.uid, list: 'columns', id: done! },
      // Not shown anywhere, so they don't count.
      ...[at('gone', first!, 50), { type: 'card.delete', cardUid: 'gone' } as const],
      ...[at('away', first!, -50), archived('away'), at('away2', done!, 90), archived('away2')],
      at('other', second!, 30),
    );
    const { access_token: token } = await connect();
    const order = async (uid: string) =>
      (await owner.query(api.sync.changes, { cursor: null })).cards.find((c) => c.uid === uid)!
        .order;
    const { card } = await call(token, 'boards_create_card', { board: board.uid, title: 'New' });
    expect(await order(card)).toBe(8);
    const move = async (uid: string, column: string, position: string) => {
      await call(token, 'boards_move_card', { card: uid, column, position });
      return order(uid);
    };
    expect(await move('b', 'Backlog', 'top')).toBe(-6);
    expect(await move('b', 'Backlog', 'top')).toBe(-6); // it doesn't count itself
    expect(await move('a', 'Planned', 'bottom')).toBe(31);
    expect(await move('a', 'Building', 'bottom')).toBe(0);
    const { cards } = await call(token, 'boards_get', { board: board.uid, columns: ['Backlog'] });
    expect(cards.map((c: { title: string }) => c.title)).toEqual(['b', 'low', 'high', 'New']);
  });

  it('finds the cards that changed or were commented on since a time', async () => {
    vi.useFakeTimers();
    await makeBoard();
    const { access_token: token } = await connect();
    const uids: string[] = [];
    for (const title of ['Quiet', 'Changed', 'Discussed', 'Comment removed'])
      uids.push((await call(token, 'boards_create_card', { board: board.uid, title })).card);
    const { comment } = await call(token, 'boards_add_comment', { card: uids[3], text: 'Old' });
    vi.advanceTimersByTime(60_000);
    const since = new Date().toISOString();
    const search = async (updatedSince: string) => {
      const found = await call(token, 'boards_get', { board: board.uid, updatedSince });
      return found.error ?? found.cards.map((c: { title: string }) => c.title);
    };
    expect(await search(since)).toEqual([]);
    vi.advanceTimersByTime(1000);
    await call(token, 'boards_update_card', { card: uids[1], priority: 'high' });
    await call(token, 'boards_add_comment', { card: uids[2], text: 'New' });
    // Made on a device that was offline: old by its own clock, but news to everyone else.
    const late = { type: 'card.create', opId: 'late', at: 5 } as const;
    const { columnId, ...rest } = { columnId: board.columns[0]!.id, order: 99 };
    await owner.mutation(api.sync.apply, {
      ops: [
        { ...late, card: { uid: 'l', boardUid: board.uid, title: 'Late', columnId, ...rest } },
        { type: 'comment.delete', commentUid: comment, opId: 'del', at: 6 },
      ],
    });
    expect(await search(since)).toEqual(['Changed', 'Discussed', 'Late']);
    expect(await search('2020-01-01')).toHaveLength(5);
    for (const bad of ['yesterday', '2026-13-01', '2026-01-31T09:00:00', '1767000000'])
      expect(await search(bad)).toContain(`updatedSince "${bad}" is not a time`);
  });

  it('neither lists nor runs changes for a read-only agent', async () => {
    await makeBoard();
    const { access_token: token } = await connect('read');
    const { tools } = (await (await mcp(token, 'tools/list')).json()).result;
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual([
      'boards_list',
      'boards_get',
      'boards_get_card',
    ]);
    expect(await call(token, 'boards_create_card', { board: 'Demo board', title: 'x' })).toEqual({
      error: 'Unknown tool "boards_create_card"',
    });
    expect((await owner.query(api.sync.changes, { cursor: null })).cards).toEqual([]);
  });

  it('speaks the 2026-07-28 protocol too, and limits how fast it is used', async () => {
    const { access_token: token } = await connect('read');
    const version = '2026-07-28';
    const _meta = { 'io.modelcontextprotocol/protocolVersion': version };
    const headers = { 'MCP-Protocol-Version': version, 'Mcp-Method': 'server/discover' };
    const found = await mcp(token, 'server/discover', { _meta }, headers);
    expect((await found.json()).result).toMatchObject({
      resultType: 'complete',
      supportedVersions: expect.arrayContaining([version, '2025-11-25']),
    });
    const mixed = await mcp(token, 'tools/list', { _meta }, headers);
    expect([mixed.status, (await mixed.json()).error.code]).toEqual([400, -32020]);

    let last = 200;
    for (let i = 0; i < 125 && last === 200; i++) last = (await mcp(token, 'ping')).status;
    expect(last).toBe(429);
  });
});
