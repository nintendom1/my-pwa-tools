import { computed, effect, signal } from '@preact/signals';
import { h, type ComponentType } from 'preact';
import { boards, createBoard, load } from '../boards/store';
import { startSync } from '../boards/sync';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { readCard } from './boardRoute';
import { bindHistory } from './history';
import { confirmLeave, isGuarded } from './leaveGuard';
import { createNavigator, type LoadContext } from './navigation';
import {
  active,
  at,
  canSplit,
  createPane,
  flipped,
  holds,
  main,
  other,
  shownIn,
  suffix,
  type Pane,
} from './panes';
import { approvalOf, boardId, boardUidOf, hashFor, parseHash, SETTINGS_ID } from './routes';
import { SettingsView } from './SettingsView';

async function loadWorkspace(id: string, { signal }: LoadContext): Promise<ComponentType> {
  if (id === SETTINGS_ID) return SettingsView;
  const boardUid = boardUidOf(id);
  if (boardUid) {
    const { default: BoardView } = await import('../boards/ui/BoardView');
    return () => h('div', { class: 'workspace-fill' }, h(BoardView, { boardUid }));
  }
  const page = approvalOf(id);
  if (page) {
    const { default: ApprovePage } = await import('../account/ApprovePage');
    return () => h(ApprovePage, { page });
  }
  const tool = tools.find((t) => t.id === id);
  if (!tool) throw new Error(`Unknown tool "${id}"`);
  const module = await tool.load();
  await module.prepare?.(signal);
  return module.default;
}

const newPane = (): Pane =>
  createPane(
    createNavigator<ComponentType>({
      load: loadWorkspace,
      delayMs: () => motionTokens.loading.delayMs,
    }),
  );
active.value = main.value = newPane();

const workspaces = () => [...tools.map((t) => t.id), ...boards.peek().map((b) => boardId(b.uid))];

/** The address without the other side, which is not part of the main pane's history. */
const mainHash = () => location.hash.split('~')[0]!;
const setHash = (hash: string) => history.replaceState(history.state, '', (hash || '#') + suffix());

const routing = bindHistory(
  () => main.peek()!.nav,
  {
    hash: mainHash,
    push: (hash) => (location.hash = hash + suffix()),
    // replaceState fires no hashchange, so callers handle the change themselves
    replace: setHash,
    back: () => history.back(),
    onChange: (fn) =>
      window.addEventListener('hashchange', () => {
        followSplit();
        readCard();
        fn();
        noteSplit();
      }),
    go: (delta) => history.go(delta),
    index: () => {
      const idx = (history.state as { idx?: unknown } | null)?.idx;
      return typeof idx === 'number' ? idx : null;
    },
    stamp: (idx) => history.replaceState({ ...((history.state as object | null) ?? {}), idx }, ''),
  },
  workspaces,
  (id) => {
    // Already open on the other side: that side is what is left.
    if (holds(other.peek(), id)) drop(main.peek()!);
    else main.peek()!.nav.request(id);
  },
);

const started = signal(false);

/** Starts syncing and shows what the address asks for. Only a link to a board has to wait for the saved boards. */
export function startRouting(): () => void {
  const shown = computed(() => [shownIn(main.value), shownIn(other.value)]);
  const stopSync = startSync(computed(() => shown.value.some((id) => id && boardUidOf(id))));
  const loaded = load();
  const start = () => {
    readCard();
    const beside = besideInHash();
    routing.start();
    if (beside && canSplit.peek() && !holds(main.peek(), beside)) {
      const swapped = location.hash.includes('~~');
      addPane(beside);
      flipped.value = swapped;
    }
    started.value = true;
  };
  if (location.hash.includes('/boards/')) void loaded.then(start);
  else start();
  return stopSync;
}

// --- split view -------------------------------------------------------------

/** What the address wants on the other side, if that exists. */
function besideInHash(): string | null {
  const rest = location.hash.split(/~~?/)[1];
  if (!rest || approvalOf(parseHash(mainHash(), []))) return null;
  const id = parseHash(`#${rest}`, workspaces());
  return hashFor(id) === `#${rest}` ? id : null;
}

function addPane(id: string) {
  const pane = newPane();
  flipped.value = false;
  at.value = 0.5;
  other.value = pane;
  active.value = pane;
  pane.nav.request(id);
}

/** Closes a side without asking. What is left keeps running and gets the address. */
function drop(pane: Pane) {
  const left = pane === main.peek() ? other.peek() : main.peek();
  if (!left || !other.peek()) return;
  const promoted = left !== main.peek();
  // Nothing else happened since the split opened: undo its step, or Back would seem to do nothing.
  const { split } = (history.state ?? {}) as { split?: string };
  const undo = !promoted && split === mainHash() && location.hash.includes('~');
  other.value = null;
  main.value = left;
  flipped.value = false;
  active.value = left;
  pane.nav.dispose();
  if (undo) history.back();
  if (!promoted) return;
  const card = left.card.peek();
  // Its card was not opened by adding an entry, so closing it must not go back.
  history.replaceState({ ...(history.state as object | null), openedCard: false, split: '' }, '');
  setHash(hashFor(shownIn(left)!) + (card ? `/${card}` : ''));
}

/**
 * Back past the moment the split was opened closes it. Nothing here opens one: older entries may
 * still name a side that was closed since.
 */
function followSplit() {
  const pane = other.peek();
  if (pane && !location.hash.includes('~') && !isGuarded(pane.nav)) drop(pane);
}

/** The other side is part of the address, but changing it is not a Back step. */
function noteSplit() {
  const end = suffix();
  if (started.value && location.hash.slice(mainHash().length) !== end) setHash(mainHash());
}
effect(noteSplit);

const SETTLE_MS = 500;
// Too small for two sides. While a phone folds or turns it reports sizes that last only a moment.
effect(() => {
  if (canSplit.value || !other.value) return;
  const timer = setTimeout(() => {
    const game = [main.peek()!, other.peek()!].find((p) => isGuarded(p.nav));
    drop((game ?? active.peek()) === other.peek() ? main.peek()! : other.peek()!);
  }, SETTLE_MS);
  return () => clearTimeout(timer);
});

/** Opens something as the second side; null makes a new board. */
export function openBeside(id: string | null): void {
  const first = shownIn(main.peek());
  if (other.peek() || !first || (id && holds(main.peek(), id))) return;
  const beside = id ?? boardId(createBoard());
  // A step of its own, so Back closes the split again. The app may have opened without an address.
  const hash = mainHash() || hashFor(first);
  location.hash = `${hash}~${hashFor(beside).slice(1)}`;
  history.replaceState({ split: hash }, '');
  addPane(beside);
}

export async function closeSide(pane: Pane): Promise<void> {
  if (await confirmLeave(pane.nav)) drop(pane);
}

// --- navigation -------------------------------------------------------------

// An open board was archived or cleared, here or in another tab: leave it.
const gone = (pane: Pane | null) => {
  const uid = boardUidOf(pane?.nav.state.value.current?.id);
  return !!uid && !boards.value.some((b) => b.uid === uid);
};
effect(() => {
  if (gone(main.value)) queueMicrotask(routing.recheck);
});
effect(() => {
  const pane = other.value;
  if (pane && gone(pane)) queueMicrotask(() => pane === other.peek() && drop(pane));
});

export function cancel(pane: Pane): void {
  if (pane === main.peek()) routing.cancel();
  else pane.nav.cancel();
}

export function navigate(pane: Pane, id: string): void {
  const beside = pane === main.peek() ? other.peek() : main.peek();
  if (holds(beside, id)) {
    flipped.value = !flipped.peek();
    return;
  }
  if (id === pane.nav.state.peek().current?.id) return go(pane, id);
  if (!isGuarded(pane.nav)) return go(pane, id);
  void confirmLeave(pane.nav).then((leave) => leave && go(pane, id));
}

function go(pane: Pane, id: string) {
  if (pane === main.peek()) return routing.navigate(id, true);
  pane.card.value = null;
  pane.nav.request(id);
}

/** Makes a board and opens it. Asks first, so staying in a guarded tool leaves no stray board. */
export const openNewBoard = (pane: Pane): void =>
  void confirmLeave(pane.nav).then((leave) => leave && go(pane, boardId(createBoard())));
