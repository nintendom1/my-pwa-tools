import { computed, effect } from '@preact/signals';
import { h, type ComponentType } from 'preact';
import { boards, createBoard, load } from '../boards/store';
import { startSync } from '../boards/sync';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { bindHistory } from './history';
import { confirmLeave, isGuarded } from './leaveGuard';
import { createNavigator, type LoadContext } from './navigation';
import { approvalOf, boardId, boardUidOf, parseBoardHash, SETTINGS_ID } from './routes';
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

export const shellNavigator = createNavigator<ComponentType>({
  load: loadWorkspace,
  delayMs: () => motionTokens.loading.delayMs,
});

export const routing = bindHistory(
  shellNavigator,
  {
    hash: () => location.hash,
    push: (hash) => (location.hash = hash),
    // replaceState fires no hashchange, so callers handle the change themselves
    replace: (hash) => history.replaceState(history.state, '', hash),
    back: () => history.back(),
    onChange: (fn) => window.addEventListener('hashchange', fn),
    go: (delta) => history.go(delta),
    index: () => {
      const idx = (history.state as { idx?: unknown } | null)?.idx;
      return typeof idx === 'number' ? idx : null;
    },
    stamp: (idx) => history.replaceState({ ...((history.state as object | null) ?? {}), idx }, ''),
  },
  () => [...tools.map((t) => t.id), ...boards.peek().map((b) => boardId(b.uid))],
);

/** Starts syncing and shows the first workspace. Only a link to a board has to wait for the saved boards. */
export function startRouting(): () => void {
  const stopSync = startSync(computed(() => !!boardUidOf(currentId.value)));
  const loaded = load();
  if (parseBoardHash(location.hash)) void loaded.then(routing.start);
  else routing.start();
  return stopSync;
}

// The open board was archived or cleared, here or in another tab: leave it.
const currentId = computed(() => shellNavigator.state.value.current?.id);
effect(() => {
  const uid = boardUidOf(currentId.value);
  if (uid && !boards.value.some((b) => b.uid === uid)) queueMicrotask(routing.recheck);
});

export const navigate = (id: string): void => {
  if (isGuarded() && id !== shellNavigator.state.peek().current?.id) {
    void confirmLeave().then((leave) => leave && routing.navigate(id, true));
    return;
  }
  routing.navigate(id);
};

/** Makes a board and opens it. Asks first, so staying in a guarded tool leaves no stray board. */
export const openNewBoard = (): void =>
  void confirmLeave().then((leave) => leave && routing.navigate(boardId(createBoard()), true));
