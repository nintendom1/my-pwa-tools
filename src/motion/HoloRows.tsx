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
  onPick,
}: {
  items: MenuItem[];
  currentId: string | null;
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
          aria-current={item.id === currentId ? 'page' : undefined}
          onClick={(e) =>
            onPick?.(item.id, e.currentTarget.querySelector<HTMLElement>('.holo-content')!)
          }
        >
          <span class="holo-content" aria-hidden="true">
            <span class="glyph holo-icon">{item.icon}</span>
            <span>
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
