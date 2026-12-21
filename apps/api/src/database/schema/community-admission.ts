import { char, datetime, index, mysqlEnum, mysqlTable, primaryKey, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'
import { communities } from './communities.js'
import { members } from './members.js'
const group = () => varchar('community_id',{length:32}).notNull().references(()=>communities.id)
const person = (name: string) => char(name,{length:36}).references(()=>members.id)
const time = (name: string) => datetime(name,{mode:'date',fsp:3})
export const invitations = mysqlTable('group_invites',{
  scene:char('scene',{length:25}).primaryKey(),
  communityId:group(),
  inviterId:person('inviter_id').notNull(),
  createdAt:time('created_at').notNull(),
},t=>[uniqueIndex('group_invite_person_uq').on(t.communityId,t.inviterId)])
export const joinRequests = mysqlTable('group_join_requests',{
  id:char('id',{length:36}).primaryKey(),
  communityId:group(),
  memberId:person('member_id').notNull(),
  inviterId:person('inviter_id'),
  state:mysqlEnum('state',['pending','approved','rejected']).notNull(),
  createdAt:time('created_at').notNull(),
  decidedAt:time('decided_at'),
  reviewerId:person('reviewer_id'),
},t=>[index('admission_inbox_idx').on(t.communityId,t.state,t.createdAt,t.id),
  index('admission_applicant_idx').on(t.communityId,t.memberId,t.createdAt),index('admission_mine_idx').on(t.memberId,t.createdAt)])
// First confirmed admission is immutable, including a voluntary join with no inviter.
export const joinSources = mysqlTable('group_join_sources',{
  communityId:group(),
  memberId:person('member_id').notNull(),
  inviterId:person('inviter_id'),
  firstJoinedAt:time('first_joined_at').notNull(),
},t=>[primaryKey({columns:[t.communityId,t.memberId]}),index('group_inviter_idx').on(t.communityId,t.inviterId)])
