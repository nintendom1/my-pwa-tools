import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { board, card, comment } from './validators';

/** Set to the commit time on every write, so devices can ask for "everything after the last I saw". */
const changedAt = v.commitTs();

export default defineSchema({
  /** At most one row: the owner. Only a setup code from the owner's computer creates it. */
  users: defineTable({ name: v.string() }),
  setupCodes: defineTable({
    hash: v.string(),
    expiresAt: v.number(),
    /** Set when the code is used; the passkey must then follow within two minutes. */
    openedAt: v.optional(v.number()),
  }).index('by_hash', ['hash']),

  boards: defineTable(board.extend({ changedAt }))
    .index('by_uid', ['uid'])
    .index('by_changedAt', ['changedAt']),
  cards: defineTable(card.extend({ changedAt }))
    .index('by_uid', ['uid'])
    .index('by_boardUid_and_changedAt', ['boardUid', 'changedAt'])
    .index('by_place', ['boardUid', 'columnId', 'archivedAt', 'deletedAt', 'order'])
    .index('by_changedAt', ['changedAt']),
  comments: defineTable(comment.extend({ changedAt }))
    .index('by_uid', ['uid'])
    .index('by_cardUid_and_deletedAt', ['cardUid', 'deletedAt'])
    .index('by_boardUid_and_changedAt', ['boardUid', 'changedAt'])
    .index('by_changedAt', ['changedAt']),
  /** Which card a stored picture belongs to. Uploads without a row are removed after 30 days. */
  files: defineTable({ storageId: v.id('_storage'), cardUid: v.string() }).index('by_storageId', [
    'storageId',
  ]),
  /** The first answer to each edit, so a resend gets the same one and changes nothing. */
  appliedOps: defineTable({ opId: v.string(), error: v.optional(v.string()) }).index('by_opId', [
    'opId',
  ]),

  /** An app that asked for access. Kept a day after it ends, to answer a repeat truthfully. */
  approvals: defineTable({
    requestId: v.string(),
    clientId: v.string(),
    clientName: v.string(),
    redirectUri: v.string(),
    state: v.optional(v.string()),
    codeChallenge: v.string(),
    /** `done`: the app has collected its access. */
    status: v.union(
      v.literal('pending'),
      v.literal('approved'),
      v.literal('denied'),
      v.literal('done'),
    ),
    access: v.optional(v.union(v.literal('read'), v.literal('write'))),
    codeHash: v.optional(v.string()),
    agentId: v.optional(v.id('agents')),
    expiresAt: v.number(),
  })
    .index('by_requestId', ['requestId'])
    .index('by_codeHash', ['codeHash'])
    .index('by_expiresAt', ['expiresAt']),
  /** A connected app. Deleting the row disconnects it at once. */
  agents: defineTable({
    name: v.string(),
    clientId: v.string(),
    access: v.union(v.literal('read'), v.literal('write')),
    lastUsedAt: v.optional(v.number()),
  }),
  /** One row per renewal. Used rows stay a while so a copied refresh token is noticed. */
  agentTokens: defineTable({
    agentId: v.id('agents'),
    accessHash: v.string(),
    accessExpiresAt: v.number(),
    refreshHash: v.string(),
    refreshExpiresAt: v.number(),
    usedAt: v.optional(v.number()),
  })
    .index('by_accessHash', ['accessHash'])
    .index('by_refreshHash', ['refreshHash'])
    .index('by_refreshExpiresAt', ['refreshExpiresAt']),
});
