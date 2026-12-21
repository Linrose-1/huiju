import { char,datetime,json,mysqlTable,primaryKey,varchar } from 'drizzle-orm/mysql-core'
import { registrations } from './registrations.js'
import { offices } from './community-office.js'

// One record per superseded check-in. The live attendance belongs only to the current registration.
export const previousAttendance=mysqlTable('attendance_history',{
  id:char('id',{length:36}).primaryKey(),
  registrationId:char('registration_id',{length:36}).notNull().references(()=>registrations.id,{onDelete:'cascade'}),
  registeredAt:datetime('registered_at',{fsp:3}).notNull(),
  attendedAt:datetime('attended_at',{fsp:3}).notNull(),
  markedBy:char('marked_by',{length:36}).notNull(),
  archivedAt:datetime('archived_at',{fsp:3}).notNull(),
})

// Beijing calendar dates. Never add distinct daily user counts to produce period totals.
export const boardDays=mysqlTable('office_board_days',{
  communityId:varchar('community_id',{length:32}).notNull().references(()=>offices.communityId),
  day:char('day',{length:10}).notNull(),
  counts:json('counts').$type<Record<string,number>>().notNull(),
  updatedAt:datetime('updated_at',{fsp:3}).notNull(),
},t=>[primaryKey({columns:[t.communityId,t.day]})])
