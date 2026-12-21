import { char, datetime, index, mysqlEnum, mysqlTable, varchar } from 'drizzle-orm/mysql-core'
import { communities } from './communities.js'
import { members } from './members.js'
const person = (key: string) => char(key, { length: 36 }).notNull().references(() => members.id)
const time = (key: string) => datetime(key, { mode: 'date', fsp: 3 })
export const handoverStates = ['invited', 'review', 'accepted', 'rejected', 'withdrawn', 'expired', 'invalid'] as const
export const handovers = mysqlTable('office_handovers', {
  id: char('id', { length: 36 }).primaryKey(),
  communityId: varchar('community_id', { length: 32 }).notNull().references(() => communities.id),
  previousId: person('previous_id'),
  nextId: person('next_id'),
  state: mysqlEnum('state', handoverStates).notNull(),
  evidence: varchar('evidence', { length: 500 }),
  decision: varchar('decision', { length: 300 }),
  createdAt: time('created_at').notNull(),
  expiresAt: time('expires_at').notNull(),
  updatedAt: time('updated_at').notNull(),
}, t => [
  index('handover_group_idx').on(t.communityId, t.state, t.createdAt),
  index('handover_review_idx').on(t.state, t.createdAt),
  index('handover_from_idx').on(t.previousId, t.createdAt),
  index('handover_to_idx').on(t.nextId, t.createdAt),
])
