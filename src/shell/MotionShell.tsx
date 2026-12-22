/**
 * Header, menu, sidebar, echo and loading boundary around a navigator. The app renders it with the
 * real tool registry; the Branding playground renders it with simulated tools.
 */
import type { ComponentType } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { BlurThrough } from '../motion/BlurThrough';
import type { Clock } from '../motion/clock';
import { emitEcho } from '../motion/echo';
import { GlassMenu, paintGlass } from '../motion/GlassMenu';
import { HoloRows, MenuSectionRows, type MenuItem, type MenuSection } from '../motion/HoloRows';
import { LoadingPanel } from '../motion/LoadingPanel';
import { createMenuMotion, type MenuMotion } from '../motion/menuMotion';
import type { MotionTokens } from '../motion/tokens';
import { useMenuGesture } from '../motion/useMenuGesture';
import { immersive } from './immersive';
import { isPending, type Navigator } from './navigation';
import { ToolHeader } from './ToolHeader';

export function MotionShell({
  appName,
  items,
  section,
  footer,
  nav,
  onSelect,
  onCancel,
  tokens,
  clock,
  reduced,
  canPin,
  pinned,
  onPinChange,
  preview = false,
}: {
  appName: string;
  items: MenuItem[];
  /** more rows under the items, such as Boards */
  section?: MenuSection;
  footer: MenuItem[];
  nav: Navigator<ComponentType>;
  onSelect: (id: string) => void;
  onCancel: () => void;
  tokens: MotionTokens;
  clock: Clock;
  reduced: boolean;
  /** wide enough for a sidebar */
  canPin: boolean;
  pinned: boolean;
  onPinChange: (pinned: boolean) => void;
  /** embedded demo: no page-level heading, keys or focus stealing */
  preview?: boolean;
}) {
  const state = nav.state.value;
  const { status, current } = state;
  const pending = isPending(status);
  const nameOf = (id: string | null | undefined) =>
    [...items, ...(section?.items ?? []), ...footer].find((i) => i.id === id)?.name;

  const root = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const echoLayer = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const motion = useRef<MenuMotion | null>(null);
  const cancelEcho = useRef<(() => void) | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();

  // The motion controller outlives renders, so it reads the latest props through this.
  const live = useRef({ tokens, reduced, canPin });
  live.current = { tokens, reduced, canPin };

  useLayoutEffect(() => {
    const m = createMenuMotion({
      clock,
      tokens: () => live.current.tokens,
      reduced: () => live.current.reduced,
      size: () => ({
        width: root.current?.clientWidth ?? 0,
        height: (root.current?.clientHeight ?? 0) - (glass.current?.offsetTop ?? 0) - 10,
      }),
      rows: () => glass.current?.querySelectorAll('.holo-row').length ?? 0,
      paint: (frame) => glass.current && paintGlass(glass.current, frame, live.current.tokens),
      onOpenChange: setMenuOpen,
    });
    motion.current = m;
    m.refresh();
    const resize = new ResizeObserver(() => m.refresh());
    resize.observe(root.current!);
    return () => {
      resize.disconnect();
      m.dispose();
      cancelEcho.current?.();
    };
  }, [clock]);

  useLayoutEffect(() => {
    if (reduced) cancelEcho.current?.();
    motion.current?.refresh();
  }, [reduced, tokens]);

  // The glass is unmounted while the sidebar is pinned: close it, or paint the new one.
  useLayoutEffect(() => {
    if (pinned) motion.current?.close();
    else motion.current?.refresh();
  }, [pinned]);

  useMenuGesture(
    root,
    () => motion.current,
    () => !live.current.canPin && !isPending(nav.state.peek().status),
  );

  // The button is hidden, so not focusable, until the closed menu has rendered. Runs before the
  // effect below that focuses a new workspace's name, so that one wins.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!menuOpen && refocus.current) menuButton.current?.focus({ preventScroll: true });
    refocus.current = false;
  }, [menuOpen]);
  const closeMenu = () => {
    refocus.current = true;
    motion.current?.close();
  };

  // Where focus goes back to if a navigation is abandoned.
  const origin = useRef<HTMLElement | null>(null);

  const pick = (id: string, content: HTMLElement) => {
    const fromMenu = glass.current?.contains(content) ?? false;
    origin.current = fromMenu ? menuButton.current : content.closest('button');
    if (id !== nav.state.peek().current?.id) {
      cancelEcho.current?.();
      cancelEcho.current =
        live.current.reduced || !echoLayer.current
          ? null
          : emitEcho(content, echoLayer.current, clock, tokens.echo);
    }
    // Echo, retract and navigation all start now; nothing waits for an animation.
    onSelect(id);
    if (fromMenu) closeMenu();
  };

  const add = (button: HTMLElement) => {
    const fromMenu = glass.current?.contains(button) ?? false;
    origin.current = fromMenu ? menuButton.current : button;
    section?.onAdd();
    if (fromMenu) closeMenu();
  };

  useEffect(() => {
    if (menuOpen) {
      const row =
        glass.current?.querySelector<HTMLElement>('.holo-row[aria-current="page"]') ??
        glass.current?.querySelector<HTMLElement>('.holo-row');
      // The rows are mid-entrance; focus without scrolling the clipped glass.
      row?.focus({ preventScroll: true });
    }
  }, [menuOpen]);

  // Escape abandons a pending navigation, otherwise closes the menu.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.key !== 'Escape') return;
    const { status, current } = nav.state.peek();
    // A first load has nothing to go back to, so there is nothing to cancel.
    if (isPending(status) && current) onCancel();
    else if (motion.current?.isOpen()) closeMenu();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const target: HTMLElement | Window = preview ? root.current! : window;
    const listener = (e: Event) => onKey.current(e as KeyboardEvent);
    target.addEventListener('keydown', listener);
    return () => target.removeEventListener('keydown', listener);
  }, [preview]);

  // New workspace: start at the top and move focus to its name.
  const shownId = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!current) return;
    const previous = shownId.current;
    shownId.current = current.id;
    if (previous && previous !== current.id) {
      scroller.current?.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [current?.id]);

  const last = useRef({ status, id: current?.id });
  useEffect(() => {
    const was = last.current;
    last.current = { status, id: current?.id };
    if ((status === 'loading' || status === 'error') && was.status !== status) {
      root.current
        ?.querySelector<HTMLElement>('.blur-overlay button')
        ?.focus({ preventScroll: true });
    }
    const abandoned = status === 'canceled' || (status === 'idle' && was.status === 'pending');
    if (abandoned && was.id === current?.id) {
      origin.current?.focus({ preventScroll: true });
    }
  }, [status, current?.id]);

  const Tool = current?.module;
  return (
    <div
      ref={root}
      class={`shell${pinned ? ' pinned' : ''}${immersive.value ? ' immersive' : ''}`}
      style={{
        '--header-h': `${tokens.header.heightPx}px`,
        '--button-d': `${tokens.header.buttonDiameterPx}px`,
        '--header-inset': `${tokens.header.insetPx}px`,
        '--title-gap': `${tokens.header.titleGapPx}px`,
        '--title-size': `${tokens.header.titleFontPx / 16}rem`,
        '--title-weight': tokens.header.titleWeight,
        '--sidebar-w': `${tokens.desktop.sidebarWidthPx}px`,
      }}
    >
      {pinned && (
        <nav class="sidebar" aria-label="Tools">
          <div class="menu-heading">
            <span>Tools</span>
            <button
              type="button"
              class="icon-button"
              aria-label="Collapse sidebar"
              onClick={() => onPinChange(false)}
            >
              ‹
            </button>
          </div>
          <HoloRows items={items} currentId={current?.id ?? null} onPick={pick} />
          {section && (
            <MenuSectionRows
              section={section}
              currentId={current?.id ?? null}
              onPick={pick}
              onAdd={add}
            />
          )}
          <div class="menu-footer">
            <HoloRows items={footer} currentId={current?.id ?? null} onPick={pick} />
          </div>
        </nav>
      )}

      <div class="shell-body">
        <BlurThrough
          status={status}
          tokens={tokens}
          clock={clock}
          reduced={reduced}
          inert={(pending && !!current) || menuOpen}
          onSettled={nav.settle}
          overlay={
            <LoadingPanel
              name={nameOf(state.target) ?? appName}
              status={status}
              progress={state.progress}
              failures={state.failures}
              simulated={preview}
              tokens={tokens}
              clock={clock}
              reduced={reduced}
              onCancel={current ? onCancel : undefined}
              onRetry={nav.retry}
              onReload={preview ? undefined : () => location.reload()}
            />
          }
        >
          <ToolHeader
            title={nameOf(current?.id) ?? appName}
            headingRef={heading}
            level={preview ? 2 : 1}
          />
          <div ref={scroller} class="shell-main" role={preview ? undefined : 'main'}>
            {Tool && <Tool key={current.id} />}
          </div>
        </BlurThrough>
      </div>

      {menuOpen && <div class="menu-dismiss" onClick={closeMenu} />}
      {!pinned && (
        <GlassMenu
          glassRef={glass}
          buttonRef={menuButton}
          id={menuId}
          open={menuOpen}
          inert={pending && !!current}
          items={items}
          section={section}
          footer={footer}
          currentId={current?.id ?? null}
          headingAction={
            canPin && (
              <button
                type="button"
                class="text-button"
                onClick={() => {
                  motion.current?.close();
                  onPinChange(true);
                }}
              >
                Pin sidebar
              </button>
            )
          }
          onToggle={() => motion.current?.open()}
          onClose={closeMenu}
          onPick={pick}
          onAdd={add}
        />
      )}
      <div ref={echoLayer} class="echo-layer" aria-hidden="true" />
    </div>
  );
}
