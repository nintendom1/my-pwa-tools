import { ConvexError } from 'convex/values';
import type { Change } from '../../src/boards/model/ops';
import {
  LABEL_COLORS,
  PRIORITIES,
  type Author,
  type Board,
  type Card,
  type Column,
  type Label,
  type LabelColor,
} from '../../src/boards/model/types';
import { byOrder, columnOf, columnsOf, matches, NONE, orderAt } from '../../src/boards/model/view';
import { env, type MutationCtx } from '../_generated/server';
import { applyChange, boardRow, cardRow, commentRow, plain } from '../edits';
import { tool } from './tool';

const PAGE = 50;
/** More than one person's board will hold. Beyond it, cards would be missing from results. */
const MAX_CARDS = 3000;
const MAX_COMMENTS = 200;

const boardInput = { type: 'string', description: 'Board id or name' } as const;
const cardInput = { type: 'string', description: 'Card id' } as const;
const names = (what: string) =>
  ({
    type: 'array',
    items: { type: 'string' },
    description: `Only these ${what}, by name or id`,
  }) as const;
const priority = { type: 'string', enum: PRIORITIES } as const;

const apply = (ctx: MutationCtx, agent: Author, change: Change) =>
  applyChange(ctx, { ...change, at: Date.now() }, agent);

/** Finds by id or, ignoring case, by name. The error lists what there is, so an agent can retry. */
function pick<T extends { name: string }>(
  what: string,
  list: T[],
  idOf: (item: T) => string,
  wanted: string,
): T {
  const byId = list.find((item) => idOf(item) === wanted);
  if (byId) return byId;
  const same = (item: T) => item.name.toLowerCase() === wanted.trim().toLowerCase();
  const found = list.filter(same);
  if (found.length === 1) return found[0]!;
  if (found.length) {
    const ids = found.map(idOf).join(', ');
    throw new ConvexError(`More than one ${what} is called "${wanted}". Use an id: ${ids}`);
  }
  const valid = list.map((item) => item.name).join(', ') || 'none yet';
  throw new ConvexError(`Unknown ${what} "${wanted}". Valid: ${valid}`);
}
const pickItem = <T extends Column | Label>(what: string, list: T[], wanted: string) =>
  pick(what, list, (item) => item.id, wanted);
/** Categories and types can also be "none", unless one is really called that. */
const labelId = (what: string, list: Label[], wanted: string): string =>
  wanted.toLowerCase() === NONE && !list.some((l) => l.name.toLowerCase() === NONE)
    ? NONE
    : pickItem(what, list, wanted).id;

const allBoards = async (ctx: MutationCtx): Promise<Board[]> =>
  (await ctx.db.query('boards').take(500)).map(plain).sort(byOrder);

async function findBoard(ctx: MutationCtx, wanted: string): Promise<Board> {
  const row = await boardRow(ctx, wanted);
  if (row) return plain(row);
  const current = (await allBoards(ctx)).filter((b) => !b.archivedAt);
  return pick('board', current, (b) => b.uid, wanted);
}

async function findCard(ctx: MutationCtx, uid: string): Promise<{ card: Card; board: Board }> {
  const card = await cardRow(ctx, uid);
  const board = card && !card.deletedAt && (await boardRow(ctx, card.boardUid));
  if (!board) throw new ConvexError('Card not found. Use the id from boards_get.');
  return { card: plain(card), board: plain(board) };
}

async function cardsOf(ctx: MutationCtx, board: Board): Promise<Card[]> {
  const rows = await ctx.db
    .query('cards')
    .withIndex('by_boardUid_and_changedAt', (q) => q.eq('boardUid', board.uid))
    .take(MAX_CARDS);
  return rows.map(plain).filter((c) => !c.deletedAt);
}

/** The cards that changed, or got or changed a comment, at or after a time in milliseconds. */
async function cardsSince(ctx: MutationCtx, board: Board, ms: number): Promise<Card[]> {
  const since = BigInt(ms) * 1_000_000n; // commit times are in nanoseconds
  const rows = await ctx.db
    .query('cards')
    .withIndex('by_boardUid_and_changedAt', (q) =>
      q.eq('boardUid', board.uid).gte('changedAt', since),
    )
    .take(MAX_CARDS);
  const comments = await ctx.db
    .query('comments')
    .withIndex('by_boardUid_and_changedAt', (q) =>
      q.eq('boardUid', board.uid).gte('changedAt', since),
    )
    .take(MAX_CARDS);
  const found = new Map(rows.map((row) => [row.uid, row]));
  for (const { cardUid, deletedAt } of comments) {
    if (deletedAt || found.has(cardUid)) continue;
    const row = await cardRow(ctx, cardUid);
    if (row) found.set(cardUid, row);
  }
  return [...found.values()].map(plain).filter((c) => !c.deletedAt);
}

/** A time without a zone would mean another moment to the agent than to us, so it is refused. */
function readTime(text: string): number {
  const iso = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/;
  const ms = iso.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(ms) || ms < 0)
    throw new ConvexError(
      `updatedSince "${text}" is not a time. Use ISO 8601 with a zone, like 2026-01-31T09:00:00Z`,
    );
  return ms;
}

/** Column ids that cards still have after the column was removed. Reads one card per column id. */
async function removedColumns(ctx: MutationCtx, board: Board): Promise<string[]> {
  const ids: string[] = [];
  for (let last = ''; ;) {
    const row = await ctx.db
      .query('cards')
      .withIndex('by_place', (q) => q.eq('boardUid', board.uid).gt('columnId', last))
      .first();
    if (!row) return ids.filter((id) => !board.columns.some((c) => c.id === id));
    ids.push((last = row.columnId));
  }
}

/** The order value for the top or bottom of a column. */
async function orderIn(
  ctx: MutationCtx,
  board: Board,
  columnId: string,
  place: 'top' | 'bottom',
  except?: string,
) {
  /** The card at that end. Two are read because one may be the card that moves. */
  const edge = async (id: string) => {
    const cards = await ctx.db
      .query('cards')
      .withIndex('by_place', (q) =>
        q
          .eq('boardUid', board.uid)
          .eq('columnId', id)
          .eq('archivedAt', undefined)
          .eq('deletedAt', undefined),
      )
      .order(place === 'top' ? 'asc' : 'desc')
      .take(2);
    return cards.find((c) => c.uid !== except);
  };
  // The first column also shows the cards of removed ones (see columnOf).
  const isFirst = columnsOf(board)[0]!.id === columnId;
  const ids = [columnId, ...(isFirst ? await removedColumns(ctx, board) : [])];
  const edges = (await Promise.all(ids.map(edge))).filter((c) => c !== undefined).sort(byOrder);
  return place === 'top' ? orderAt(edges, 0) : orderAt(edges, edges.length);
}

const linkTo = (boardUid: string, cardUid: string) =>
  `${env.SITE_URL}#/boards/${boardUid}/${cardUid}`;
const date = (ms: number) => new Date(ms).toISOString();
const by = (author: Author) => (author.robot ? `${author.name} (agent)` : author.name);
const nameIn = (list: Label[], id?: string) => list.find((l) => l.id === id)?.name;

function describeBoard(board: Board) {
  const labels = (list: Label[]) =>
    [...list].sort(byOrder).map(({ id, name, color }) => ({ id, name, color }));
  return {
    id: board.uid,
    name: board.name,
    icon: board.icon,
    ...(board.archivedAt && { archived: true }),
    columns: columnsOf(board).map(({ id, name, blurb }) => ({ id, name, blurb })),
    categories: labels(board.categories),
    types: labels(board.types),
  };
}

function describeCard(board: Board, card: Card) {
  return {
    id: card.uid,
    title: card.title,
    column: board.columns.find((c) => c.id === columnOf(board, card))?.name,
    category: nameIn(board.categories, card.categoryId),
    type: nameIn(board.types, card.typeId),
    priority: card.priority,
    raisedBy: by(card.raisedBy),
    ...(card.archivedAt && { archived: true }),
    updatedAt: date(card.updatedAt),
  };
}

const list = tool({
  name: 'boards_list',
  title: 'List boards',
  description: 'Lists the boards with their columns, categories and types. Start here.',
  input: {
    type: 'object',
    properties: { archived: { type: 'boolean', description: 'List archived boards instead' } },
  },
  run: async (ctx, { archived = false }) => ({
    boards: (await allBoards(ctx)).filter((b) => !!b.archivedAt === archived).map(describeBoard),
  }),
});

const get = tool({
  name: 'boards_get',
  title: 'Get cards of a board',
  description: `Lists a board's cards as summaries, ${PAGE} a page, in board order. Filter instead of reading every page. Use boards_get_card for a card's full text, checklist and comments.`,
  input: {
    type: 'object',
    properties: {
      board: boardInput,
      columns: names('columns'),
      categories: names('categories ("none" for cards without one)'),
      types: names('types ("none" for cards without one)'),
      priorities: { type: 'array', items: priority },
      text: { type: 'string', description: 'Only cards with this in the title or text' },
      archived: { type: 'boolean', description: 'List archived cards instead' },
      updatedSince: {
        type: 'string',
        description:
          'Only cards changed or commented on since this time, in ISO 8601 with a zone, like 2026-01-31T09:00:00Z',
      },
      page: { type: 'integer', minimum: 1, maximum: 1000 },
    },
    required: ['board'],
  },
  run: async (ctx, { page = 1, ...input }) => {
    const since = input.updatedSince === undefined ? undefined : readTime(input.updatedSince);
    const board = await findBoard(ctx, input.board);
    const filter = {
      columnIds: input.columns?.map((c) => pickItem('column', board.columns, c).id),
      categoryIds: input.categories?.map((c) => labelId('category', board.categories, c)),
      typeIds: input.types?.map((t) => labelId('type', board.types, t)),
      priorities: input.priorities,
      text: input.text,
      archived: input.archived,
    };
    const columns = columnsOf(board).map((c) => c.id);
    const place = (card: Card) => columns.indexOf(columnOf(board, card));
    const cards = since === undefined ? cardsOf(ctx, board) : cardsSince(ctx, board, since);
    const found = (await cards)
      .filter((card) => matches(board, card, filter))
      .sort((a, b) => place(a) - place(b) || byOrder(a, b));
    return {
      board: describeBoard(board),
      total: found.length,
      ...(found.length > page * PAGE && { nextPage: page + 1 }),
      cards: found.slice((page - 1) * PAGE, page * PAGE).map((card) => ({
        ...describeCard(board, card),
        excerpt: card.body.slice(0, 140) || undefined,
        checklist: card.checklist.length
          ? `${card.checklist.filter((i) => i.done).length}/${card.checklist.length} done`
          : undefined,
        pictures: card.images.length || undefined,
      })),
    };
  },
});

const getCard = tool({
  name: 'boards_get_card',
  title: 'Get a card',
  description: 'Everything on one card: text, checklist, comments and a link for the owner.',
  input: { type: 'object', properties: { card: cardInput }, required: ['card'] },
  run: async (ctx, input) => {
    const { card, board } = await findCard(ctx, input.card);
    const comments = await ctx.db
      .query('comments')
      .withIndex('by_cardUid_and_deletedAt', (q) =>
        q.eq('cardUid', card.uid).eq('deletedAt', undefined),
      )
      .order('desc')
      .take(MAX_COMMENTS + 1);
    return {
      board: { id: board.uid, name: board.name },
      ...describeCard(board, card),
      link: linkTo(board.uid, card.uid),
      createdAt: date(card.createdAt),
      body: card.body,
      checklist: card.checklist,
      pictures: card.images.length || undefined,
      comments: comments
        .slice(0, MAX_COMMENTS)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((c) => ({
          id: c.uid,
          author: by(c.author),
          text: c.text,
          createdAt: date(c.createdAt),
          ...(c.editedAt && { editedAt: date(c.editedAt) }),
        })),
      ...(comments.length > MAX_COMMENTS && { note: 'Older comments are left out.' }),
    };
  },
});

const cardFields = {
  title: { type: 'string', description: 'Short and specific' },
  body: { type: 'string', description: 'The long text. Plain text' },
  category: { type: 'string', description: 'Name or id, or "none"' },
  type: { type: 'string', description: 'Name or id, or "none"' },
  priority,
} as const;

const createCard = tool({
  name: 'boards_create_card',
  title: 'Create a card',
  description:
    'Adds a card at the bottom of a column. Search with boards_get first, so there are no doubles.',
  writes: 'adds',
  input: {
    type: 'object',
    properties: {
      board: boardInput,
      ...cardFields,
      column: { type: 'string', description: 'Name or id. The first column if left out' },
      checklist: { type: 'array', items: { type: 'string' } },
    },
    required: ['board', 'title'],
  },
  run: async (ctx, input, agent) => {
    const board = await findBoard(ctx, input.board);
    const columnId = input.column
      ? pickItem('column', board.columns, input.column).id
      : columnsOf(board)[0]!.id;
    const typeId = input.type && labelId('type', board.types, input.type);
    const categoryId = input.category && labelId('category', board.categories, input.category);
    const uid = crypto.randomUUID();
    await apply(ctx, agent, {
      type: 'card.create',
      card: {
        uid,
        boardUid: board.uid,
        title: input.title,
        columnId,
        order: await orderIn(ctx, board, columnId, 'bottom'),
        ...(input.body !== undefined && { body: input.body }),
        ...(typeId && typeId !== NONE && { typeId }),
        ...(categoryId && categoryId !== NONE && { categoryId }),
        ...(input.priority && { priority: input.priority }),
      },
    });
    for (const text of input.checklist ?? [])
      await apply(ctx, agent, {
        type: 'check.put',
        cardUid: uid,
        item: { id: crypto.randomUUID(), text, done: false },
      });
    return { card: uid, link: linkTo(board.uid, uid) };
  },
});

const updateCard = tool({
  name: 'boards_update_card',
  title: 'Update a card',
  description:
    'Changes only the fields you send. `body` replaces the whole text, so read the card first; to report progress, add a comment instead.',
  writes: 'overwrites',
  input: {
    type: 'object',
    properties: {
      card: cardInput,
      ...cardFields,
      checklist: {
        type: 'array',
        description: 'Items to change, add or remove. Other items stay as they are',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'An existing item. Leave out to add one' },
            text: { type: 'string' },
            done: { type: 'boolean' },
            remove: { type: 'boolean' },
          },
        },
      },
    },
    required: ['card'],
  },
  run: async (ctx, input, agent) => {
    const { card, board } = await findCard(ctx, input.card);
    const label = (id: string) => (id === NONE ? null : id);
    const patch = {
      ...(input.title !== undefined && { title: input.title }),
      ...(input.body !== undefined && { body: input.body }),
      ...(input.priority && { priority: input.priority }),
      ...(input.type && { typeId: label(labelId('type', board.types, input.type)) }),
      ...(input.category && {
        categoryId: label(labelId('category', board.categories, input.category)),
      }),
    };
    if (Object.keys(patch).length)
      await apply(ctx, agent, { type: 'card.update', cardUid: card.uid, patch });
    for (const { id, text, done, remove } of input.checklist ?? []) {
      const old = card.checklist.find((item) => item.id === id);
      if (id !== undefined && !old) throw new ConvexError(`No checklist item with id "${id}"`);
      if (remove) {
        if (!old) throw new ConvexError('Removing a checklist item needs its id');
        await apply(ctx, agent, { type: 'check.remove', cardUid: card.uid, id: old.id });
        continue;
      }
      const item = {
        id: old?.id ?? crypto.randomUUID(),
        text: text ?? old?.text ?? '',
        done: done ?? old?.done ?? false,
      };
      await apply(ctx, agent, { type: 'check.put', cardUid: card.uid, item });
    }
    return { card: card.uid };
  },
});

const moveCard = tool({
  name: 'boards_move_card',
  title: 'Move a card',
  description: 'Moves a card to a column of its board, to the bottom unless you say top.',
  writes: 'adds',
  input: {
    type: 'object',
    properties: {
      card: cardInput,
      column: { type: 'string', description: 'Name or id' },
      position: { type: 'string', enum: ['top', 'bottom'] },
    },
    required: ['card', 'column'],
  },
  run: async (ctx, input, agent) => {
    const { card, board } = await findCard(ctx, input.card);
    const column = pickItem('column', board.columns, input.column);
    const order = await orderIn(ctx, board, column.id, input.position ?? 'bottom', card.uid);
    await apply(ctx, agent, {
      type: 'card.update',
      cardUid: card.uid,
      patch: { columnId: column.id, order },
    });
    return { card: card.uid, column: column.name };
  },
});

const archiveCard = tool({
  name: 'boards_archive_card',
  title: 'Archive a card',
  description: 'Hides a card from the board, or brings it back. Agents cannot delete cards.',
  writes: 'adds',
  input: {
    type: 'object',
    properties: {
      card: cardInput,
      archived: { type: 'boolean', description: 'False brings it back. True if left out' },
    },
    required: ['card'],
  },
  run: async (ctx, { card: wanted, archived = true }, agent) => {
    const { card } = await findCard(ctx, wanted);
    await apply(ctx, agent, { type: 'card.update', cardUid: card.uid, patch: { archived } });
    return { card: card.uid, archived };
  },
});

const addComment = tool({
  name: 'boards_add_comment',
  title: 'Add a comment',
  description: 'Adds a comment to a card, marked as written by you.',
  writes: 'adds',
  input: {
    type: 'object',
    properties: { card: cardInput, text: { type: 'string' } },
    required: ['card', 'text'],
  },
  run: async (ctx, input, agent) => {
    const { card } = await findCard(ctx, input.card);
    const uid = crypto.randomUUID();
    const { uid: cardUid, boardUid } = card;
    await apply(ctx, agent, { type: 'comment.add', uid, boardUid, cardUid, text: input.text });
    return { comment: uid };
  },
});

const editComment = tool({
  name: 'boards_edit_comment',
  title: 'Edit a comment',
  description: "Replaces the text of a comment that an agent wrote. The owner's cannot be edited.",
  writes: 'overwrites',
  input: {
    type: 'object',
    properties: {
      comment: { type: 'string', description: 'Comment id from boards_get_card' },
      text: { type: 'string' },
    },
    required: ['comment', 'text'],
  },
  run: async (ctx, input, agent) => {
    const comment = await commentRow(ctx, input.comment);
    if (!comment) throw new ConvexError('Comment not found. Use the id from boards_get_card.');
    await apply(ctx, agent, {
      type: 'comment.update',
      commentUid: comment.uid,
      patch: { text: input.text },
    });
    return { comment: comment.uid };
  },
});

const listItem = {
  existing: { type: 'string', description: 'Name or id of the one to change. Leave out to add' },
  name: { type: 'string', description: 'The name, or the new name' },
  position: { type: 'integer', minimum: 1, maximum: 60, description: '1 is first' },
} as const;
const labels = (what: string) =>
  ({
    type: 'array',
    description: `${what} to add or change. The others stay`,
    items: {
      type: 'object',
      properties: {
        ...listItem,
        color: { type: 'integer', minimum: 1, maximum: LABEL_COLORS.length },
      },
    },
  }) as const;

const updateBoard = tool({
  name: 'boards_update_board',
  title: 'Update a board',
  description:
    'Renames a board and adds, renames or reorders its columns, categories and types. Only the owner can remove them or archive a board. Ask the owner before changing the structure.',
  writes: 'overwrites',
  input: {
    type: 'object',
    properties: {
      board: boardInput,
      name: { type: 'string', description: 'New name of the board' },
      icon: { type: 'string', maxLength: 16, description: 'One emoji' },
      columns: {
        type: 'array',
        description: 'Columns to add or change. The others stay',
        items: {
          type: 'object',
          properties: {
            ...listItem,
            blurb: { type: 'string', maxLength: 200, description: 'What belongs in it' },
          },
        },
      },
      categories: labels('Categories'),
      types: labels('Types'),
    },
    required: ['board'],
  },
  run: async (ctx, input, agent) => {
    const { uid: boardUid } = await findBoard(ctx, input.board);
    const patch = {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.icon !== undefined && { icon: input.icon }),
    };
    if (Object.keys(patch).length)
      await apply(ctx, agent, { type: 'board.update', boardUid, patch });

    /** Read again each time, since every change moves or renames something. */
    const current = async () => plain((await boardRow(ctx, boardUid))!);
    const base = <T extends Column | Label>(
      what: string,
      items: T[],
      change: { existing?: string; name?: string; position?: number },
    ) => {
      const old =
        change.existing === undefined ? undefined : pickItem(what, items, change.existing);
      const name = change.name ?? old?.name;
      if (name === undefined) throw new ConvexError(`A new ${what} needs a name`);
      if (items.some((i) => i !== old && i.name.toLowerCase() === name.trim().toLowerCase()))
        throw new ConvexError(`There already is a ${what} called "${name}"`);
      const others = items.filter((item) => item !== old).sort(byOrder);
      const order =
        old && change.position === undefined
          ? old.order
          : orderAt(others, Math.min((change.position ?? Infinity) - 1, others.length));
      return { old, item: { id: old?.id ?? crypto.randomUUID(), name, order } };
    };
    for (const change of input.columns ?? []) {
      const { old, item } = base('column', (await current()).columns, change);
      const blurb = change.blurb ?? old?.blurb;
      await apply(ctx, agent, {
        type: 'list.put',
        boardUid,
        list: 'columns',
        item: { ...item, ...(blurb && { blurb }) },
      });
    }
    for (const [key, what] of [
      ['categories', 'category'],
      ['types', 'type'],
    ] as const)
      for (const change of input[key] ?? []) {
        const all = (await current())[key];
        const { old, item } = base(what, all, change);
        const next = LABEL_COLORS[all.length % LABEL_COLORS.length]!;
        const color = (change.color as LabelColor | undefined) ?? old?.color ?? next;
        await apply(ctx, agent, {
          type: 'list.put',
          boardUid,
          list: key,
          item: { ...item, color },
        });
      }
    return { board: describeBoard(await current()) };
  },
});

export const boardsTools = [
  list,
  get,
  getCard,
  createCard,
  updateCard,
  moveCard,
  archiveCard,
  addComment,
  editComment,
  updateBoard,
];
