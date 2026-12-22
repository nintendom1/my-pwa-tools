import { useEffect } from 'preact/hooks';
import { createClock } from '../motion/clock';
import { reducedMotion } from '../motion/reducedMotion';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { LeaveDialog } from './LeaveDialog';
import { MotionShell } from './MotionShell';
import { navigate, routing, shellNavigator, startRouting } from './router';
import { SETTINGS_ID } from './routes';
import { isDesktop, sidebarCollapsed } from './state';

const clock = createClock();
const settingsItem = { id: SETTINGS_ID, name: 'Settings', icon: '⚙️' };

export function App() {
  const reduced = reducedMotion.value;
  useEffect(startRouting, []);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduced-motion', reduced);
  }, [reduced]);

  return (
    <>
      <MotionShell
        appName="My PWA Tools"
        items={tools}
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
      />
      <LeaveDialog />
    </>
  );
}
