/**
 * Keeps this device's boards and the server the same: sends the outbox and follows what changed.
 * Edits are already saved on the device, so stopping at any point loses nothing. What the server
 * may have seen is simply sent again, and it answers a repeat the way it answered the first time.
 */
import { batch, effect, signal, untracked, type ReadonlySignal } from '@preact/signals';
import type { ConvexClient } from 'convex/browser';
import { closeConnection, connect, session } from '../account/client';
import { targetOf, type Op } from './model/ops';
import {
  archivedBoards,
  boards,
  cardOf,
  cursor,
  merge,
  outbox,
  ready,
  refused,
  save,
  settle,
  startSyncing,
  synced,
} from './store';

/** Groups typing into fewer calls. */
const PAUSE_MS = 500;
/** What the server takes at once. */
const MAX_OPS = 50;
/** The server sends everything after our position again on each change, so now and then move it. */
const MOVE_ROWS = 50;
/** How long a hidden app may go on sending. */
const LAST_MS = 10_000;
const RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;

const loadApi = async () => (await import('../../convex/_generated/api')).api;
const byUid = <T extends { uid: string }>(rows: T[]): Record<string, T> =>
  Object.fromEntries(rows.map((row) => [row.uid, row]));
// By its data, because checking the class would load Convex before it is needed.
const isSignedOut = (e: unknown) => (e as { data?: unknown } | null)?.data === 'Not signed in';

/**
 * Half an emoji, as cutting text to a length can leave, makes the server hang up without a word,
 * and the connection would then send it again forever.
 */
const wholeText = (ops: Op[]): Op[] =>
  JSON.parse(
    JSON.stringify(ops, (_, value: unknown) =>
      typeof value === 'string' ? value.replace(/\p{Surrogate}/gu, '\ufffd') : value,
    ),
  ) as Op[];

/** There is more to download, so go on even without a board on screen. */
const behind = signal(false);
let run: ReturnType<typeof begin> | null = null;

/**
 * Call once. Syncs while the app is visible, signed in and showing a board, and otherwise only
 * until this device has the boards and the server has the edits.
 */
export function startSync(boardOnScreen: ReadonlySignal<boolean>): () => void {
  const isVisible = () => document.visibilityState === 'visible';
  const visible = signal(isVisible());
  const onVisibility = () => (visible.value = isVisible());
  document.addEventListener('visibilitychange', onVisibility);
  const dispose = effect(() => {
    const signedIn = ready.value && session.value === 'in';
    // "Clear" was used while signed in: get the boards again. Boards made before signing in are
    // left alone here, because signing in turns them into edits to send.
    if (signedIn && !synced.value && !boards.value.length && !archivedBoards.value.length)
      startSyncing();
    const allowed = signedIn && synced.value;
    const waiting = outbox.value.length > 0;
    const needed = boardOnScreen.value || cursor.value === null || behind.value || waiting;
    const shown = visible.value;
    untracked(() => {
      if (!allowed) {
        run?.stop();
        behind.value = false;
      } else if (!shown) run?.finish();
      else if (needed) {
        if (run?.disconnected()) run.stop();
        (run ??= begin()).go(waiting);
      } else run?.stop();
    });
  });
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    dispose();
    run?.stop();
  };
}

/** One stretch of syncing. */
function begin() {
  let over = false;
  let client: ConvexClient | undefined;
  let api: Awaited<ReturnType<typeof loadApi>>;

  // --- receiving ---
  let unsubscribe: (() => void) | null = null;
  /** The position our rows belong to, to notice when another tab replaced them. */
  let position: string | null;
  /** True while the live answer reaches up to now, so it holds the result of every sent edit. */
  let current = false;

  function listen() {
    unsubscribe?.();
    current = false;
    position = cursor.peek();
    unsubscribe = client!.onUpdate(
      api.sync.changes,
      { cursor: position },
      (page) => {
        if (over || !synced.peek()) return;
        if (cursor.peek() !== position) return listen();
        failures = 0;
        const rows = page.boards.length + page.cards.length + page.comments.length;
        position = page.cursor;
        // Together, or the pause between two pages would look like having everything.
        batch(() => {
          behind.value = page.more;
          if (rows || cursor.peek() !== page.cursor)
            merge(
              {
                boards: byUid(page.boards),
                cards: byUid(page.cards),
                comments: byUid(page.comments),
              },
              page.cursor,
            );
        });
        current = !page.more;
        settleAnswered();
        if (!over && (page.more || rows >= MOVE_ROWS)) listen();
      },
      () => {
        unsubscribe?.();
        unsubscribe = null;
        current = false;
        retry();
      },
    );
  }

  // --- sending ---
  /** Edits the server has answered, with the reason if it refused. */
  const answered = new Map<string, string | undefined>();

  /** Not before `current`, or an edit would leave the screen before its result is here. */
  function settleAnswered() {
    if (!current || !answered.size) return;
    const results = [...answered];
    answered.clear();
    settle(results.map(([opId]) => opId));
    const error = results.find(([, reason]) => reason)?.[1];
    if (error) refused.value = error;
  }
  function answer(opId: string, error?: string) {
    failures = 0;
    answered.set(opId, error);
  }

  /** Sends the next edits, or else one picture. False if there was nothing to do. */
  async function sendNext(): Promise<boolean> {
    let picture: (Op & { type: 'image.add' }) | undefined;
    const held = new Set<string>();
    const ops: Op[] = [];
    for (const op of outbox.peek()) {
      const { uid } = targetOf(op);
      if (answered.has(op.opId) || held.has(uid)) continue;
      if (op.type === 'image.add' && !op.image.file) {
        // Pictures are slow. Until one is there, only later edits of the same card wait for it.
        picture ??= op;
        held.add(uid);
      } else if (ops.push(op) === MAX_OPS) break;
    }
    if (ops.length) await send(wholeText(ops));
    else if (picture) await upload(picture);
    else return false;
    return true;
  }

  async function send(ops: Op[]): Promise<void> {
    try {
      const results = await client!.mutation(api.sync.apply, { ops });
      for (const { opId, error } of results) answer(opId, error);
    } catch (e) {
      // Without a network the call just waits, so this is the server refusing all of it.
      if (over || isSignedOut(e)) throw e;
      if (ops.length > 1) {
        for (const op of ops) if (!over) await send([op]);
        return;
      }
      // Only an edit that can never be sent may be given up. Anything else is tried again.
      if (await client!.query(api.sync.wellFormed, { op: ops[0] })) throw e;
      answer(ops[0]!.opId, "An edit couldn't be saved");
    }
    if (!over) settleAnswered();
  }

  async function upload(op: Op & { type: 'image.add' }) {
    const { uploadImage } = await import('./images');
    const files = await uploadImage(op.image.id);
    if (over) return;
    if (files) {
      // Kept in the outbox, so a resend uses the same files.
      outbox.value = outbox
        .peek()
        .map((o) => (o.opId === op.opId ? { ...op, image: { ...op.image, ...files } } : o));
      void save();
      return;
    }
    // Usually removed again before it was sent. If the card still shows it, the owner should know.
    const shown = cardOf(op.cardUid)?.images.some((i) => i.id === op.image.id);
    answer(op.opId, shown ? 'A picture is no longer on this device' : undefined);
    settleAnswered();
  }

  // --- when ---
  let busy = false;
  let ending = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Infinity;
  let last: ReturnType<typeof setTimeout> | undefined;

  function soon(ms: number) {
    const at = Date.now() + ms;
    if (over || due <= at) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => {
      due = Infinity;
      void work();
    }, ms);
  }
  const retry = () => soon(Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** failures++));

  async function work() {
    if (busy || over) return; // when busy, the loop below picks up what is new
    busy = true;
    try {
      if (!client) {
        const [c, a] = await Promise.all([connect(), loadApi()]);
        if (over) return;
        client = c;
        api = a;
      }
      if (!unsubscribe) listen();
      while (!over && (await sendNext()));
      if (ending && !outbox.peek().length) stop();
    } catch (e) {
      if (!over && !isSignedOut(e)) console.error(e);
      retry();
    } finally {
      busy = false;
    }
  }

  function stop() {
    if (over) return;
    over = true;
    clearTimeout(timer);
    clearTimeout(last);
    unsubscribe?.();
    run = null;
    if (ending) void closeConnection();
  }

  return {
    stop,
    /** Someone else closed the shared connection, so nothing we wait for will come. */
    disconnected: () => !!client?.closed,
    /** Something changed: there are edits to send, or the app is visible again. */
    go(waiting: boolean) {
      ending = false;
      clearTimeout(last);
      last = undefined;
      if (unsubscribe && cursor.peek() !== position) listen();
      if (!client) void work();
      else if (waiting) soon(PAUSE_MS);
    },
    /** The app was hidden: send what is left, then disconnect. */
    finish() {
      ending = true;
      last ??= setTimeout(stop, LAST_MS);
      // Not at once: text that is being typed is saved at this same moment.
      soon(0);
    },
  };
}
