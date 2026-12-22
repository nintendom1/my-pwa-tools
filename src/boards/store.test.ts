import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, unknown>();
let full = false;
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(disk.get(k)),
  update: async (k: string, change: (old: unknown) => unknown) => {
    if (full) throw new Error('QuotaExceededError');
    disk.set(k, structuredClone(change(structuredClone(disk.get(k)))));
  },
  keys: async () => [...disk.keys()],
  delMany: async (ks: string[]) => ks.forEach((k) => disk.delete(k)),
}));

/** A fresh copy of the store, as after reopening the app. */
async function open() {
  vi.resetModules();
  const store = await import('./store');
  await store.load();
  return store;
}
const addCard = (s: Awaited<ReturnType<typeof open>>, boardUid: string, title: string) => {
  const uid = s.newId();
  const columnId = s.boardOf(boardUid)!.columns[0]!.id;
  s.dispatch({ type: 'card.create', card: { uid, boardUid, title, columnId, order: 0 } });
  return uid;
};

describe('boards on this device', () => {
  beforeEach(() => disk.clear());

  it('refuses edits until the saved boards are read, so they are not overwritten', async () => {
    vi.resetModules();
    const s = await import('./store');
    s.createBoard('Too early');
    await s.load();
    expect(s.boards.value).toEqual([]);
  });

  it('keeps unsent edits, and that it is signed in, across a reopen', async () => {
    const a = await open();
    a.startSyncing();
    const board = a.createBoard('Demo');
    await a.save();
    const b = await open();
    expect(b.synced.value).toBe(true);
    const card = addCard(b, board, 'Written offline');
    expect(b.outbox.value.map((o) => o.type)).toEqual(['board.create', 'card.create']);
    expect(b.cardOf(card)?.title).toBe('Written offline');
  });

  it('turns boards made before signing in into edits to send', async () => {
    const s = await open();
    const board = s.createBoard('Demo');
    const card = addCard(s, board, 'Made first');
    const comment = s.newId();
    s.dispatch(
      { type: 'comment.add', uid: comment, boardUid: board, cardUid: card, text: 'Hi' },
      { type: 'comment.update', commentUid: comment, patch: { robot: true } },
      { type: 'card.update', cardUid: card, patch: { archived: true } },
    );
    s.startSyncing();
    expect(s.boardOf(board)?.name).toBe('Demo');
    expect(s.cardOf(card)?.archivedAt).toBeTruthy();
    expect(s.commentsOf(card)[0]?.author.robot).toBe(true);
    expect(s.outbox.value.length).toBe(5);
  });

  it('shows a server row under a newer unsent edit, then settles without a jump', async () => {
    const s = await open();
    s.startSyncing();
    const board = s.createBoard('Demo');
    const card = addCard(s, board, 'Mine');
    const row = { ...s.cardOf(card)!, body: 'From an agent' };
    s.dispatch({ type: 'card.update', cardUid: card, patch: { title: 'Mine, edited' } });
    s.merge({ boards: { [board]: s.boardOf(board)! }, cards: { [card]: row } }, '7');
    expect(s.cardOf(card)).toMatchObject({ title: 'Mine, edited', body: 'From an agent' });
    s.merge({ cards: { [card]: s.cardOf(card)! } }, '8');
    s.settle(s.outbox.value.map((o) => o.opId));
    expect(s.cardOf(card)).toMatchObject({ title: 'Mine, edited', body: 'From an agent' });
  });

  it('forgets an edit that another tab settled, so it is never sent again', async () => {
    const tabs: { onmessage?: (e: { data: unknown }) => void }[] = [];
    class Channel {
      onmessage?: (e: { data: unknown }) => void;
      constructor() {
        tabs.push(this);
      }
      postMessage(data: unknown) {
        for (const tab of tabs) if (tab !== this) tab.onmessage?.({ data: structuredClone(data) });
      }
    }
    vi.stubGlobal('window', { BroadcastChannel: Channel });
    vi.stubGlobal('BroadcastChannel', Channel);
    try {
      const a = await open();
      a.startSyncing();
      await a.save();
      const b = await open();
      const board = a.createBoard('Demo');
      addCard(a, board, 'Not settled yet');
      expect(b.outbox.value).toHaveLength(2);
      a.settle([a.outbox.value[0]!.opId]);
      expect(b.outbox.value.map((o) => o.type)).toEqual(['card.create']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the edits of two tabs that save before hearing each other', async () => {
    const a = await open();
    a.startSyncing();
    const board = a.createBoard('Demo');
    await a.save();
    const b = await open(); // no channel between them here, so neither ever hears the other
    addCard(a, board, 'From one');
    addCard(b, board, 'From the other');
    await Promise.all([a.save(), b.save()]);
    const titles = async () => (await open()).cardsOf(board).map((c) => c.title);
    expect((await titles()).sort()).toEqual(['From one', 'From the other']);

    a.settle(a.outbox.value.map((o) => o.opId));
    await a.save();
    expect((await open()).outbox.value).toMatchObject([{ card: { title: 'From the other' } }]);
    // Signing out and in again starts from nothing.
    await a.reset();
    a.startSyncing();
    await a.save();
    expect((await open()).outbox.value).toEqual([]);
  });

  it('says once that the device is full, and again only after a save has worked', async () => {
    const s = await open();
    const told = async () => {
      s.createBoard();
      await s.save();
      const text = s.refused.value;
      s.refused.value = null;
      return !!text;
    };
    full = true;
    expect([await told(), await told()]).toEqual([true, false]);
    full = false;
    expect(await told()).toBe(false);
    full = true;
    expect(await told()).toBe(true);
    full = false;
  });

  it('erases boards and their pictures on sign-out, and nothing else', async () => {
    const s = await open();
    s.createBoard('Demo');
    await s.save();
    disk.set('boards/image/1', 'picture');
    disk.set('image-cropping/meta', 'other tool');
    await s.reset();
    expect([...disk.keys()]).toEqual(['image-cropping/meta']);
  });
});
