import type { ComponentChildren, Ref } from 'preact';
import { paintHolo } from './holo';
import { HoloRows, MenuSectionRows, type MenuItem, type MenuSection } from './HoloRows';
import { buttonOpacity, contentX } from './menuGeometry';
import type { MenuFrame } from './menuMotion';
import type { MotionTokens } from './tokens';

/** Draw one frame of the menu. The shell and the previews both go through here. */
export function paintGlass(
  glass: HTMLElement,
  frame: MenuFrame,
  tokens: MotionTokens,
  /** The glass hangs off the right edge and grows to the left. */
  mirrored = false,
): void {
  const m = tokens.menu;
  glass.classList.toggle('expanded', frame.expanded);
  glass.style.width = `${frame.width}px`;
  glass.style.height = `${frame.height}px`;
  glass.style.setProperty('--glass-blur', `${m.backdropBlurPx}px`);
  glass.style.setProperty('--button-opacity', String(buttonOpacity(frame.width, frame.height)));
  const content = glass.querySelector<HTMLElement>('.glass-menu');
  if (content) {
    content.style.width = `${frame.fullWidth - 2}px`; // inside the 1px border
    content.style.paddingLeft = `${m.paddingLeftPx}px`;
    content.style.paddingRight = `${m.paddingRightPx}px`;
    const x = mirrored ? 0 : contentX(frame.width, frame.fullWidth);
    content.style.transform = `translate3d(${x}px, 0, 0)`;
  }
  paintHolo(glass, frame.elapsed, m);
}

/** The glass surface: a round menu button that grows into the tool list. */
export function GlassMenu({
  glassRef,
  buttonRef,
  id,
  open,
  inert,
  items,
  sections = [],
  footer,
  currentId,
  headingAction,
  taken,
  top,
  onToggle,
  onClose,
  onPick,
  onAdd,
}: {
  glassRef: Ref<HTMLDivElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  id: string;
  open: boolean;
  inert?: boolean;
  items: MenuItem[];
  sections?: MenuSection[];
  footer?: MenuItem[];
  currentId: string | null;
  headingAction?: ComponentChildren;
  /** a row that can't be picked right now */
  taken?: string | null;
  /** shown above everything else */
  top?: ComponentChildren;
  onToggle: () => void;
  onClose: () => void;
  onPick: (id: string, content: HTMLElement) => void;
  onAdd?: (section: MenuSection, button: HTMLElement) => void;
}) {
  return (
    <div ref={glassRef} class="glass" data-open={open} inert={inert}>
      <button
        ref={buttonRef}
        type="button"
        class="menu-button"
        aria-label="Open tools menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <span class="burger" />
      </button>
      <nav id={id} class="glass-menu" aria-label="Tools">
        {top}
        <div class="menu-heading">
          <span>Tools</span>
          {headingAction}
        </div>
        <HoloRows items={items} currentId={currentId} taken={taken} onPick={onPick} />
        {sections.map((section) => (
          <MenuSectionRows
            key={section.title}
            section={section}
            currentId={currentId}
            taken={taken}
            onPick={onPick}
            onAdd={onAdd}
          />
        ))}
        {footer && (
          <div class="menu-footer">
            <HoloRows items={footer} currentId={currentId} taken={taken} onPick={onPick} />
          </div>
        )}
        {/* No visible close button; screen readers on touch still need a way out. */}
        <button type="button" class="sr-only" tabIndex={-1} onClick={onClose}>
          Close tools menu
        </button>
      </nav>
    </div>
  );
}
