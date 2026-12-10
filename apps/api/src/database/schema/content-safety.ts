import { char, customType, datetime, index, json, mysqlEnum, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'

const imagePayload = customType<{ data: Buffer }>({ dataType: () => 'mediumblob' })

export const contentSafetyImages = mysqlTable('content_safety_images', {
  id: char('id', { length: 36 }).primaryKey(),
  memberId: char('member_id', { length: 36 }).notNull(),
  scope: varchar('scope', { length: 1 }).notNull(),
  digest: char('digest', { length: 64 }).notNull(),
  state: mysqlEnum('state', ['submitting', 'pending', 'pass', 'blocked', 'failed']).notNull(),
  attempt: char('attempt', { length: 64 }).notNull(),
  traceId: varchar('trace_id', { length: 128 }),
  mime: mysqlEnum('mime', ['image/png', 'image/jpeg']).notNull(),
  bytes: imagePayload('bytes'),
  expiresAt: datetime('expires_at', { fsp: 3 }).notNull(),
}, table => [
  uniqueIndex('content_safety_images_input_uq').on(table.memberId, table.scope, table.digest),
  uniqueIndex('content_safety_images_trace_uq').on(table.traceId),
  uniqueIndex('content_safety_images_attempt_uq').on(table.attempt),
  index('content_safety_images_state_expiry_idx').on(table.state, table.expiresAt),
])

export const publicationReviews = mysqlTable('publication_reviews', {
  id: char('id', { length: 36 }).primaryKey(),
  memberId: char('member_id', { length: 36 }).notNull(),
  kind: mysqlEnum('kind', ['activity', 'circle']).notNull(),
  targetId: char('target_id', { length: 36 }).notNull(),
  requestKey: char('request_key', { length: 36 }).notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  references: json('references').$type<string[]>().notNull(),
  payload: json('payload').$type<unknown>().notNull(),
  state: mysqlEnum('state', ['pending', 'published', 'needs_replacement', 'failed']).notNull(),
  rejectedIndices: json('rejected_indices').$type<number[]>().notNull(),
  message: varchar('message', { length: 200 }),
  lease: char('lease', { length: 36 }),
  scheduledAt: datetime('scheduled_at', { fsp: 3 }).notNull(),
  deadline: datetime('deadline', { fsp: 3 }).notNull(),
  createdAt: datetime('created_at', { fsp: 3 }).notNull(),
}, table => [
  uniqueIndex('publication_reviews_request_uq').on(table.memberId, table.kind, table.requestKey),
  uniqueIndex('publication_reviews_target_uq').on(table.memberId, table.kind, table.targetId),
  index('publication_reviews_owner_idx').on(table.memberId, table.createdAt),
  index('publication_reviews_due_idx').on(table.state, table.scheduledAt),
])
