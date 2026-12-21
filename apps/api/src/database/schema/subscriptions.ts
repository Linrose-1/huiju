import { sql } from 'drizzle-orm'
import { char,datetime,index,int,json,mysqlEnum,mysqlTable,uniqueIndex,varchar } from 'drizzle-orm/mysql-core'
import { offices } from './community-office.js'
import type { PlanCatalog,PlanQuote } from '../../communities/subscription-dto.js'

const group=()=>varchar('community_id',{length:32}).notNull().references(()=>offices.communityId)
const date=(key:string)=>char(key,{length:10}).notNull()
const stamp=(key:string)=>datetime(key,{mode:'date',fsp:3}).notNull().default(sql`CURRENT_TIMESTAMP(3)`)
const uuid=(key:string)=>char(key,{length:36})
// Immutable versions also let a dormant office recover the grace rule effective at expiry.
export const catalogs=mysqlTable('plan_catalogs',{
  version:int('version').primaryKey(),
  settings:json('settings').$type<PlanCatalog>().notNull(),
  createdAt:stamp('created_at'),
})
export const terms=mysqlTable('plan_terms',{
  id:uuid('id').primaryKey(),communityId:group(),
  tier:int('tier').notNull(),name:varchar('name',{length:32}).notNull(),months:int('months').notNull(),
  base:int('base').notNull(),extra:int('extra').notNull(),
  start:date('starts'),paidEnd:char('paid_end',{length:10}),end:date('ends'),
},t=>[index('plan_term_idx').on(t.communityId,t.start,t.end)])
export const orders=mysqlTable('plan_orders',{
  id:uuid('id').primaryKey(),communityId:group(),accountId:uuid('account_id').notNull(),
  termId:uuid('term_id').references(()=>terms.id),
  quote:json('quote').$type<PlanQuote>().notNull(),
  state:mysqlEnum('state',['pending','closed','paid','free']).notNull(),
  received:int('received'),receipt:varchar('receipt',{length:80}),
  createdAt:stamp('created_at'),updatedAt:stamp('updated_at'),
},t=>[index('plan_order_idx').on(t.communityId,t.createdAt,t.id),uniqueIndex('plan_receipt_uq').on(t.receipt)])
