import { signal } from '@preact/signals';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Loaded here because sync.ts imports it on first use, and fake timers don't wait for a file.
import '../../convex/_generated/api';
import type { Op } from './model/ops';
import type { Card } from './model/types';

const disk = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => structuredClone(disk.get(k)),
  update: async (k: string, change: (old: unknown) => unknown) =>
    void disk.set(k, structuredClone(change(structuredClone(disk.get(k))))),
  keys: async () => [...disk.keys()],
  delMany: async (all: string[]) => all.forEach((k) => disk.delete(k)),
}));
const connect = vi.fn();
const closeConnection = vi.fn();
const session = signal<'in' | 'out'>('out');
vi.mock('../account/client', () => ({ connect, closeConnection, session }));
const uploadImage = vi.fn();
vi.mock('./images', () => ({ uploadImage }));

type Store = typeof import('./store');
type Rows = import('./store').Snapshot;
interface Page {
  cursor: string;
  more: boolean;
}

/** The backend's contract in memory: ops applied once, rows in order of change, pages of 3. */
class FakeServer {
  constructor(private store: Store) {}
  rows: Rows = { boards: {}, cards: {}, comments: {} };
  log: { table: keyof Rows; uid: string }[] = [];
  results = new Map<string, { opId: string; error?: string }>();
  online = true;
  loseReplies = false;
  broken = false;
  calls: Op[][] = [];
  cursors: (string | null)[] = [];
  private waiting: (() => void)[] = [];
  private live = new Set<() => void>();

  apply(ops: Op[]) {
    this.calls.push(ops);
    if (this.broken || ops.some((op) => 'extra' in op)) throw new Error('Server Error');
    return ops.map((op) => {
      const result = this.results.get(op.opId) ?? this.change(op);
      this.results.set(op.opId, result);
      return result;
    });
  }
  change(op: Op, robot = false) {
    try {
      const next = this.store.applyOp(this.rows, op, { name: 'Sam', robot });
      for (const table of ['boards', 'cards', 'comments'] as const)
        for (const [uid, row] of Object.entries(next[table]))
          if (row !== this.rows[table][uid]) this.log.push({ table, uid });
      this.rows = next;
    } catch (e) {
      return { opId: op.opId, error: (e as Error).message };
    }
    return { opId: op.opId };
  }
  page(cursor: string | null) {
    const from = Number(cursor ?? 0);
    const to = Math.min(from + 3, this.log.length);
    const page = { boards: [] as unknown[], cards: [] as unknown[], comments: [] as unknown[] };
    for (const { table, uid } of this.log.slice(from, to)) page[table].push(this.rows[table][uid]);
    return { ...page, cursor: String(to), more: to < this.log.length } satisfies Page;
  }
  push() {
    for (const tell of [...this.live]) tell();
  }
  goOnline() {
    this.online = true;
    for (const go of this.waiting.splice(0)) go();
    this.push();
  }
  private network = () =>
    this.online ? Promise.resolve() : new Promise<void>((go) => this.waiting.push(go));

  client() {
    return {
      mutation: async (_: unknown, { ops }: { ops: Op[] }) => {
        await this.network();
        const results = this.apply(structuredClone(ops));
        if (this.loseReplies) return new Promise(() => undefined);
        // As the real client does: the live answer first, then the reply.
        this.push();
        return results;
      },
      query: async (_: unknown, { op }: { op: Op }) => !('extra' in op),
      onUpdate: (
        ref: FunctionReference<'query'>,
        { cursor }: { cursor: string | null },
        tell: (page: Page) => void,
      ) => {
        expect(getFunctionName(ref)).toBe('sync:changes');
        this.cursors.push(cursor);
        const answer = () => this.online && this.live.has(answer) && tell(this.page(cursor));
        this.live.add(answer);
        void this.network().then(answer);
        return () => this.live.delete(answer);
      },
    };
  }
}

let store: Store;
let server: FakeServer;
let onBoard = signal(true);
let page: { visibilityState: string; change?: () => void };
let stop: () => void;

function show(visible: boolean) {
  page.visibilityState = visible ? 'visible' : 'hidden';
  page.change!();
}
/** Reads the disk like a reopened app, and starts syncing. */
async function open() {
  vi.resetModules();
  store = await import('./store');
  const sync = await import('./sync');
  await store.load();
  stop = sync.startSync(onBoard);
}
const tick = (ms = 600) => vi.advanceTimersByTimeAsync(ms);
const cardOp = (board: string, title: string, uid = store.newId()) =>
  ({
    type: 'card.create',
    card: { uid, boardUid: board, title, columnId: 'c', order: 0 },
  }) as const;
const titles = (board: string) => store.cardsOf(board).map((c) => c.title);

/** A signed-in device with a board that the server has. */
async function setUp() {
  store.startSyncing();
  session.value = 'in';
  const board = store.createBoard('Demo board');
  await tick();
  expect(store.outbox.value).toEqual([]);
  server.calls = [];
  return board;
}

beforeEach(async () => {
  vi.useFakeTimers();
  disk.clear();
  session.value = 'out';
  onBoard = signal(true);
  page = { visibilityState: 'visible' };
  vi.stubGlobal('document', {
    get visibilityState() {
      return page.visibilityState;
    },
    addEventListener: (_: string, fn: () => void) => (page.change = fn),
    removeEventListener: () => undefined,
  });
  uploadImage.mockReset();
  closeConnection.mockClear();
  await open();
  server = new FakeServer(store);
  connect.mockReset().mockImplementation(async () => server.client());
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('syncing boards', () => {
  it('sends edits together, and nothing while signed out', async () => {
    const early = store.createBoard('Before signing in');
    await tick(5000);
    expect(connect).not.toHaveBeenCalled();
    store.startSyncing();
    session.value = 'in';
    await tick();
    expect(server.rows.boards[early]?.name).toBe('Before signing in');

    server.calls = [];
    store.dispatch(cardOp(early, 'One \ud83d')); // half an emoji, which the server can't take
    await tick(300);
    store.dispatch(cardOp(early, 'Two'));
    await tick(300);
    expect(server.calls.map((ops) => ops.length)).toEqual([2]);
    expect(store.outbox.value).toEqual([]);
    expect(titles(early).sort()).toEqual(['One \ufffd', 'Two']);
  });

  it('sends again after a lost reply, also after reopening the app, and applies it once', async () => {
    const board = await setUp();
    server.loseReplies = true;
    const op = cardOp(board, 'Kept');
    store.dispatch(op);
    await tick();
    expect(server.rows.cards[op.card.uid]).toBeDefined();
    expect(store.outbox.value).toHaveLength(1);
    const changes = server.log.length;

    stop();
    server.loseReplies = false;
    await open();
    expect(titles(board)).toEqual(['Kept']);
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(titles(board)).toEqual(['Kept']);
    expect(server.log.length).toBe(changes);
  });

  it('keeps edits while offline and sends them in order afterwards', async () => {
    const board = await setUp();
    server.online = false;
    const op = cardOp(board, 'First');
    store.dispatch(op);
    await tick(60_000);
    store.dispatch({ type: 'card.update', cardUid: op.card.uid, patch: { title: 'Second' } });
    await tick(60_000);
    expect(store.outbox.value).toHaveLength(2);
    server.goOnline();
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(server.rows.cards[op.card.uid]?.title).toBe('Second');
  });

  it('goes on over a new connection when another part of the app closed the shared one', async () => {
    const client = { ...server.client(), closed: false };
    connect.mockImplementation(async () => (client.closed ? server.client() : client));
    const board = await setUp();
    server.online = false; // the first edit gets no answer, and never will
    store.dispatch(cardOp(board, 'First'));
    await tick();
    client.closed = true;
    server.online = true;
    store.dispatch(cardOp(board, 'Second'));
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(titles(board).sort()).toEqual(['First', 'Second']);
  });

  it('says so when an edit is refused, and shows what the server has', async () => {
    const board = await setUp();
    const op = cardOp(board, 'Card');
    store.dispatch(op);
    await tick();
    // Deleted elsewhere; this device has not heard yet.
    server.change({ type: 'card.delete', cardUid: op.card.uid, opId: 'x', at: 2 });
    store.dispatch({ type: 'card.update', cardUid: op.card.uid, patch: { title: 'Late' } });
    expect(titles(board)).toEqual(['Late']);
    await tick();
    expect(store.refused.value).toBe('Card not found');
    expect(store.outbox.value).toEqual([]);
    expect(titles(board)).toEqual([]);
  });

  it('gives up only the edit the server cannot read, and none when the server fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const board = await setUp();
    server.broken = true;
    store.dispatch(cardOp(board, 'Before'), cardOp(board, 'Bad'), cardOp(board, 'After'));
    await tick(30_000);
    expect(store.outbox.value).toHaveLength(3);
    server.broken = false;
    store.outbox.value = store.outbox.value.map((op, i) => (i === 1 ? { ...op, extra: 1 } : op));
    await tick(60_000);
    expect(store.outbox.value).toEqual([]);
    expect(store.refused.value).toBe("An edit couldn't be saved");
    expect(titles(board).sort()).toEqual(['After', 'Before']);
  });

  it('finishes sending when the app is hidden, then disconnects, and goes on later', async () => {
    const board = await setUp();
    server.online = false;
    store.dispatch(cardOp(board, 'Mid-send'));
    await tick();
    show(false);
    await tick(1000);
    expect(closeConnection).not.toHaveBeenCalled();
    server.goOnline();
    await tick(10);
    expect(store.outbox.value).toEqual([]);
    expect(closeConnection).toHaveBeenCalledTimes(1);

    // Hidden with no network at all: gives up after a while, and the edit is still there.
    show(true);
    await tick();
    server.online = false;
    store.dispatch(cardOp(board, 'Later'));
    show(false);
    await tick(11_000);
    expect(closeConnection).toHaveBeenCalledTimes(2);
    expect(store.outbox.value).toHaveLength(1);
    server = Object.assign(new FakeServer(store), { rows: server.rows, log: server.log });
    show(true);
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(titles(board).sort()).toEqual(['Later', 'Mid-send']);
  });

  it('downloads every page on a new device without a board on screen, then stops', async () => {
    const other = await setUp();
    for (let i = 0; i < 7; i++)
      server.change({ ...cardOp(other, `Card ${i}`), opId: `${i}`, at: 1 });
    stop();
    disk.clear();
    onBoard.value = false;
    server.cursors = [];
    await open();
    store.startSyncing();
    await tick();
    expect(titles(other)).toHaveLength(7);
    expect(server.cursors).toEqual([null, '3', '6']);
    const calls = connect.mock.calls.length;
    await tick(60_000);
    expect(connect.mock.calls.length).toBe(calls);
    // Boards were cleared on this device while signed in: they come back.
    await store.reset();
    await tick();
    expect(titles(other)).toHaveLength(7);
  });

  it('keeps an unsent edit when a row for the same card comes in', async () => {
    const board = await setUp();
    const op = cardOp(board, 'Card');
    const uid = op.card.uid;
    store.dispatch(op);
    await tick();
    store.dispatch({ type: 'card.update', cardUid: uid, patch: { title: 'Mine' } });
    server.change(
      { type: 'card.update', cardUid: uid, patch: { body: 'Theirs' }, opId: 'x', at: 2 },
      true,
    );
    server.push();
    const both = { title: 'Mine', body: 'Theirs' } satisfies Partial<Card>;
    expect(store.outbox.value).toHaveLength(1);
    expect(store.cardOf(uid)).toMatchObject(both);
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(store.cardOf(uid)).toMatchObject(both);
    expect(server.rows.cards[uid]).toMatchObject(both);
  });

  it('never lets an edit leave the screen before its result is here', async () => {
    const board = await setUp();
    // So much news that the edit's own result is pages away.
    for (let i = 0; i < 8; i++)
      server.change({ ...cardOp(board, `Card ${i}`), opId: `${i}`, at: 1 });
    const op = cardOp(board, 'Mine');
    store.dispatch(op);
    let missing = false;
    const unsubscribe = store.outbox.subscribe(() => (missing ||= !store.cardOf(op.card.uid)));
    await tick();
    unsubscribe();
    expect(store.outbox.value).toEqual([]);
    expect(missing).toBe(false);
    expect(titles(board)).toHaveLength(9);
  });

  it('sends a picture once it is uploaded, without holding up other cards', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const board = await setUp();
    const op = cardOp(board, 'With a picture');
    const uid = op.card.uid;
    const image = { id: 'p', w: 1, h: 1 };
    uploadImage.mockRejectedValueOnce(new Error('Upload timed out'));
    uploadImage.mockResolvedValueOnce({ file: 'f', thumb: 't' });
    store.dispatch(op, { type: 'image.add', cardUid: uid, image }, cardOp(board, 'Other'));
    await tick();
    expect(Object.values(server.rows.cards).map((c) => c.title)).toContain('Other');
    expect(store.outbox.value).toHaveLength(1);
    await tick(5000);
    expect(server.rows.cards[uid]?.images).toEqual([{ ...image, file: 'f', thumb: 't' }]);
    expect(store.outbox.value).toEqual([]);

    uploadImage.mockResolvedValueOnce(null); // this device lost it
    store.dispatch({ type: 'image.add', cardUid: uid, image: { ...image, id: 'q' } });
    await tick();
    expect(store.outbox.value).toEqual([]);
    expect(store.cardOf(uid)?.images.map((i) => i.id)).toEqual(['p']);
    expect(store.refused.value).toBe('A picture is no longer on this device');
  });

  it('leaves nothing behind after signing out', async () => {
    const board = await setUp();
    session.value = 'out';
    await store.reset();
    server.change({ ...cardOp(board, 'Later'), opId: 'x', at: 1 });
    server.push();
    await tick(5000);
    expect([store.boards.value, store.cursor.value, store.synced.value]).toEqual([[], null, false]);
  });
});
