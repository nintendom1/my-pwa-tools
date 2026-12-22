import { v } from 'convex/values';
import { LABEL_COLORS } from '../src/boards/model/types';
import { defaultBoard } from '../src/boards/model/view';
import { internalMutation } from './_generated/server';
import { applyChange } from './edits';

/** For scripts/seed-board.mjs: a board whose categories come from the owner's computer. */
export const board = internalMutation({
  args: { name: v.string(), categories: v.array(v.string()) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const boards = await ctx.db.query('boards').take(500);
    const order = Math.max(0, ...boards.map((b) => b.order)) + 1;
    const newId = () => crypto.randomUUID();
    const board = {
      ...defaultBoard(newId, args.name, order),
      categories: args.categories.map((name, i) => ({
        id: newId(),
        name,
        color: LABEL_COLORS[i % LABEL_COLORS.length]!,
        order: i,
      })),
    };
    const owner = { name: 'Me', robot: false };
    await applyChange(ctx, { type: 'board.create', board, at: Date.now() }, owner);
    return board.uid;
  },
});
