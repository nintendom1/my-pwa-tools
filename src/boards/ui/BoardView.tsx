import { useComputed } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { session } from '../../account/client';
import { reducedMotion } from '../../motion/reducedMotion';
import { openCard } from '../../shell/boardRoute';
import { usePane } from '../../shell/panes';
import { sweep } from '../images';
import type { Board, Card, Column } from '../model/types';
import { columnOf, columnsOf, matches, NONE, type CardFilter } from '../model/view';
import {
  boardOf,
  cardOf,
  cardsOf,
  commentCounts,
  dispatch,
  newId,
  outbox,
  refused,
  synced,
} from '../store';
import './board.css';
import { BoardSettings } from './BoardSettings';
import { CardPanel } from './CardPanel';
import { attachDrag } from './drag';
import { countOf, FilterBar } from './FilterBar';
import { AddText, DraftText, Icon, Toast } from './parts';
import { moveCard } from './place';
import { Tile } from './Tile';

const UNNAMED = 'New board'; // what createBoard() calls it
/** How each board was left, so that coming back to it from another tool finds it the same. */
const left = new Map<string, { filter: CardFilter; x: number; lists: number[] }>();
/** New boards whose name was already offered for editing, so it happens once. */
const offered = new Set<string>();

export default function BoardView({ boardUid }: { boardUid: string }) {
  const board = boardOf(boardUid);
  const cards = cardsOf(boardUid);
  const [filter, setFilter] = useState<CardFilter>(() => left.get(boardUid)?.filter ?? {});
  const [filtering, setFiltering] = useState(false);
  const [settings, setSettings] = useState(false);
  const [naming, setNaming] = useState(() => board?.name === UNNAMED && !offered.has(boardUid));
  const area = useRef<HTMLDivElement>(null);
  const pane = usePane()!;
  const open = pane.card.value;

  useEffect(() => {
    if (naming) offered.add(boardUid);
    void sweep();
  }, []);

  const latestFilter = useRef(filter);
  latestFilter.current = filter;
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const lists = () => [...el.querySelectorAll('[data-list]')];
    const was = left.get(boardUid);
    if (was) {
      el.scrollLeft = was.x;
      lists().forEach((list, i) => (list.scrollTop = was.lists[i] ?? 0));
    }
    return () =>
      void left.set(boardUid, {
        filter: latestFilter.current,
        x: el.scrollLeft,
        lists: lists().map((list) => list.scrollTop),
      });
  }, [boardUid, !board]);

  useEffect(() => {
    if (!area.current || filter.archived) return;
    return attachDrag(area.current, (cardUid, columnId, nextUid) => {
      const now = boardOf(boardUid);
      if (now) dispatch(...moveCard(now, cardsOf(boardUid), cardUid, columnId, nextUid));
    });
  }, [boardUid, !board, filter.archived]);

  if (!board) return null;

  const columns = columnsOf(board);
  const byColumn = new Map<string, Card[]>(columns.map((c) => [c.id, []]));
  for (const card of cards)
    if (matches(board, card, filter)) byColumn.get(columnOf(board, card))!.push(card);

  const active = countOf(filter);
  const card = open && cards.find((c) => c.uid === open);

  /** A new card takes on what the filter asks for, so it doesn't vanish as it is added. */
  const addCard = (column: Column, title: string): boolean => {
    const only = (ids?: string[]) => (ids?.length === 1 && ids[0] !== NONE ? ids[0] : undefined);
    const typeId = only(filter.typeIds);
    const categoryId = only(filter.categoryIds);
    const uid = newId();
    const last = cards.filter((c) => columnOf(board, c) === column.id).at(-1);
    const added = dispatch({
      type: 'card.create',
      card: {
        uid,
        boardUid,
        title,
        columnId: column.id,
        order: last ? last.order + 1 : 0,
        ...(typeId && { typeId }),
        ...(categoryId && { categoryId }),
        ...(filter.priorities?.length === 1 && { priority: filter.priorities[0]! }),
      },
    });
    const made = added && cardsOf(boardUid).find((c) => c.uid === uid);
    if (made && !matches(board, made, filter)) refused.value = 'Added, but the filter hides it';
    return added;
  };

  return (
    <div class="kb">
      {naming && (
        <DraftText
          class="kb-naming"
          label="Board name"
          value={board.name}
          required
          focus
          save={(name) => dispatch({ type: 'board.update', boardUid, patch: { name } })}
          onDone={() => setNaming(false)}
        />
      )}
      <div class="kb-toolbar">
        <Chips columns={columns} counts={byColumn} area={area} />
        <button
          type="button"
          class="kb-tool"
          aria-expanded={filtering}
          data-on={active > 0 ? '' : undefined}
          onClick={() => setFiltering(!filtering)}
        >
          <Icon name="filter" />
          <span class="kb-tool-text">Filter</span>
          {active > 0 && (
            <b>
              {active}
              <span class="sr-only"> active</span>
            </b>
          )}
        </button>
        <button type="button" class="kb-tool" onClick={() => setSettings(true)}>
          <Icon name="more" />
          <span class="kb-tool-text">Edit board</span>
        </button>
        <Unsent />
      </div>
      {filtering && <FilterBar board={board} filter={filter} onChange={setFilter} />}

      {/* Swipes here move between columns; the shell still opens the menu from the very edge. */}
      <div ref={area} class="kb-columns" data-gesture="capture">
        {columns.map((column) => (
          <ColumnView
            key={column.id}
            board={board}
            column={column}
            cards={byColumn.get(column.id)!}
            empty={active > 0 ? 'Nothing matches.' : 'Nothing here yet.'}
            add={filter.archived ? undefined : (title) => addCard(column, title)}
          />
        ))}
      </div>

      {card && (
        <CardPanel key={card.uid} board={board} card={card} onClose={() => openCard(pane, null)} />
      )}
      {open && !card && <Gone wait={session.value === 'in' && !cardOf(open)} />}
      {settings && <BoardSettings board={board} cards={cards} onClose={() => setSettings(false)} />}
      {!open && !settings && <Toast />}
    </div>
  );
}

const CATCH_UP_MS = 6000;
/**
 * A link to a card that is not here: say so and show the board. With `wait`, it may still be on
 * its way from the server; once it is here, the card opens instead.
 */
function Gone({ wait }: { wait: boolean }) {
  const pane = usePane()!;
  useEffect(() => {
    const timer = setTimeout(
      () => {
        refused.value = 'That card is no longer here';
        openCard(pane, null);
      },
      wait ? CATCH_UP_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [wait]);
  return (
    <div class="kb-toast" role="status">
      {wait && <p>Looking for that card</p>}
    </div>
  );
}

function ColumnView({
  board,
  column,
  cards,
  empty,
  add,
}: {
  board: Board;
  column: Column;
  cards: Card[];
  empty: string;
  /** Missing while archived cards are shown. */
  add: ((title: string) => boolean) | undefined;
}) {
  const [adding, setAdding] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const headingId = `column-${column.id}`;
  const pane = usePane()!;
  return (
    <section class="kb-column" data-column={column.id} aria-labelledby={headingId}>
      <header>
        <h2 id={headingId}>
          {column.name} <span class="kb-number">{cards.length}</span>
        </h2>
        {column.blurb && <p>{column.blurb}</p>}
      </header>
      <div class="kb-list" data-list ref={list}>
        {cards.length > 0 ? (
          <ul>
            {cards.map((card) => (
              <Tile
                key={card.uid}
                card={card}
                pane={pane}
                type={board.types.find((t) => t.id === card.typeId)}
                category={board.categories.find((c) => c.id === card.categoryId)}
                comments={commentCounts.value.get(card.uid) ?? 0}
              />
            ))}
          </ul>
        ) : (
          <p class="kb-empty">{empty}</p>
        )}
        {add && !adding && (
          <button type="button" class="kb-add-card" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Add card
          </button>
        )}
        {add && adding && (
          <AddText
            label="Card title"
            focus
            onClose={() => setAdding(false)}
            add={(title) => {
              const added = add(title);
              // After the new card has rendered, keep the field in view for the next one.
              if (added) requestAnimationFrame(() => list.current?.scrollTo(0, 1e6));
              return added;
            }}
          />
        )}
      </div>
    </section>
  );
}

/** Phone only: which column is on screen, how many cards each has, and a way to jump there. */
function Chips({
  columns,
  counts,
  area,
}: {
  columns: Column[];
  counts: Map<string, Card[]>;
  area: RefObject<HTMLDivElement | null>;
}) {
  const [at, setAt] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const behavior = reducedMotion.value ? 'auto' : 'smooth';

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onScroll = () => {
      const lefts = [...el.children].map((c) =>
        Math.abs((c as HTMLElement).offsetLeft - el.scrollLeft),
      );
      setAt(lefts.indexOf(Math.min(...lefts)));
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [columns.length]);

  useEffect(() => {
    const chip = row.current?.children[at] as HTMLElement | undefined;
    row.current?.scrollTo({ left: (chip?.offsetLeft ?? 0) - 48, behavior });
  }, [at]);

  return (
    <div ref={row} class="kb-chips" data-gesture="capture" role="group" aria-label="Columns">
      {columns.map((column, i) => (
        <button
          key={column.id}
          type="button"
          aria-current={i === at ? 'true' : undefined}
          onClick={() => {
            const target = area.current?.children[i] as HTMLElement | undefined;
            area.current?.scrollTo({ left: target?.offsetLeft ?? 0, behavior });
          }}
        >
          {column.name} <span>{counts.get(column.id)!.length}</span>
        </button>
      ))}
    </div>
  );
}

const QUIET_MS = 3000;
/** Only worth a mention when edits have been waiting for a while, such as offline. */
function Unsent() {
  const waiting = useComputed(() => synced.value && outbox.value.length > 0).value;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setShow(true), QUIET_MS);
    return () => {
      clearTimeout(timer);
      setShow(false);
    };
  }, [waiting]);
  return show && waiting ? <span class="kb-unsent">{outbox.value.length} not sent yet</span> : null;
}
