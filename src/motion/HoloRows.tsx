import { segmentGraphemes } from './holo';

export interface MenuItem {
  id: string;
  name: string;
  icon: string;
}

/**
 * Menu rows with one span per grapheme so GlyphBlink can toggle each on its own.
 * Screen readers get the name once.
 */
export function HoloRows({
  items,
  currentId,
  taken,
  onPick,
}: {
  items: MenuItem[];
  currentId: string | null;
  /** a row that can't be picked right now */
  taken?: string | null;
  onPick?: (id: string, content: HTMLElement) => void;
}) {
  return (
    <>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          class="tool-link holo-row"
          data-id={item.id}
          disabled={item.id === taken}
          aria-current={item.id === currentId ? 'page' : undefined}
          onClick={(e) =>
            onPick?.(item.id, e.currentTarget.querySelector<HTMLElement>('.holo-content')!)
          }
        >
          <span class="holo-content" aria-hidden="true">
            <span class="glyph holo-icon">{item.icon}</span>
            <span class="holo-name">
              {segmentGraphemes(item.name).map((g, i) => (
                <span key={i} class="glyph">
                  {g}
                </span>
              ))}
            </span>
          </span>
          <span class="sr-only">{item.name}</span>
        </button>
      ))}
    </>
  );
}

/** Another group of rows under the main list, such as Fun or Boards. */
export interface MenuSection {
  title: string;
  items: MenuItem[];
  /** a + button in the heading */
  add?: { label: string; enabled: boolean; run: () => void };
}

export function MenuSectionRows({
  section,
  currentId,
  taken,
  onPick,
  onAdd,
}: {
  section: MenuSection;
  currentId: string | null;
  taken?: string | null;
  onPick: (id: string, content: HTMLElement) => void;
  onAdd?: (section: MenuSection, button: HTMLElement) => void;
}) {
  const { add } = section;
  return (
    <div class="menu-section" role="group" aria-label={section.title}>
      <div class="menu-heading">
        <span>{section.title}</span>
        {add && (
          <button
            type="button"
            class="icon-button"
            aria-label={add.label}
            title={add.label}
            disabled={!add.enabled}
            onClick={(e) => onAdd?.(section, e.currentTarget)}
          >
            +
          </button>
        )}
      </div>
      <HoloRows items={section.items} currentId={currentId} taken={taken} onPick={onPick} />
    </div>
  );
}
