import { sql } from 'drizzle-orm'
import { char, datetime, index, json, mysqlEnum, mysqlTable, primaryKey, uniqueIndex } from 'drizzle-orm/mysql-core'
import { members } from './members.js'

export const memberFollows = mysqlTable('member_follows', {
  followerMemberId: char('follower_member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
  targetMemberId: char('target_member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
}, table => [primaryKey({ columns: [table.followerMemberId, table.targetMemberId] }), index('member_follows_target_idx').on(table.targetMemberId)])

export const memberFriendRequests = mysqlTable('member_friend_requests', {
  id: char('id', { length: 36 }).primaryKey(),
  pairLow: char('pair_low', { length: 36 }).notNull(),
  pairHigh: char('pair_high', { length: 36 }).notNull(),
  requesterMemberId: char('requester_member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
  recipientMemberId: char('recipient_member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
  status: mysqlEnum('status', ['pending', 'accepted', 'declined']).notNull().default('pending'),
  readAt: datetime('read_at', { mode: 'date', fsp: 3 }),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, table => [
  uniqueIndex('member_friend_requests_pair_uq').on(table.pairLow, table.pairHigh),
  index('member_friend_requests_inbox_idx').on(table.recipientMemberId, table.status, table.readAt, table.createdAt),
])

export const friendCardFields = ['realName', 'email', 'boundPhone', 'hometown', 'industry', 'schools', 'bio', 'resources', 'needs', 'wechatId', 'wechatQr', 'personalTag'] as const
export type FriendCardField = typeof friendCardFields[number]

export const memberFriendCardVisibilities = mysqlTable('member_friend_card_visibilities', {
  memberId: char('member_id', { length: 36 }).primaryKey().references(() => members.id, { onDelete: 'cascade' }),
  fields: json('fields').$type<FriendCardField[]>().notNull(),
})
