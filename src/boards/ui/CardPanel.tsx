import { useEffect, useState } from 'preact/hooks';
import { holdUpdate } from '../../shell/sw';
import type { Board, Card, Comment, Label, Priority } from '../model/types';
import { byOrder, columnOf, columnsOf, NONE } from '../model/view';
import type { CardPatch } from '../model/ops';
import { cardsOf, commentsOf, dispatch, newId } from '../store';
import { AddText, Confirm, DraftText, Icon, Name, Pills, PRIORITY_OPTIONS, Sheet } from './parts';
import { Pictures } from './Pictures';
import { moveCard, placeOf, stepCard } from './place';
import { Progress } from './Tile';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function CardPanel({
  board,
  card,
  onClose,
}: {
  board: Board;
  card: Card;
  onClose: () => void;
}) {
  const cardUid = card.uid;
  const update = (patch: CardPatch) => dispatch({ type: 'card.update', cardUid, patch });
  const labels = (list: Label[]) => [{ id: NONE, name: 'None' }, ...[...list].sort(byOrder)];
  const known = (list: Label[], id?: string) => (list.some((l) => l.id === id) ? id! : NONE);
  const column = columnOf(board, card);

  // The sheet gives the focus back, unless the tile was made anew in another column.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          document
            .querySelector<HTMLElement>(`[data-card="${CSS.escape(cardUid)}"] button`)
            ?.focus({ preventScroll: true });
      });
    },
    [],
  );

  return (
    <Sheet label="Card" onClose={onClose}>
      <DraftText
        class="kb-title"
        label="Title"
        value={card.title}
        required
        save={(title) => update({ title })}
      />
      <p class="kb-note">
        {card.archivedAt ? `Archived ${when.format(card.archivedAt)}. ` : ''}
        Added {when.format(card.createdAt)}
      </p>

      <div class="kb-field">
        <span class="kb-label">Details</span>
        <DraftText
          class="kb-input kb-details"
          label="Details"
          placeholder="What is it, and why does it matter?"
          value={card.body}
          multiline
          save={(body) => update({ body })}
        />
      </div>

      <Pictures card={card} />

      {board.types.length > 0 && (
        <Pills
          label="Type"
          options={labels(board.types)}
          picked={[known(board.types, card.typeId)]}
          onPick={(id) => update({ typeId: id === NONE ? null : id })}
        />
      )}
      {board.categories.length > 0 && (
        <Pills
          label="Category"
          options={labels(board.categories)}
          picked={[known(board.categories, card.categoryId)]}
          onPick={(id) => update({ categoryId: id === NONE ? null : id })}
        />
      )}
      <Pills
        label="Priority"
        options={PRIORITY_OPTIONS}
        picked={[card.priority]}
        onPick={(id) => update({ priority: id as Priority })}
      />
      <Pills
        label="Column"
        options={columnsOf(board)}
        picked={[column]}
        onPick={(id) => dispatch(...moveCard(board, cardsOf(board.uid), cardUid, id, null))}
      />
      {!card.archivedAt && <Steps board={board} cardUid={cardUid} />}

      <div class="kb-field">
        <span class="kb-label">Raised by</span>
        <div class="kb-raised">
          <DraftText
            class="kb-input"
            label="Raised by"
            value={card.raisedBy.name}
            required
            save={(name) => update({ raisedBy: { ...card.raisedBy, name } })}
          />
          <label class="kb-switch">
            <input
              type="checkbox"
              checked={card.raisedBy.robot}
              onChange={(e) =>
                update({ raisedBy: { ...card.raisedBy, robot: e.currentTarget.checked } })
              }
            />
            🤖 Robot
          </label>
        </div>
      </div>

      <div class="kb-field">
        <span class="kb-label">
          Checklist {card.checklist.length > 0 && <Progress card={card} />}
        </span>
        {card.checklist.length > 0 && (
          <ul class="kb-checks">
            {card.checklist.map((item) => (
              <li key={item.id}>
                <label class="kb-check">
                  <input
                    type="checkbox"
                    aria-label={item.text}
                    checked={item.done}
                    onChange={(e) =>
                      dispatch({
                        type: 'check.put',
                        cardUid,
                        item: { ...item, done: e.currentTarget.checked },
                      })
                    }
                  />
                </label>
                <DraftText
                  class={item.done ? 'kb-done' : ''}
                  label="Checklist item"
                  value={item.text}
                  required
                  save={(text) => dispatch({ type: 'check.put', cardUid, item: { ...item, text } })}
                />
                <button
                  type="button"
                  class="kb-icon-button"
                  aria-label={`Remove ${item.text}`}
                  onClick={() => dispatch({ type: 'check.remove', cardUid, id: item.id })}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <AddText
          label="Add an item"
          add={(text) =>
            dispatch({ type: 'check.put', cardUid, item: { id: newId(), text, done: false } })
          }
        />
      </div>

      <Comments card={card} />

      <div class="kb-sheet-end">
        <button
          type="button"
          class="kb-button"
          onClick={() => {
            if (update({ archived: !card.archivedAt })) onClose();
          }}
        >
          {card.archivedAt ? 'Restore card' : 'Archive card'}
        </button>
        <Confirm
          danger
          label="Delete card"
          question="Delete this card for good?"
          yes="Delete"
          onYes={() => {
            onClose();
            dispatch({ type: 'card.delete', cardUid });
            keepUnsent(cardUid, '');
          }}
        />
      </div>
    </Sheet>
  );
}

const STEPS = [
  { step: 'top', name: 'Move to top', icon: 'top' },
  { step: 'up', name: 'Move up', icon: 'up' },
  { step: 'down', name: 'Move down', icon: 'down' },
] as const;

/** Reorders within the column without dragging. */
function Steps({ board, cardUid }: { board: Board; cardUid: string }) {
  const cards = cardsOf(board.uid);
  const { list, index } = placeOf(board, cards, cardUid);
  return (
    <div class="kb-field">
      <span class="kb-label" role="status">
        Place in column: {index + 1} of {list.length}
      </span>
      <div class="kb-steps">
        {STEPS.map(({ step, name, icon }) => {
          const changes = stepCard(board, cards, cardUid, step);
          return (
            <button
              key={step}
              type="button"
              class="kb-button"
              // Not `disabled`: that would drop the focus of whoever just stepped to the end.
              aria-disabled={!changes.length}
              onClick={() => changes.length && dispatch(...changes)}
            >
              <Icon name={icon} />
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Comments being written, by card, so closing a card does not lose them. */
const unsent = new Map<string, string>();
let release: (() => void) | undefined;
/** Nor does a new version of the app, which would reload the page. */
function keepUnsent(cardUid: string, text: string): void {
  if (text.trim()) unsent.set(cardUid, text);
  else unsent.delete(cardUid);
  if (unsent.size) release ??= holdUpdate();
  else {
    release?.();
    release = undefined;
  }
}

function Comments({ card }: { card: Card }) {
  const list = commentsOf(card.uid);
  const [text, setText] = useState(unsent.get(card.uid) ?? '');
  const write = (value: string) => {
    setText(value);
    keepUnsent(card.uid, value);
  };
  const add = () => {
    if (!text.trim()) return;
    const { uid: cardUid, boardUid } = card;
    if (dispatch({ type: 'comment.add', uid: newId(), boardUid, cardUid, text })) write('');
  };
  return (
    <div class="kb-field">
      <span class="kb-label">Comments {list.length > 0 && list.length}</span>
      {list.length > 0 && (
        <ul class="kb-comments">
          {list.map((c) => (
            <CommentRow key={c.uid} comment={c} />
          ))}
        </ul>
      )}
      <form
        class="kb-comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <CommentField label="Add a comment" value={text} onInput={write} onSubmit={add} />
        <button class="kb-button kb-primary" disabled={!text.trim()}>
          Comment
        </button>
      </form>
    </div>
  );
}

function CommentField(props: {
  label: string;
  value: string;
  onInput: (text: string) => void;
  onSubmit: () => void;
  focus?: boolean;
}) {
  return (
    <span class="kb-grow kb-input" data-text={props.value}>
      <textarea
        rows={2}
        autofocus={props.focus}
        aria-label={props.label}
        placeholder={props.label}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) props.onSubmit();
        }}
      />
    </span>
  );
}

function CommentRow({ comment }: { comment: Comment }) {
  const commentUid = comment.uid;
  const [edit, setEdit] = useState<{ text: string; robot: boolean } | null>(null);
  const save = () => {
    if (!edit) return;
    const patch = {
      ...(edit.text !== comment.text && { text: edit.text }),
      ...(edit.robot !== comment.author.robot && { robot: edit.robot }),
    };
    if (!Object.keys(patch).length || dispatch({ type: 'comment.update', commentUid, patch }))
      setEdit(null);
  };
  return (
    <li>
      <div class="kb-comment-top">
        <Name author={comment.author} />
        <span class="kb-note">
          {when.format(comment.createdAt)}
          {comment.editedAt ? ', edited' : ''}
        </span>
      </div>
      {edit ? (
        <form
          class="kb-comment-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <CommentField
            focus
            label="Edit comment"
            value={edit.text}
            onInput={(text) => setEdit({ ...edit, text })}
            onSubmit={save}
          />
          <label class="kb-switch">
            <input
              type="checkbox"
              checked={edit.robot}
              onChange={(e) => setEdit({ ...edit, robot: e.currentTarget.checked })}
            />
            🤖 Written by a robot
          </label>
          <button type="button" class="kb-button" onClick={() => setEdit(null)}>
            Cancel
          </button>
          <button class="kb-button kb-primary" disabled={!edit.text.trim()}>
            Save
          </button>
        </form>
      ) : (
        <>
          <p>{comment.text}</p>
          <div class="kb-comment-actions">
            <button
              type="button"
              class="kb-link"
              onClick={() => setEdit({ text: comment.text, robot: comment.author.robot })}
            >
              Edit
            </button>
            <Confirm
              danger
              label="Delete"
              question="Delete this comment?"
              yes="Delete"
              onYes={() => dispatch({ type: 'comment.delete', commentUid })}
            />
          </div>
        </>
      )}
    </li>
  );
}
