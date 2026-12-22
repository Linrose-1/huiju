import { sql } from 'drizzle-orm'
import { char,datetime,index,int,json,mediumtext,mysqlEnum,mysqlTable,uniqueIndex,varchar } from 'drizzle-orm/mysql-core'
import { offices } from './community-office.js'
import type { PlanCatalog,PlanQuote,RefundPart } from '../../communities/subscription-dto.js'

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
  phase:mysqlEnum('phase',['live','held','void']).notNull().default('live'),
  stopped:char('stopped',{length:10}),keep:int('keep_days'),createdAt:stamp('created_at'),
  tier:int('tier').notNull(),name:varchar('name',{length:32}).notNull(),months:int('months').notNull(),
  base:int('base').notNull(),extra:int('extra').notNull(),
  start:date('starts'),paidEnd:char('paid_end',{length:10}),end:date('ends'),
},t=>[index('plan_term_idx').on(t.communityId,t.start,t.end)])
export const orders=mysqlTable('plan_orders',{
  id:uuid('id').primaryKey(),communityId:group(),accountId:uuid('account_id').notNull(),
  termId:uuid('term_id').references(()=>terms.id),
  quote:json('quote').$type<PlanQuote>().notNull(),
  state:mysqlEnum('state',['pending','closed','paid','free']).notNull(),
  channel:mysqlEnum('channel',['manual','bank','wechat']).notNull().default('manual'),
  proofRevision:uuid('proof_revision'),correction:varchar('proof_correction',{length:200}),
  payer:varchar('payer',{length:128}),issue:varchar('issue',{length:255}),
  poll:datetime('poll',{mode:'date',fsp:3}),
  received:int('received'),receipt:varchar('receipt',{length:80}),
  createdAt:stamp('created_at'),updatedAt:stamp('updated_at'),
},t=>[index('plan_order_idx').on(t.communityId,t.createdAt,t.id),uniqueIndex('plan_receipt_uq').on(t.receipt),index('order_poll_idx').on(t.poll)])

export const reviews=mysqlTable('plan_reviews',{
  id:uuid('id').primaryKey(),communityId:group(),termId:uuid('term_id').references(()=>terms.id),
  kind:mysqlEnum('kind',['whole','future','restore','unapplied']).notNull(),
  state:mysqlEnum('state',['waiting','approved','denied','withdrawn']).notNull(),
  requested:date('requested'),reason:varchar('reason',{length:200}).notNull(),
  decision:varchar('decision',{length:200}),createdAt:stamp('created_at'),
},t=>[index('plan_review_idx').on(t.communityId,t.state,t.createdAt)])

export const refunds=mysqlTable('plan_refunds',{
  id:uuid('id').primaryKey(),reviewId:uuid('review_id').notNull().references(()=>reviews.id),
  orderId:uuid('order_id').notNull().references(()=>orders.id),
  part:json('part').$type<RefundPart>().notNull(),
  state:mysqlEnum('state',['waiting','due','processing','failed','done','zero','cancelled']).notNull(),
  request:uuid('request_id').notNull(),poll:datetime('poll',{mode:'date',fsp:3}),
  receipt:varchar('receipt',{length:80}),paidAt:varchar('paid_at',{length:32}),
  alternative:varchar('alternative',{length:200}),proposer:uuid('proposer'),reviewer:uuid('reviewer'),
  note:varchar('note',{length:200}),
},t=>[uniqueIndex('refund_receipt_uq').on(t.receipt),uniqueIndex('refund_request_uq').on(t.request),
  index('refund_poll_idx').on(t.poll),uniqueIndex('review_order_uq').on(t.reviewId,t.orderId)])

export const vouchers=mysqlTable('plan_vouchers',{
  id:uuid('id').primaryKey(),communityId:group(),image:mediumtext('image').notNull(),
})
