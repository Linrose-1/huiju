import { char, customType, datetime, index, mysqlEnum, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'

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
