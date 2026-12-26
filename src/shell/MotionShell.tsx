/**
 * Header, menu, sidebar, echo and loading boundary around a navigator. The app renders it with the
 * real tool registry; the Branding playground renders it with simulated tools.
 */
import type { ComponentType } from 'preact';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { BlurThrough } from '../motion/BlurThrough';
import type { Clock } from '../motion/clock';
import { emitEcho } from '../motion/echo';
import { GlassMenu, paintGlass } from '../motion/GlassMenu';
import { HoloRows, MenuSectionRows, type MenuItem, type MenuSection } from '../motion/HoloRows';
import { LoadingPanel } from '../motion/LoadingPanel';
import { CLOSED_PX } from '../motion/menuGeometry';
import { createMenuMotion, type MenuFrame, type MenuMotion } from '../motion/menuMotion';
import type { MotionTokens } from '../motion/tokens';
import { useMenuGesture } from '../motion/useMenuGesture';
import { isPending, type Navigator } from './navigation';
import type { Side } from './strip';
import { ToolHeader } from './ToolHeader';

/** The strip minus the gap that centers the menu button in it. The menu's rows stay clear of it. */
const STRIP_PAD_PX = 64;
/** Space above and below a menu that opens from the strip. */
const STRIP_MENU_MARGIN_PX = 10;

export function MotionShell({
  appName,
  items,
  sections = [],
  footer,
  nav,
  onSelect,
  onCancel,
  tokens: baseTokens,
  clock,
  reduced,
  canPin,
  pinned,
  onPinChange,
  strip = null,
  onOpenBeside,
  onClose,
  immersive = false,
  secondary = false,
  preview = false,
}: {
  appName: string;
  items: MenuItem[];
  /** more rows under the items, such as Fun and Boards */
  sections?: MenuSection[];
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
  /** which side has a strip for the menu button; the header then gives up its space */
  strip?: Side | null;
  /** offers split view: opens something as the second side, or a new board for null */
  onOpenBeside?: (id: string | null) => void;
  /** closes this side of a split */
  onClose?: () => void;
  /** the tool fills the screen: no header */
  immersive?: boolean;
  /** the second side of a split, so not the page's main content */
  secondary?: boolean;
  /** embedded demo: no page-level heading, keys or focus stealing */
  preview?: boolean;
}) {
  const tokens = useMemo((): MotionTokens => {
    if (!strip) return baseTokens;
    const { menu } = baseTokens;
    const pad = strip === 'right' ? 'paddingRightPx' : 'paddingLeftPx';
    const wider = { ...menu, maxWidthPx: menu.maxWidthPx + STRIP_PAD_PX };
    return { ...baseTokens, menu: { ...wider, [pad]: menu[pad] + STRIP_PAD_PX } };
  }, [baseTokens, strip]);
  const state = nav.state.value;
  const { status, current } = state;
  const pending = isPending(status);
  const nameOf = (id: string | null | undefined) =>
    [...items, ...sections.flatMap((s) => s.items), ...footer].find((i) => i.id === id)?.name;

  const root = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const echoLayer = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const motion = useRef<MenuMotion | null>(null);
  const cancelEcho = useRef<(() => void) | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  /** The next thing picked in the menu opens as the second side. */
  const [picking, setPicking] = useState(false);
  const menuId = useId();

  // The motion controller outlives renders, so it reads the latest props through this.
  const live = useRef({ tokens, reduced, canPin, strip });
  live.current = { tokens, reduced, canPin, strip };

  const menuHeight = () => {
    const height = root.current?.clientHeight ?? 0;
    return live.current.strip
      ? height - 2 * STRIP_MENU_MARGIN_PX
      : height - (glass.current?.offsetTop ?? 0) - 10;
  };
  const paint = (frame: MenuFrame) => {
    const el = glass.current;
    if (!el) return;
    const { strip, tokens } = live.current;
    paintGlass(el, frame, tokens, strip === 'right');
    // The strip's button is well below the top, so there the glass grows upward as well.
    const grown = (frame.height - CLOSED_PX) / Math.max(1, menuHeight() - CLOSED_PX);
    el.style.translate = strip ? `0 ${(STRIP_MENU_MARGIN_PX - el.offsetTop) * grown}px` : '';
  };

  useLayoutEffect(() => {
    const m = createMenuMotion({
      clock,
      tokens: () => live.current.tokens,
      reduced: () => live.current.reduced,
      size: () => ({
        width: root.current?.clientWidth ?? 0,
        height: menuHeight(),
      }),
      rows: () => glass.current?.querySelectorAll('.holo-row').length ?? 0,
      paint,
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
    () => live.current.strip,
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

  /** The new side is the one in use now, so focus does not go back to this one's menu button. */
  const leaveMenuToNewSide = (picked: HTMLElement) => {
    motion.current?.close();
    picked.closest('button')?.blur();
  };

  const pick = (id: string, content: HTMLElement) => {
    const fromMenu = glass.current?.contains(content) ?? false;
    if (picking) {
      setPicking(false);
      leaveMenuToNewSide(content);
      onOpenBeside?.(id);
      return;
    }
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

  const add = (section: MenuSection, button: HTMLElement) => {
    const fromMenu = glass.current?.contains(button) ?? false;
    origin.current = fromMenu ? menuButton.current : button;
    if (picking) {
      setPicking(false);
      leaveMenuToNewSide(button);
      onOpenBeside?.(null);
      return;
    }
    section.add?.run();
    if (fromMenu) closeMenu();
  };

  useEffect(() => {
    if (!menuOpen) setPicking(false);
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
    } else if (secondary && !previous && document.activeElement === document.body) {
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

  const splitRow = onOpenBeside && (
    <div class="menu-split">
      <button type="button" class="tool-link" onClick={() => setPicking(!picking)}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d={picking ? 'M5 5l10 10M15 5L5 15' : 'M3 4h14v12H3zM10 4v12'} />
        </svg>
        {picking ? 'Cancel' : 'Split view'}
      </button>
      <p role="status">{picking && `Open beside ${nameOf(current?.id) ?? appName}`}</p>
    </div>
  );
  /** Nothing can be beside itself. */
  const taken = picking ? (current?.id ?? null) : null;

  const Tool = current?.module;
  return (
    <div
      ref={root}
      class={`shell${pinned ? ' pinned' : ''}${immersive ? ' immersive' : ''}${strip ? ` strip strip-${strip}` : ''}`}
      style={{
        '--header-h': strip ? '0px' : `${tokens.header.heightPx}px`,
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
          {splitRow}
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
          <HoloRows items={items} currentId={current?.id ?? null} taken={taken} onPick={pick} />
          {sections.map((section) => (
            <MenuSectionRows
              key={section.title}
              section={section}
              currentId={current?.id ?? null}
              taken={taken}
              onPick={pick}
              onAdd={add}
            />
          ))}
          <div class="menu-footer">
            <HoloRows items={footer} currentId={current?.id ?? null} taken={taken} onPick={pick} />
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
          <div
            ref={scroller}
            class="shell-main"
            role={preview ? undefined : secondary ? 'region' : 'main'}
            aria-label={secondary ? nameOf(current?.id) : undefined}
          >
            {Tool && <Tool key={current.id} />}
          </div>
        </BlurThrough>
      </div>

      {onClose && !immersive && (
        <button
          type="button"
          class="icon-button side-close"
          aria-label={`Close ${nameOf(current?.id ?? state.target) ?? 'this side'}`}
          title="Close this side"
          onClick={onClose}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      )}
      {menuOpen && <div class="menu-dismiss" onClick={closeMenu} />}
      {!pinned && (
        <GlassMenu
          glassRef={glass}
          buttonRef={menuButton}
          id={menuId}
          open={menuOpen}
          inert={pending && !!current}
          items={items}
          sections={sections}
          footer={footer}
          currentId={current?.id ?? null}
          taken={taken}
          top={splitRow}
          headingAction={
            canPin &&
            !onClose && (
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
