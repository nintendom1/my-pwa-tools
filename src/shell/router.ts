import type { ComponentType } from 'preact';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { bindHistory } from './history';
import { confirmLeave, isGuarded } from './leaveGuard';
import { createNavigator, type LoadContext } from './navigation';
import { SETTINGS_ID } from './routes';
import { SettingsView } from './SettingsView';

async function loadWorkspace(id: string, { signal }: LoadContext): Promise<ComponentType> {
  if (id === SETTINGS_ID) return SettingsView;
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
  tools.map((t) => t.id),
);

export const navigate = (id: string): void => {
  if (isGuarded() && id !== shellNavigator.state.peek().current?.id) {
    void confirmLeave().then((leave) => leave && routing.navigate(id, true));
    return;
  }
  routing.navigate(id);
};
