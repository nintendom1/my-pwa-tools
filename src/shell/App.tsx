import { computed } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { boards, ready } from '../boards/store';
import { createClock } from '../motion/clock';
import type { MenuItem } from '../motion/HoloRows';
import { reducedMotion } from '../motion/reducedMotion';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { LeaveDialog } from './LeaveDialog';
import { MotionShell } from './MotionShell';
import { navigate, openNewBoard, routing, shellNavigator, startRouting } from './router';
import { boardId, SETTINGS_ID } from './routes';
import { isDesktop, sidebarCollapsed } from './state';
import { strip, watchInsets } from './strip';

const clock = createClock();
const settingsItem = { id: SETTINGS_ID, name: 'Settings', icon: '⚙️' };

// Compared as text, so editing a card does not re-render the whole shell.
const boardRows = computed(() =>
  JSON.stringify(boards.value.map(({ uid, name, icon }) => ({ id: boardId(uid), name, icon }))),
);
const boardItems = computed(() => JSON.parse(boardRows.value) as MenuItem[]);

export function App() {
  const reduced = reducedMotion.value;
  useEffect(startRouting, []);
  useEffect(watchInsets, []);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduced-motion', reduced);
  }, [reduced]);

  return (
    <>
      <MotionShell
        appName="My PWA Tools"
        items={tools}
        section={{
          title: 'Boards',
          items: boardItems.value,
          addLabel: 'New board',
          canAdd: ready.value,
          onAdd: openNewBoard,
        }}
        footer={[settingsItem]}
        nav={shellNavigator}
        onSelect={navigate}
        onCancel={routing.cancel}
        tokens={motionTokens}
        clock={clock}
        reduced={reduced}
        canPin={isDesktop.value}
        pinned={isDesktop.value && !sidebarCollapsed.value}
        onPinChange={(pinned) => (sidebarCollapsed.value = !pinned)}
        strip={strip.value}
      />
      <LeaveDialog />
    </>
  );
}
