import { char, datetime, index, int, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'
import { members, adminAccounts, adminSessions } from './members.js'
const date = (key: string) => datetime(key, { mode: 'date', fsp: 3 })
const member = () => char('member_id', { length: 36 }).references(() => members.id)
export const officePasswords = mysqlTable('office_passwords', {
  memberId: member().primaryKey(),
  hash: varchar('password_hash', { length: 256 }).notNull(),
  failures: int('failures').notNull().default(0),
  lockedUntil: date('locked_until'),
})
export const officeBindings = mysqlTable('office_bindings', {
  adminId: char('admin_id', { length: 36 }).primaryKey().references(() => adminAccounts.id),
  memberId: member().notNull(),
  boundAt: date('bound_at').notNull(),
}, t => [uniqueIndex('office_bound_member_uq').on(t.memberId)])
export const officeSessions = mysqlTable('office_sessions', {
  hash: char('token_hash', { length: 64 }).primaryKey(),
  memberId: member().notNull(),
  adminId: char('admin_id', { length: 36 }).references(() => adminAccounts.id),
  expiresAt: date('expires_at').notNull(),
}, t => [index('office_session_expiry_idx').on(t.expiresAt)])
export const loginTickets = mysqlTable('office_login_tickets', {
  sceneHash: char('scene_hash', { length: 64 }).primaryKey(),
  pollingHash: char('polling_hash', { length: 64 }).notNull(),
  sessionId: char('session_id', { length: 36 }).references(() => adminSessions.id, { onDelete: 'cascade' }),
  memberId: member(),
  expiresAt: date('expires_at').notNull(),
  consumedAt: date('consumed_at'),
}, t => [uniqueIndex('ticket_poll_uq').on(t.pollingHash), index('ticket_expiry_idx').on(t.expiresAt)])
