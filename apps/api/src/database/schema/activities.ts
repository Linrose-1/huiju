import { sql } from 'drizzle-orm'
import {
  boolean,
  char,
  check,
  datetime,
  double,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core'
import { adminAccounts, members } from './members.js'
import { communities, contentVisibility, DEFAULT_COMMUNITY_ID } from './communities.js'
import type { DescriptionDelta } from '../../flow/activity-description.js'
import type { ActivityImageData } from '../../flow/activity-images.js'

export const registrationScopes = ['all', 'registered', 'unregistered'] as const
export type RegistrationScope = typeof registrationScopes[number]
export const registrationCommonFields = ['name', 'company', 'position'] as const
export type RegistrationCommonField = typeof registrationCommonFields[number]

export const audienceTypes = ['member', 'friend', 'all', 'other'] as const
export type ActivityAudienceType = typeof audienceTypes[number]

export const activities = mysqlTable(
  'activities',
  {
    id: char('id', { length: 36 }).primaryKey(),
    organizerMemberId: char('organizer_member_id', { length: 36 })
      .notNull()
      .references(() => members.id, {
        onDelete: 'restrict',
        onUpdate: 'restrict',
      }),
    title: varchar('title', { length: 200 }).notNull(),
    communityId: varchar('community_id', { length: 32 }).notNull().default(DEFAULT_COMMUNITY_ID).references(() => communities.id),
    visibility: mysqlEnum('visibility', contentVisibility).notNull().default('members'),
    registrationScope: mysqlEnum('registration_scope', registrationScopes).notNull().default('all'),
    audienceTypes: json('audience_types').$type<ActivityAudienceType[]>(),
    audienceOther: varchar('audience_other', { length: 60 }),
    hostOrganization: varchar('host_organization', { length: 60 }),
    organizingOrganization: varchar('organizing_organization', { length: 60 }),
    sponsorOrganization: varchar('sponsor_organization', { length: 60 }),
    description: text('description').notNull(),
    descriptionDelta: json('description_delta').$type<DescriptionDelta>(),
    registrationNotice: varchar('registration_notice', { length: 500 }),
    coverUrl: varchar('cover_url', { length: 2048 }),
    imageUrls: json('image_urls').$type<ActivityImageData>(),
    location: varchar('location', { length: 500 }).notNull(),
    locationLatitude: double('location_latitude'),
    locationLongitude: double('location_longitude'),
    consultationContact: text('consultation_contact').notNull(),
    startsAt: datetime('starts_at', { mode: 'date', fsp: 3 }).notNull(),
    endsAt: datetime('ends_at', { mode: 'date', fsp: 3 }).notNull(),
    registrationDeadline: datetime('registration_deadline', {
      mode: 'date',
      fsp: 3,
    }),
    capacity: int('capacity', { unsigned: true }),
    activeRegistrationCount: int('active_registration_count', {
      unsigned: true,
    })
      .notNull()
      .default(0),
    cancellationRegistrationCount: int('cancellation_registration_count', {
      unsigned: true,
    }),
    hasRegistrationEver: boolean('has_registration_ever')
      .notNull()
      .default(false),
    feeType: mysqlEnum('fee_type', ['free', 'paid']).notNull(),
    feeAmountCents: int('fee_amount_cents', { unsigned: true }),
    lifecycle: mysqlEnum('lifecycle', ['draft', 'published', 'cancelled'])
      .notNull()
      .default('draft'),
    moderation: mysqlEnum('moderation', ['normal', 'removed'])
      .notNull()
      .default('normal'),
    publishedAt: datetime('published_at', { mode: 'date', fsp: 3 }),
    cancelledAt: datetime('cancelled_at', { mode: 'date', fsp: 3 }),
    cancellationReason: text('cancellation_reason'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: timestamp('updated_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check('activities_location_coordinates_check', sql`(${table.locationLatitude} IS NULL AND ${table.locationLongitude} IS NULL) OR (${table.locationLatitude} IS NOT NULL AND ${table.locationLongitude} IS NOT NULL AND ${table.locationLatitude} BETWEEN -90 AND 90 AND ${table.locationLongitude} BETWEEN -180 AND 180)`),
    index('activities_organizer_member_id_idx').on(table.organizerMemberId),
    index('activities_public_list_idx').on(
      table.lifecycle,
      table.moderation,
      table.startsAt,
    ),
    check('activities_time_order_ck', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'activities_registration_deadline_ck',
      sql`${table.registrationDeadline} is null or ${table.registrationDeadline} <= ${table.startsAt}`,
    ),
    check(
      'activities_capacity_ck',
      sql`${table.capacity} is null or ${table.capacity} > 0`,
    ),
    check(
      'activities_active_count_ck',
      sql`${table.activeRegistrationCount} >= 0 and (${table.capacity} is null or ${table.activeRegistrationCount} <= ${table.capacity})`,
    ),
    check(
      'activities_fee_ck',
      sql`(${table.feeType} = 'free' and ${table.feeAmountCents} is null) or (${table.feeType} = 'paid' and ${table.feeAmountCents} is not null and ${table.feeAmountCents} > 0)`,
    ),
    check(
      'activities_cancellation_ck',
      sql`(${table.lifecycle} = 'cancelled' and ${table.cancelledAt} is not null and ${table.cancellationReason} is not null and ${table.cancellationRegistrationCount} is not null) or (${table.lifecycle} <> 'cancelled' and ${table.cancellationRegistrationCount} is null)`,
    ),
  ],
)

export const registrationQuestions = mysqlTable(
  'registration_questions',
  {
    id: char('id', { length: 36 }).primaryKey(),
    activityId: char('activity_id', { length: 36 })
      .notNull()
      .references(() => activities.id, {
        onDelete: 'cascade',
        onUpdate: 'restrict',
      }),
    type: mysqlEnum('type', ['short_text', 'long_text', 'single', 'multiple'])
      .notNull(),
    commonField: mysqlEnum('common_field', registrationCommonFields),
    prompt: text('prompt').notNull(),
    required: boolean('required').notNull().default(false),
    publicToParticipants: boolean('public_to_participants').notNull().default(false),
    sortOrder: int('sort_order', { unsigned: true }).notNull(),
    options: json('options').$type<string[]>(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: timestamp('updated_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`)
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('registration_questions_activity_sort_idx').on(
      table.activityId,
      table.sortOrder,
    ),
    uniqueIndex('registration_questions_activity_common_field_uq').on(table.activityId, table.commonField),
    check('registration_questions_common_field_short_text_ck', sql`${table.commonField} is null or ${table.type} = 'short_text'`),
  ],
)

export const activityOperations = mysqlTable(
  'activity_operations',
  {
    id: char('id', { length: 36 }).primaryKey(),
    activityId: char('activity_id', { length: 36 })
      .notNull()
      .references(() => activities.id, {
        onDelete: 'cascade',
        onUpdate: 'restrict',
      }),
    actorType: mysqlEnum('actor_type', ['member', 'admin']).notNull(),
    actorMemberId: char('actor_member_id', { length: 36 }).references(
      () => members.id,
      { onDelete: 'restrict', onUpdate: 'restrict' },
    ),
    actorAdminAccountId: char('actor_admin_account_id', {
      length: 36,
    }).references(() => adminAccounts.id, {
      onDelete: 'restrict',
      onUpdate: 'restrict',
    }),
    action: mysqlEnum('action', [
      'publish',
      'cancel',
      'remove',
      'restore',
      'update_consultation_contact',
    ]).notNull(),
    reason: text('reason'),
    changeSummary: json('change_summary').$type<Record<string, unknown>>(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    index('activity_operations_activity_created_at_idx').on(
      table.activityId,
      table.createdAt,
    ),
    check(
      'activity_operations_actor_ck',
      sql`(${table.actorType} = 'member' and ${table.actorMemberId} is not null and ${table.actorAdminAccountId} is null) or (${table.actorType} = 'admin' and ${table.actorAdminAccountId} is not null and ${table.actorMemberId} is null)`,
    ),
    check(
      'activity_operations_reason_ck',
      sql`${table.action} not in ('cancel', 'remove', 'restore') or ${table.reason} is not null`,
    ),
  ],
)
