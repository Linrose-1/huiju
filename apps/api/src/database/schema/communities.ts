import { sql } from 'drizzle-orm'
import { boolean, char, customType, datetime, foreignKey, index, int, json, mysqlTable, primaryKey, uniqueIndex, varchar, mysqlEnum } from 'drizzle-orm/mysql-core'
import { adminAccounts, members } from './members.js'

export const DEFAULT_COMMUNITY_ID = 'xuejia'

export const contentVisibility = ['members', 'registered', 'platform'] as const

export const communities = mysqlTable('communities', {
  id: varchar('id', { length: 32 }).primaryKey(),
  operatingMode: mysqlEnum('operating_mode', ['private', 'open']).notNull().default('private'),
  name: varchar('name', { length: 64 }).notNull(),
  numberPrefix: char('number_prefix', { length: 2 }).notNull(),
  lastSequence: int('last_sequence', { unsigned: true }).notNull().default(0),
})

export const communityMembershipFees = mysqlTable('community_membership_fees', {
  communityId: varchar('community_id', { length: 32 }).primaryKey().references(() => communities.id, { onDelete: 'cascade' }),
  mode: mysqlEnum('mode', ['free', 'paid']).notNull(),
  amountCents: int('amount_cents', { unsigned: true }),
  offlineInstructions: varchar('offline_instructions', { length: 1000 }),
  paymentQrFile: varchar('payment_qr_file', { length: 64 }),
  updatedByMember: char('updated_by_member',{length:36}).references(()=>members.id),
  updatedBy: char('updated_by', { length: 36 }).references(() => adminAccounts.id),
  updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
})

export const communityAdminGrants = mysqlTable('community_admin_grants', {
  communityId: varchar('community_id', { length: 32 }).notNull().references(() => communities.id, { onDelete: 'cascade' }),
  adminAccountId: char('admin_account_id', { length: 36 }).notNull().references(() => adminAccounts.id, { onDelete: 'cascade' }),
  canManageMembership: boolean('can_manage_membership').notNull().default(false),
  canReviewMembershipApplications: boolean('can_review_membership_applications').notNull().default(false),
}, table => [primaryKey({ columns: [table.communityId, table.adminAccountId] })])

export const communityMembers = mysqlTable('community_members', {
  communityId: varchar('community_id', { length: 32 }).notNull().references(() => communities.id),
  memberId: char('member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
  isAdmin: boolean('is_admin').notNull().default(false),
  canViewRoster: boolean('can_view_roster').notNull().default(false),
  isRegistered: boolean('is_registered').notNull().default(false),
  sequenceNo: int('sequence_no', { unsigned: true }).notNull(),
  userNumber: varchar('user_number', { length: 32 }).notNull(),
  // joinedAt is also populated on automatic number allocation. Only an explicit join sets this timestamp.
  joinConfirmedAt: datetime('join_confirmed_at', { mode: 'date', fsp: 3 }),
  joinedAt: datetime('joined_at', { mode: 'date', fsp: 3 }).notNull(),
}, table => [
  primaryKey({ columns: [table.communityId, table.memberId] }),
  index('community_registered_idx').on(table.communityId, table.isRegistered),
  uniqueIndex('community_members_sequence_uq').on(table.communityId, table.sequenceNo),
  uniqueIndex('community_members_number_uq').on(table.communityId, table.userNumber),
])

const mediumBlob = customType<{ data: Buffer }>({ dataType: () => 'mediumblob' })

export const communityMembershipApplications = mysqlTable('community_membership_applications', {
  id: char('id', { length: 36 }).primaryKey(),
  communityId: varchar('community_id', { length: 32 }).notNull().references(() => communities.id),
  memberId: char('member_id', { length: 36 }).notNull().references(() => members.id, { onDelete: 'cascade' }),
  amountCents: int('amount_cents', { unsigned: true }).notNull(),
  mode: mysqlEnum('mode', ['free', 'paid']).notNull().default('paid'),
  proofMimeType: mysqlEnum('proof_mime_type', ['image/png', 'image/jpeg']),
  proof: mediumBlob('proof'),
  status: mysqlEnum('status', ['pending_review', 'approved', 'rejected']).notNull().default('pending_review'),
  rejectionReason: varchar('rejection_reason', { length: 500 }),
  // Archived applications use NULL so the unique key admits multiple historical rows.
  current: boolean('is_current').default(true),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  approvedByMember: char('approved_by_member',{length:36}),
  approvedBy: char('approved_by', { length: 36 }),
  approvedAt: datetime('approved_at', { mode: 'date', fsp: 3 }),
}, table => [
  foreignKey({name:'application_office_approver_fk',columns:[table.approvedByMember],foreignColumns:[members.id]}),
  uniqueIndex('membership_applications_current_uq').on(table.communityId, table.memberId, table.current),
  index('membership_applications_pending_mode_idx').on(table.communityId, table.status, table.mode, table.createdAt, table.id),
  foreignKey({ name: 'membership_applications_approved_by_fk', columns: [table.approvedBy], foreignColumns: [adminAccounts.id] }),
])

type RosterPermissions = { canViewRoster: boolean; canRecognizeMembers: boolean }
export const rosterPermissionAudit = mysqlTable('roster_permission_audit', {
  id: char('id', { length: 36 }).primaryKey(),
  communityId: varchar('community_id', { length: 32 }).notNull().references(() => communities.id),
  memberId: char('member_id', { length: 36 }).notNull().references(() => members.id),
  actorId: char('actor_id', { length: 36 }).notNull().references(() => adminAccounts.id),
  before: json('before_value').$type<RosterPermissions>().notNull(),
  after: json('after_value').$type<RosterPermissions>().notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
})
