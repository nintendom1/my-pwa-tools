import { describe, expect, it, vi } from 'vitest';
import type { Change, Op } from '../src/boards/model/ops';
import { defaultBoard } from '../src/boards/model/view';
import { api, internal } from './_generated/api';
import { backend, ownerOf, type Backend, type Owner } from './test.setup';

let n = 0;
const id = () => `id${n++}`;
const op = (change: Change, at = 1000): Op => ({ ...change, opId: id(), at });
const board = defaultBoard(id, 'Demo board', 0);
const columnId = board.columns[0]!.id;
const card = (uid: string, title = 'Card'): Change => ({
  type: 'card.create',
  card: { uid, boardUid: board.uid, title, columnId, order: 0 },
});
const comment = (uid: string, cardUid: string): Change => ({
  type: 'comment.add',
  uid,
  boardUid: board.uid,
  cardUid,
  text: 'Hi',
});

async function start(): Promise<{
  t: Backend;
  owner: Owner;
  send: (...c: Change[]) => Promise<unknown>;
}> {
  const t = backend();
  const owner = await ownerOf(t);
  const send = (...changes: Change[]) =>
    owner.mutation(api.sync.apply, { ops: changes.map((c) => op(c)) });
  await send({ type: 'board.create', board });
  return { t, owner, send };
}
const all = (owner: Owner) => owner.query(api.sync.changes, { cursor: null });

describe('sync', () => {
  it('answers a resend like the first time and never undoes newer edits', async () => {
    const { owner } = await start();
    const create = op(card('a'));
    const old = op({ type: 'card.update', cardUid: 'a', patch: { title: 'Old' } });
    const bad = op({ type: 'card.update', cardUid: 'a', patch: { title: ' ' } });
    const first = await owner.mutation(api.sync.apply, { ops: [create, old, bad] });
    expect(first).toEqual([
      { opId: create.opId },
      { opId: old.opId },
      { opId: bad.opId, error: 'Title is empty' },
    ]);
    const edit = op({ type: 'card.update', cardUid: 'a', patch: { title: 'New' } });
    await owner.mutation(api.sync.apply, { ops: [edit] });
    expect(await owner.mutation(api.sync.apply, { ops: [create, old, bad] })).toEqual(first);
    expect((await all(owner)).cards[0]!.title).toBe('New');
  });

  it('refuses what does not belong together, and dates from the future', async () => {
    const { owner, send } = await start();
    const stray = { ...board, uid: 'other' };
    await send({ type: 'board.create', board: stray }, card('a'));
    expect(
      await send(
        {
          ...card('b'),
          card: { uid: 'b', boardUid: 'gone', title: 'x', columnId, order: 0 },
        } as Change,
        { ...comment('c', 'a'), boardUid: 'other' } as Change,
        comment('d', 'gone'),
        { type: 'image.add', cardUid: 'a', image: { id: 'i', w: 1, h: 1, file: 'made up' } },
      ),
    ).toMatchObject([
      { error: 'Board not found' },
      { error: 'Card not found' },
      { error: 'Card not found' },
      { error: 'Picture not found' },
    ]);
    await owner.mutation(api.sync.apply, { ops: [op(card('late'), Date.now() + 1e9)] });
    const { cards } = await all(owner);
    expect(cards.map((c) => c.uid)).toEqual(['a', 'late']);
    expect(cards[1]!.createdAt).toBeLessThanOrEqual(Date.now());
  });

  it('pages through changes without losing rows that changed at the same moment', async () => {
    const { t, owner, send } = await start();
    const uids = Array.from({ length: 450 }, (_, i) => `c${i}`);
    // One commit with 150, one with 250 (across the 200 limit) and one with 50.
    for (const [from, to] of [
      [0, 150],
      [150, 400],
      [400, 450],
    ] as const)
      await t.run(async (ctx) => {
        for (const uid of uids.slice(from, to))
          await ctx.db.insert('cards', {
            ...{ uid, boardUid: board.uid, title: uid, body: '', columnId, order: 0 },
            ...{ priority: 'low', raisedBy: { name: 'Sam', robot: false } },
            ...{ createdAt: 1, updatedAt: 1, checklist: [], images: [] },
            changedAt: ctx.db.vars.commitTs,
          });
      });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    for (let more = true; more; pages++) {
      const news: Awaited<ReturnType<typeof all>> = await owner.query(api.sync.changes, { cursor });
      seen.push(...news.cards.map((c) => c.uid));
      ({ cursor, more } = news);
    }
    expect(seen).toEqual(uids);
    expect(pages).toBe(2);

    // Nothing new, then only the one card that changed, without Convex's own fields.
    expect((await owner.query(api.sync.changes, { cursor })).cards).toEqual([]);
    await send({ type: 'card.update', cardUid: 'c7', patch: { order: 5 } });
    const news = await owner.query(api.sync.changes, { cursor });
    expect(news.cards.map((c) => [c.uid, c.order])).toEqual([['c7', 5]]);
    expect(Object.keys(news.cards[0]!).filter((k) => /^_|changedAt/.test(k))).toEqual([]);
  });

  it('deleting a card takes its comments and pictures along', async () => {
    vi.useFakeTimers();
    const { t, owner, send } = await start();
    const store = () => t.run((ctx) => ctx.storage.store(new Blob(['x'], { type: 'image/png' })));
    const [file, thumb, unused] = [await store(), await store(), await store()];
    await send(card('a'), {
      type: 'image.add',
      cardUid: 'a',
      image: { id: 'i', w: 1, h: 1, file, thumb },
    });
    const uids = Array.from({ length: 130 }, (_, i) => `m${i}`);
    for (let i = 0; i < 130; i += 50)
      await send(...uids.slice(i, i + 50).map((u) => comment(u, 'a')));

    const get = (caller: Pick<Backend, 'fetch'>, name: string) => caller.fetch(`/files/${name}`);
    expect((await get(t, file)).status).toBe(401);
    expect(await (await get(owner, file)).text()).toBe('x');
    expect((await get(owner, 'nonsense')).status).toBe(404);

    // The daily cleanup only takes pictures that no card has, and leaves an offline device time.
    vi.advanceTimersByTime(29 * 24 * 60 * 60_000);
    await t.mutation(internal.cleanup.daily, {});
    expect((await get(owner, unused)).status).toBe(200);
    vi.advanceTimersByTime(36 * 60 * 60_000);
    await t.mutation(internal.cleanup.daily, {});
    expect((await get(owner, unused)).status).toBe(404);
    expect((await get(owner, file)).status).toBe(200);

    await send({ type: 'card.delete', cardUid: 'a' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { comments } = await all(owner);
    expect(comments).toHaveLength(130);
    expect(comments.every((c) => c.deletedAt && c.text === '')).toBe(true);
    expect((await get(owner, file)).status).toBe(404);
    expect(await t.run((ctx) => ctx.db.query('files').collect())).toEqual([]);
    vi.useRealTimers();
  });
});
