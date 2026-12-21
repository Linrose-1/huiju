import { sql } from 'drizzle-orm'
import { boolean, char, datetime, index, int, json, mysqlEnum, mysqlTable, primaryKey, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'
import { communities } from './communities.js'
import { adminAccounts, members } from './members.js'

const member = (key: string) => char(key, { length: 36 }).references(() => members.id)
const community = () => varchar('community_id', { length: 32 }).references(() => communities.id)
const time = (key: string) => datetime(key, { mode: 'date', fsp: 3 })
const now = sql`CURRENT_TIMESTAMP(3)`

export const openingSettings = mysqlTable('community_opening_settings', {
  id: int('id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  version: int('version').notNull().default(0),
})

export const openingStates = ['pending', 'rejected', 'awaiting_payment', 'active'] as const
export const openings = mysqlTable('community_openings', {
  id: char('id', { length: 36 }).primaryKey(),
  applicantId: member('applicant_id').notNull(),
  channel: mysqlEnum('channel', ['self', 'pilot']).notNull(),
  name: varchar('name', { length: 64 }).notNull(),
  contact: varchar('contact', { length: 32 }).notNull(),
  state: mysqlEnum('state', openingStates).notNull(),
  reason: varchar('reason', { length: 300 }),
  communityId: community(),
  version: int('version').notNull().default(1),
  updatedAt: time('updated_at').notNull().default(now),
}, t => [
  index('openings_applicant_idx').on(t.applicantId, t.updatedAt, t.id),
  index('openings_review_idx').on(t.state, t.updatedAt, t.id),
  uniqueIndex('openings_community_uq').on(t.communityId),
])

export const joinChoices = ['default', 'free', 'review', 'invitation'] as const
export const inviteChoices = ['default', 'admins', 'registered', 'members'] as const
export const offices = mysqlTable('community_offices', {
  communityId: community().primaryKey(),
  ownerId: member('owner_id').notNull(),
  policyVersion: int('policy_version').notNull().default(1),
  circleName: varchar('circle_name', { length: 6 }),
  joinChoice: mysqlEnum('join_choice', joinChoices).notNull().default('default'),
  inviteChoice: mysqlEnum('invite_choice', inviteChoices).notNull().default('default'),
  accountId: char('account_id', { length: 36 }).notNull(),
  createdAt: time('created_at').notNull().default(now),
}, t => [uniqueIndex('office_billing_account_uq').on(t.accountId)])

export const chairs = mysqlTable('community_chairs', {
  communityId: community().notNull(),
  memberId: member('member_id').notNull(),
  appointedAt: time('appointed_at').notNull().default(now),
}, t => [primaryKey({ columns: [t.communityId, t.memberId] })])

export const communityEvents = mysqlTable('community_events', {
  id: char('id', { length: 36 }).primaryKey(),
  communityId: community(),
  adminId: char('admin_id', { length: 36 }).references(() => adminAccounts.id),
  memberId: member('member_id'),
  action: varchar('action', { length: 48 }).notNull(),
  details: json('details').$type<Record<string, unknown>>().notNull(),
  createdAt: time('created_at').notNull().default(now),
}, t => [index('office_events_idx').on(t.communityId, t.createdAt, t.id)])

export const delegates = mysqlTable('office_delegates', {
  communityId: community().notNull(),
  memberId: member('member_id').notNull(),
  role: mysqlEnum('role',['operator','assistant']).notNull(),
  permissions: json('permissions').$type<string[]>().notNull(),
  revision: char('revision',{length:36}).notNull(),
  appointedAt: time('appointed_at').notNull().default(now),
}, t => [primaryKey({columns:[t.communityId,t.memberId]}),index('delegate_member_idx').on(t.memberId,t.communityId)])
