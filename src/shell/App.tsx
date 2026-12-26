import { computed } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { boards, ready } from '../boards/store';
import { createClock } from '../motion/clock';
import type { MenuItem } from '../motion/HoloRows';
import { reducedMotion } from '../motion/reducedMotion';
import { motionTokens } from '../motion/tokens';
import { tools } from '../tools/registry';
import { Divider } from './Divider';
import { immersive } from './immersive';
import { LeaveDialog } from './LeaveDialog';
import { MotionShell } from './MotionShell';
import {
  active,
  at,
  axis,
  canSplit,
  flipped,
  isSplit,
  main,
  other,
  PaneProvider,
  shownIn,
  size,
  type Pane,
} from './panes';
import { cancel, closeSide, navigate, openBeside, openNewBoard, startRouting } from './router';
import { approvalOf, boardId, SETTINGS_ID } from './routes';
import { isDesktop, sidebarCollapsed } from './state';
import { strip, watchInsets } from './strip';

const clock = createClock();
const mainTools = tools.filter((t) => !t.section);
const funSection = { title: 'Fun', items: tools.filter((t) => t.section === 'fun') };
const settingsItem = { id: SETTINGS_ID, name: 'Settings', icon: '⚙️' };

// Compared as text, so editing a card does not re-render the whole shell.
const boardRows = computed(() =>
  JSON.stringify(boards.value.map(({ uid, name, icon }) => ({ id: boardId(uid), name, icon }))),
);
const boardItems = computed(() => JSON.parse(boardRows.value) as MenuItem[]);

/** Follows the window's size and which side was used last. */
function watchPanes(): () => void {
  const off = new AbortController();
  const options = { signal: off.signal, capture: true };
  const measure = () => (size.value = { width: innerWidth, height: innerHeight });
  const use = (el: Element | null) => {
    const key = el?.closest<HTMLElement>('[data-pane]')?.dataset.pane;
    const pane = [main.peek(), other.peek()].find((p) => p && String(p.key) === key);
    if (pane) active.value = pane;
  };
  measure();
  window.addEventListener('resize', measure, options);
  window.addEventListener('pointerdown', (e) => use(e.target as Element), options);
  window.addEventListener('focusin', (e) => use(e.target as Element), options);
  // A tap inside a game's frame only shows as the window losing focus to it.
  window.addEventListener(
    'blur',
    () => document.activeElement?.tagName === 'IFRAME' && use(document.activeElement),
    options,
  );
  return () => off.abort();
}

export function App() {
  const reduced = reducedMotion.value;
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stops = [watchInsets(), watchPanes(), startRouting()];
    return () => stops.forEach((stop) => stop());
  }, []);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduced-motion', reduced);
  }, [reduced]);

  const split = isSplit.value;
  const wasSplit = useRef(split);
  // The button that closed a side went with it, so focus goes to what is left.
  useLayoutEffect(() => {
    const closed = wasSplit.current && !split;
    wasSplit.current = split;
    if (!closed || document.activeElement !== document.body) return;
    for (const name of ['.tool-title', '.shell > .glass > .menu-button']) {
      if (document.activeElement === document.body)
        root.current?.querySelector<HTMLElement>(name)?.focus({ preventScroll: true });
    }
  }, [split]);
  const first = flipped.value ? other.value : main.value;
  const sideOf = (pane: Pane) => (pane === first ? 'first' : 'second');
  // In the order they were made: moving a pane in the document would restart a game in it.
  const panes = [main.value!, ...(other.value ? [other.value] : [])].sort((a, b) => a.key - b.key);

  return (
    <>
      <div
        ref={root}
        class={`panes${split ? ` split split-${axis.value}` : ''}`}
        style={{ '--at': `${at.value * 100}%` }}
      >
        {panes.map((pane) => {
          const side = sideOf(pane);
          const approval = approvalOf(shownIn(pane) ?? '');
          // An approval is shown on its own, whatever is open.
          const fills = immersive.value === pane || !!approval;
          // The strip belongs to the side that touches it.
          const atStrip = !split || fills || (side === 'first') === (strip.value === 'left');
          return (
            <div
              key={pane.key}
              class={`pane${fills ? ' fills' : ''}`}
              data-pane={pane.key}
              data-side={side}
              data-active={active.value === pane}
            >
              <PaneProvider value={pane}>
                <MotionShell
                  appName="My PWA Tools"
                  items={mainTools}
                  sections={[
                    funSection,
                    {
                      title: 'Boards',
                      items: boardItems.value,
                      add: {
                        label: 'New board',
                        enabled: ready.value,
                        run: () => openNewBoard(pane),
                      },
                    },
                  ]}
                  footer={[settingsItem]}
                  nav={pane.nav}
                  onSelect={(id) => navigate(pane, id)}
                  onCancel={() => cancel(pane)}
                  onOpenBeside={!split && !approval && canSplit.value ? openBeside : undefined}
                  onClose={split ? () => void closeSide(pane) : undefined}
                  tokens={motionTokens}
                  clock={clock}
                  reduced={reduced}
                  canPin={isDesktop.value}
                  pinned={isDesktop.value && !split && !sidebarCollapsed.value}
                  onPinChange={(pinned) => (sidebarCollapsed.value = !pinned)}
                  strip={atStrip ? strip.value : null}
                  immersive={immersive.value === pane}
                  secondary={pane !== main.value}
                />
              </PaneProvider>
            </div>
          );
        })}
        {split && (
          <Divider
            axis={axis.value}
            panes={root}
            onClose={(side) => {
              const pane = panes.find((p) => sideOf(p) === side);
              if (pane) void closeSide(pane);
            }}
          />
        )}
      </div>
      <LeaveDialog />
    </>
  );
}
