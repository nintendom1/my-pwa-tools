import type { Board, Label } from '../model/types';
import { byOrder, NONE, type CardFilter } from '../model/view';
import { Pills, PRIORITY_OPTIONS } from './parts';

/** How many parts of the filter are in use. */
export const countOf = (f: CardFilter): number =>
  [
    f.typeIds?.length,
    f.categoryIds?.length,
    f.priorities?.length,
    f.text?.trim(),
    f.archived,
  ].filter(Boolean).length;

const toggle = <T extends string>(list: T[] = [], id: string): T[] =>
  list.includes(id as T) ? list.filter((x) => x !== id) : [...list, id as T];

export function FilterBar({
  board,
  filter,
  onChange,
}: {
  board: Board;
  filter: CardFilter;
  onChange: (filter: CardFilter) => void;
}) {
  const labels = (list: Label[]) => [...[...list].sort(byOrder), { id: NONE, name: 'None' }];
  return (
    <section class="kb-filter" aria-label="Filter cards">
      <input
        class="kb-input"
        type="search"
        placeholder="Search title and text"
        aria-label="Search title and text"
        value={filter.text ?? ''}
        onInput={(e) => onChange({ ...filter, text: e.currentTarget.value })}
      />
      {board.categories.length > 0 && (
        <Pills
          many
          label="Category"
          options={labels(board.categories)}
          picked={filter.categoryIds ?? []}
          onPick={(id) => onChange({ ...filter, categoryIds: toggle(filter.categoryIds, id) })}
        />
      )}
      {board.types.length > 0 && (
        <Pills
          many
          label="Type"
          options={labels(board.types)}
          picked={filter.typeIds ?? []}
          onPick={(id) => onChange({ ...filter, typeIds: toggle(filter.typeIds, id) })}
        />
      )}
      <Pills
        many
        label="Priority"
        options={PRIORITY_OPTIONS}
        picked={filter.priorities ?? []}
        onPick={(id) => onChange({ ...filter, priorities: toggle(filter.priorities, id) })}
      />
      <div class="kb-filter-end">
        <label class="kb-switch">
          <input
            type="checkbox"
            checked={!!filter.archived}
            onChange={(e) => onChange({ ...filter, archived: e.currentTarget.checked })}
          />
          Show archived cards
        </label>
        <button
          type="button"
          class="kb-button"
          disabled={!countOf(filter)}
          onClick={() => onChange({})}
        >
          Clear
        </button>
      </div>
    </section>
  );
}
