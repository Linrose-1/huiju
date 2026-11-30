import { sql } from 'drizzle-orm'
import { char, datetime, index, mysqlEnum, mysqlTable, text, uniqueIndex } from 'drizzle-orm/mysql-core'
import { circleIntents, circlePosts } from './circle.js'
import { members } from './members.js'

const created = () => datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`)

export const circleComments = mysqlTable('circle_comments', {
  id: char('id', { length: 36 }).primaryKey(),
  postId: char('post_id', { length: 36 }).notNull().references(() => circlePosts.id, { onDelete: 'cascade' }),
  authorMemberId: char('author_member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'restrict' }),
  parentId: char('parent_id', { length: 36 }),
  requestId: char('request_id', { length: 36 }).notNull(),
  body: text('body').notNull(),
  createdAt: created(),
}, table => [
  uniqueIndex('circle_comments_request_uq').on(table.postId, table.authorMemberId, table.requestId),
  index('circle_comments_post_time_idx').on(table.postId, table.createdAt, table.id),
])

export const circleInboxItems = mysqlTable('circle_inbox_items', {
  id: char('id', { length: 36 }).primaryKey(),
  // The source post/comment guarantees membership without locking a second member during writes.
  recipientMemberId: char('recipient_member_id', { length: 36 }).notNull(),
  postId: char('post_id', { length: 36 }).notNull().references(() => circlePosts.id, { onDelete: 'cascade' }),
  commentId: char('comment_id', { length: 36 }).references(() => circleComments.id, { onDelete: 'cascade' }),
  intentId: char('intent_id', { length: 36 }).references(() => circleIntents.id, { onDelete: 'cascade' }),
  kind: mysqlEnum('kind', ['comment', 'reply', 'intent']).notNull(),
  readAt: datetime('read_at', { mode: 'date', fsp: 3 }),
  createdAt: created(),
}, table => [
  index('circle_inbox_unread_idx').on(table.recipientMemberId, table.readAt, table.createdAt, table.id),
])
