import { and, desc, eq, exists, inArray, isNotNull, lt, lte, ne, or, sql } from 'drizzle-orm'
import { openings } from '../database/schema/community-office.js'
import { catalogs, orders, refunds, reviews, terms } from '../database/schema/subscriptions.js'
import { localDate } from './board-period.js'
import type { Tx } from './common.js'
import { defaults } from './subscription-pricing.js'
import { initialPolicy, lifecycle } from './subscription-state.js'

// Filter before LIMIT. The same predicates also decide the action on each row.
export function openingQueues(tx:Tx) {
  const payment = exists(tx.select({id:orders.id}).from(orders)
    .where(and(eq(orders.communityId,openings.communityId),or(eq(orders.state,'pending'),
      and(eq(orders.state,'closed'),eq(orders.channel,'bank'),isNotNull(orders.payer)),
      and(isNotNull(orders.issue),ne(orders.issue,'已转退款'))))))
  const refund = exists(tx.select({id:reviews.id}).from(reviews).leftJoin(refunds,eq(refunds.reviewId,reviews.id))
    .where(and(eq(reviews.communityId,openings.communityId),ne(reviews.kind,'restore'),
      or(eq(reviews.state,'waiting'),inArray(refunds.state,['due','processing','failed'])))))
  const recovery = exists(tx.select({id:reviews.id}).from(reviews)
    .where(and(eq(reviews.communityId,openings.communityId),eq(reviews.kind,'restore'),eq(reviews.state,'waiting'))))
  return { payment, refund, recovery }
}

// This projection serves the platform list, authorized office list and periodic access check.
const policyFields = {
  createdAt: catalogs.createdAt,
  grace: sql<number>`json_extract(${catalogs.settings}, '$.grace')`.mapWith(Number),
  retention: sql<number|null>`json_extract(${catalogs.settings}, '$.billing.retention')`.mapWith(Number),
}
const policyValues = (rule?: { grace: number; retention: number|null }) => ({
  grace: rule?.grace ?? defaults().grace, retention: rule?.retention ?? initialPolicy().retention,
})
async function serviceStates(tx: Pick<Tx, 'select'>, ids: string[]) {
  const result = new Map<string, Awaited<ReturnType<typeof lifecycle>>>()
  if (!ids.length) return result
  const today = localDate(Date.now())
  // Access is polled on both clients. For one office read just the latest term and the
  // applicable policy versions, without ranking all terms or scanning the entire policy history.
  if (ids.length === 1) {
    const id = ids[0]!
    const [row] = await tx.select({
      end: terms.end, paidEnd: terms.paidEnd, months: terms.months, stopped: terms.stopped, keep: terms.keep,
    }).from(terms).where(and(eq(terms.communityId,id),eq(terms.phase,'live'),lte(terms.start,today)))
      .orderBy(desc(terms.start),desc(terms.months),desc(terms.createdAt),desc(terms.id)).limit(1)
    if (row) result.set(id, await lifecycle(row, today, async day => {
      const [rule] = await tx.select(policyFields).from(catalogs)
        .where(lt(catalogs.createdAt,new Date(day+'T00:00:00+08:00'))).orderBy(desc(catalogs.version)).limit(1)
      return policyValues(rule)
    }))
    return result
  }
  const ranked = tx.select({
    group:terms.communityId, end:terms.end, paidEnd:terms.paidEnd, months:terms.months,
    stopped:terms.stopped, keep:terms.keep,
    place:sql<number>`row_number() over (partition by ${terms.communityId} order by ${terms.start} desc,
      ${terms.months} desc, ${terms.createdAt} desc, ${terms.id} desc)`.as('place'),
  }).from(terms).where(and(inArray(terms.communityId,ids),eq(terms.phase,'live'),lte(terms.start,today))).as('current_terms')
  const rows = await tx.select().from(ranked).where(eq(ranked.place,1))
  // Never fetch per-row account details, proof images, credentials or banking fields for this table.
  const history = rows.some(t=>t.stopped || t.end<today)
    ? await tx.select(policyFields).from(catalogs).orderBy(desc(catalogs.version)) : []
  const policyBefore = async (day:string) => {
    const boundary = new Date(day+'T00:00:00+08:00')
    const rule = history.find(c=>c.createdAt < boundary)
    return policyValues(rule)
  }
  for (const term of rows) {
    result.set(term.group, await lifecycle(term,today,policyBefore))
  }
  return result
}

export async function openingStatuses(tx: Tx, ids: string[]) {
  const states = await serviceStates(tx, ids)
  return new Map(Array.from(states, ([id, { status }]) => [id, status === '生效中' ? '付费使用中' : status]))
}

export async function officeRestrictions(tx: Pick<Tx, 'select'>, ids: string[]) {
  const states = await serviceStates(tx, ids)
  return new Map(Array.from(states, ([id, state]) => [id, state.restriction]))
}
