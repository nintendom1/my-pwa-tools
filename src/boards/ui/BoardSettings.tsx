import { useState } from 'preact/hooks';
import type { Change, ListName } from '../model/ops';
import { LABEL_COLORS, type Board, type Card, type Column, type Label } from '../model/types';
import { byOrder, columnOf, columnsOf } from '../model/view';
import { dispatch, newId } from '../store';
import { AddText, colorOf, Confirm, DraftText, Icon, Pills, Sheet } from './parts';
import { reorder } from './place';

const LISTS = [
  { id: 'columns', name: 'Columns' },
  { id: 'categories', name: 'Categories' },
  { id: 'types', name: 'Types' },
];
const COLOR_NAMES = ['Blue', 'Teal', 'Amber', 'Purple', 'Pink', 'Gray'];

const lastSymbol = (text: string) => [...new Intl.Segmenter().segment(text.trim())].at(-1)?.segment;

export function BoardSettings({
  board,
  cards,
  onClose,
}: {
  board: Board;
  cards: Card[];
  onClose: () => void;
}) {
  const [list, setList] = useState<ListName>('columns');
  const update = (patch: { name?: string; icon?: string; archived?: boolean }) =>
    dispatch({ type: 'board.update', boardUid: board.uid, patch });
  return (
    <Sheet label="Edit board" onClose={onClose}>
      <div class="kb-board-name">
        <div class="kb-field">
          <span class="kb-label">Icon</span>
          {/* Typing a new emoji after the old one replaces it. */}
          <DraftText
            class="kb-input kb-emoji"
            label="Icon"
            value={board.icon}
            required
            save={(text) => update({ icon: lastSymbol(text)! })}
          />
        </div>
        <div class="kb-field">
          <span class="kb-label">Name</span>
          <DraftText
            class="kb-input"
            label="Name"
            value={board.name}
            required
            save={(name) => update({ name })}
          />
        </div>
      </div>
      <Pills
        label="Lists"
        options={LISTS}
        picked={[list]}
        onPick={(id) => setList(id as ListName)}
      />
      <ListEditor key={list} board={board} list={list} cards={cards} />
      <div class="kb-sheet-end">
        <Confirm
          danger
          label="Archive board"
          question="Archive this board? You can restore it in Settings."
          yes="Archive"
          onYes={() => {
            onClose();
            update({ archived: true });
          }}
        />
      </div>
    </Sheet>
  );
}

const ONE = { columns: 'column', categories: 'category', types: 'type' };

function ListEditor({ board, list, cards }: { board: Board; list: ListName; cards: Card[] }) {
  const items: (Column | Label)[] = [...board[list]].sort(byOrder);
  const [coloring, setColoring] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  // `list` decides which kind of item this is; the rows below never mix them.
  const put = (item: Column | Label) =>
    ({ type: 'list.put', boardUid: board.uid, list, item }) as Change;

  const add = (name: string) => {
    const base = { id: newId(), name, order: (items.at(-1)?.order ?? -1) + 1 };
    const color = LABEL_COLORS[items.length % LABEL_COLORS.length]!;
    return dispatch(put(list === 'columns' ? base : { ...base, color }));
  };
  const move = (item: Column | Label, index: number) =>
    dispatch(...reorder(items, item, index).map(([x, order]) => put({ ...x, order })));

  return (
    <>
      <ul class="kb-items">
        {items.map((item, i) => (
          <li key={item.id}>
            <div class="kb-item">
              {'color' in item && (
                <button
                  type="button"
                  class="kb-icon-button kb-dot"
                  style={colorOf(item.color)}
                  aria-label={`Color of ${item.name}`}
                  aria-expanded={coloring === item.id}
                  onClick={() => setColoring(coloring === item.id ? null : item.id)}
                />
              )}
              <div class="kb-item-text">
                <DraftText
                  label="Name"
                  value={item.name}
                  required
                  save={(name) => dispatch(put({ ...item, name }))}
                />
                {!('color' in item) && (
                  <DraftText
                    class="kb-blurb"
                    label={`Description of ${item.name}`}
                    placeholder="What belongs here?"
                    value={item.blurb ?? ''}
                    save={(blurb) => dispatch(put({ ...item, blurb: blurb.trim() }))}
                  />
                )}
              </div>
              <button
                type="button"
                class="kb-icon-button"
                aria-label={`Move ${item.name} up`}
                disabled={i === 0}
                onClick={() => move(item, i - 1)}
              >
                <Icon name="up" />
              </button>
              <button
                type="button"
                class="kb-icon-button"
                aria-label={`Move ${item.name} down`}
                disabled={i === items.length - 1}
                onClick={() => move(item, i + 1)}
              >
                <Icon name="down" />
              </button>
              <button
                type="button"
                class="kb-icon-button"
                aria-label={`Remove ${item.name}`}
                aria-expanded={removing === item.id}
                disabled={list === 'columns' && items.length === 1}
                onClick={() => setRemoving(removing === item.id ? null : item.id)}
              >
                <Icon name="trash" />
              </button>
            </div>
            {'color' in item && coloring === item.id && (
              <div class="kb-swatches" role="radiogroup" aria-label={`Color of ${item.name}`}>
                {LABEL_COLORS.map((color) => (
                  <label key={color} class="kb-swatch" style={colorOf(color)}>
                    <input
                      type="radio"
                      name={`color-${item.id}`}
                      aria-label={COLOR_NAMES[color - 1]}
                      checked={item.color === color}
                      onChange={() => dispatch(put({ ...item, color }))}
                    />
                  </label>
                ))}
              </div>
            )}
            {removing === item.id && (
              <Remove
                board={board}
                list={list}
                item={item}
                cards={cards}
                onDone={() => setRemoving(null)}
              />
            )}
          </li>
        ))}
      </ul>
      <AddText label={`Add a ${ONE[list]}`} add={add} />
    </>
  );
}

/** Confirms a removal. A column's cards move first, so none is ever without a column. */
function Remove({
  board,
  list,
  item,
  cards,
  onDone,
}: {
  board: Board;
  list: ListName;
  item: Column | Label;
  cards: Card[];
  onDone: () => void;
}) {
  const others = columnsOf(board).filter((c) => c.id !== item.id);
  const [target, setTarget] = useState(others[0]?.id ?? '');
  const isColumn = list === 'columns';
  const used = cards.filter((c) =>
    isColumn
      ? columnOf(board, c) === item.id
      : (list === 'types' ? c.typeId : c.categoryId) === item.id,
  );
  const count = used.length === 1 ? '1 card' : `${used.length} cards`;

  const remove = () => {
    const end = cards.filter((c) => columnOf(board, c) === target).at(-1)?.order ?? -1;
    const moves: Change[] = isColumn
      ? used.map((c, i) => ({
          type: 'card.update',
          cardUid: c.uid,
          patch: { columnId: target, order: end + 1 + i },
        }))
      : [];
    dispatch(...moves, { type: 'list.remove', boardUid: board.uid, list, id: item.id });
    onDone();
  };

  return (
    <div class="kb-confirm" role="group" aria-label={`Remove ${item.name}`}>
      {!used.length && <p>Remove {item.name}?</p>}
      {used.length > 0 && !isColumn && (
        <p>
          Remove {item.name}? {count} will have no {ONE[list]}.
        </p>
      )}
      {used.length > 0 && isColumn && (
        <label>
          Move {count}, archived ones included, to{' '}
          <select value={target} onChange={(e) => setTarget(e.currentTarget.value)}>
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" class="kb-button kb-danger-solid" onClick={remove}>
        Remove
      </button>
      <button type="button" class="kb-button" onClick={onDone}>
        Cancel
      </button>
    </div>
  );
}
