import { and,count,desc,eq,lt,lte } from 'drizzle-orm'
import { offices } from '../database/schema/community-office.js'
import { communityMembers as cm } from '../database/schema/communities.js'
import { catalogs,terms } from '../database/schema/subscriptions.js'
import { fail } from '../flow/common.js'
import type { Tx } from './common.js'
import { localDate } from './board-period.js'
import { capacity,defaults,shift } from './subscription-pricing.js'
import type { PlanTerm } from './subscription-dto.js'

export async function catalog(tx:Tx,before?:Date) {
  const [row]=await tx.select().from(catalogs).where(before?lt(catalogs.createdAt,before):undefined)
    .orderBy(desc(catalogs.version)).limit(1).for('share')
  return row?.settings??defaults()
}
export async function periods(tx:Tx,id:string,today=localDate(Date.now())) {
  const [summary]=await tx.select({used:count()}).from(cm).where(and(eq(cm.communityId,id),eq(cm.isRegistered,true))).for('share')
  const list=await tx.select().from(terms).where(eq(terms.communityId,id)).orderBy(desc(terms.start),desc(terms.months)).limit(2).for('share')
  function publicTerm(row?:typeof terms.$inferSelect):PlanTerm|undefined {
    if(!row) return
    const {id,tier,name,months,base,extra,start,paidEnd,end}=row
    return {id,tier,name,months,base,extra,start,paidEnd,end}
  }
  const current=publicTerm(list.find(t=>t.start<=today)),next=publicTerm(list.find(t=>t.start>today))
  const expired=current && current.end<today
  const grace=expired && current.months?(await catalog(tx,new Date(shift(current.end,1)+'T00:00:00+08:00'))).grace:0
  const status=!current?'未订阅':expired?(shift(current.end,grace)>=today?'续费宽限':'保留期'):
    !current.months?'试用中':current.paidEnd && current.paidEnd<today?'赠送期':'生效中'
  return {today,current,next,grace,status,trialAvailable:!list.length,used:summary?.used??0}
}

// Use the same per-office mutex as the management API before taking application or member locks.
// Legacy organizations without an office are not assigned a subscription by migration.
export async function lockEnrollment(tx:Tx,communityId:string) {
  await tx.select({id:offices.communityId}).from(offices).where(eq(offices.communityId,communityId)).for('update')
}
export async function checkEnrollment(tx:Tx,communityId:string) {
  const today=localDate(Date.now())
  const [term]=await tx.select().from(terms).where(and(eq(terms.communityId,communityId),lte(terms.start,today)))
    .orderBy(desc(terms.start),desc(terms.months)).limit(1).for('share')
  if(!term) return
  const s=await periods(tx,communityId,today)
  if(s.status==='保留期') fail('PLAN_EXPIRED','服务已结束，请联系会长管理员重新开通',409)
  // Includes this transaction's uncommitted change. Failure rolls the recognition and proof review back.
  if(s.used>capacity(term)) fail('PLAN_FULL','正式会员名额已满，请联系会长管理员增购或释放名额',409)
}
