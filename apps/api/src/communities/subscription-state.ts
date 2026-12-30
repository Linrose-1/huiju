import { and,count,desc,eq,lt,lte,sql,type SQLWrapper } from 'drizzle-orm'
import { offices } from '../database/schema/community-office.js'
import { communityMembers as cm } from '../database/schema/communities.js'
import { catalogs,reviews,terms } from '../database/schema/subscriptions.js'
import { fail } from '../flow/common.js'
import type { Tx } from './common.js'
import { localDate } from './board-period.js'
import { capacity,defaults,shift } from './subscription-pricing.js'
import type { BillingPolicy,PlanTerm } from './subscription-dto.js'
import type { OfficeRestrictionDto } from './account-dto.js'

export const initialPolicy=():BillingPolicy=>({bank:false,wechat:false,manual:true,review:'manual',account:'',retention:180})
export const available=(group:SQLWrapper)=>sql`not exists(select 1 from plan_suspended ps where ps.community_id=${group})`
export async function catalog(tx:Tx,before?:Date) {
  const [row]=await tx.select().from(catalogs).where(before?lt(catalogs.createdAt,before):undefined)
    .orderBy(desc(catalogs.version)).limit(1).for('share')
  const settings=row?.settings??defaults()
  return {...settings,billing:settings.billing??initialPolicy()}
}
// Use the rules in effect at each boundary, both in the platform list and in the individual account.
type TermDates = Pick<typeof terms.$inferSelect, 'months'|'end'|'paidEnd'|'stopped'|'keep'>
function serviceCause(row?: TermDates): OfficeRestrictionDto['cause'] {
  return row?.stopped ? '整体退订' : row?.months ? '宽限结束' : '试用结束'
}
export async function lifecycle(row: TermDates | undefined, today:string,
  policyBefore:(day:string)=>Promise<{grace:number;retention:number}>) {
  if (!row) return {status:'未订阅',grace:0,until:undefined,restriction:undefined}
  const expired = row.end < today
  const grace = expired && row.months ? (await policyBefore(shift(row.end,1))).grace : 0
  const since = row.stopped ?? (expired && shift(row.end,grace)<today ? shift(row.end,grace+1) : undefined)
  const until = since ? shift(since,(row.keep ?? (await policyBefore(since)).retention)-1) : undefined
  const status = until ? (until < today ? '已归档' : '保留期') : expired ? '续费宽限'
    : !row.months ? '试用中' : row.paidEnd && row.paidEnd < today ? '赠送期' : '生效中'
  const restriction: OfficeRestrictionDto | undefined = until && (status === '保留期' || status === '已归档')
    ? { status, until, cause: serviceCause(row) }
    : undefined
  return {status,grace,until,restriction}
}
export async function periods(tx:Tx,id:string,today=localDate(Date.now())) {
  const [summary]=await tx.select({used:count()}).from(cm).where(and(eq(cm.communityId,id),eq(cm.isRegistered,true))).for('share')
  const list=await tx.select().from(terms).where(and(eq(terms.communityId,id),eq(terms.phase,'live'))).orderBy(desc(terms.start),desc(terms.months),desc(terms.createdAt),desc(terms.id)).limit(2).for('share')
  function publicTerm(row?:typeof terms.$inferSelect):PlanTerm|undefined {
    if(!row) return
    const {id,tier,name,months,base,extra,start,paidEnd,end}=row
    return {id,tier,name,months,base,extra,start,paidEnd,end}
  }
  const row=list.find(t=>t.start<=today),current=publicTerm(row),next=publicTerm(list.find(t=>t.start>today))
  const {status,grace,until} = await lifecycle(row,today,async day=>{
    const rule=await catalog(tx,new Date(day+'T00:00:00+08:00'))
    return {grace:rule.grace,retention:rule.billing.retention}
  })
  const [waiting]=await tx.select().from(reviews).where(and(eq(reviews.communityId,id),eq(reviews.state,'waiting'))).limit(1).for('share')
  const paused=waiting?.kind==='whole' && waiting.requested<today
  const [restore]=status==='已归档'?await tx.select().from(reviews).where(and(eq(reviews.kind,'restore'),eq(reviews.termId,row!.id)))
    .orderBy(desc(reviews.createdAt)).limit(1).for('share'):[]
  const cause = serviceCause(row)
  return {today,current,next,grace,status,until,cause,paused,waiting,recovery:restore?.state,trialAvailable:!list.length,used:summary?.used??0}
}

export async function guardService(tx:Tx,id:string,mode:'read'|'write'|'publish') {
  const [row]=await tx.select({id:terms.id}).from(terms).where(eq(terms.communityId,id)).limit(1).for('share')
  if(!row) return
  const s=await periods(tx,id)
  if(s.status==='已归档' || (mode!=='read' && s.until)) fail('PLAN_EXPIRED','社群服务已暂停，请联系负责人',409)
  if(mode==='publish' && s.paused) fail('PLAN_REVIEW','退订审核期间暂停新增业务',409)
  // Reuse this read for the approval preview. Writes still enforce capacity in checkEnrollment.
  if(s.current) return {seatFull:s.used>=capacity(s.current)}
}

// Use the same per-office mutex as the management API before taking application or member locks.
// Legacy organizations without an office are not assigned a subscription by migration.
export async function lockEnrollment(tx:Tx,communityId:string) {
  const [office]=await tx.select({id:offices.communityId}).from(offices).where(eq(offices.communityId,communityId)).for('update')
  if(office) await guardService(tx,communityId,'write')
}
export async function checkEnrollment(tx:Tx,communityId:string) {
  const today=localDate(Date.now())
  const [term]=await tx.select().from(terms).where(and(eq(terms.communityId,communityId),eq(terms.phase,'live'),lte(terms.start,today)))
    .orderBy(desc(terms.start),desc(terms.months),desc(terms.createdAt),desc(terms.id)).limit(1).for('share')
  if(!term) return
  const s=await periods(tx,communityId,today)
  if(s.paused) fail('PLAN_REVIEW','退订审核期间暂停新增在册',409)
  if(s.until) fail('PLAN_EXPIRED','服务已结束，请联系会长管理员重新开通',409)
  // Includes this transaction's uncommitted change. Failure rolls the recognition and proof review back.
  if(s.used>capacity(term)) fail('PLAN_FULL','正式会员名额已满，请联系会长管理员增购或释放名额',409)
}
