import { randomUUID } from 'node:crypto'
import { HttpException } from '@nestjs/common'
import { eq } from 'drizzle-orm'
import { openings,chairs } from '../database/schema/community-office.js'
import { catalogs,orders,terms } from '../database/schema/subscriptions.js'
import { fail } from '../flow/common.js'
import { record,type Tx } from './common.js'
import { periods } from './subscription-state.js'
import { price,shift,type Periods } from './subscription-pricing.js'
import type { PlanQuote,PlanRequest } from './subscription-dto.js'

export async function apply(tx:Tx,id:string,q:PlanQuote,s:Periods) {
  if(q.action==='extend' || q.action==='add' || q.action==='next') {
    const term=q.action==='next'?s.next:s.current
    if(!term) return fail('PLAN_STALE','原周期已变化',409)
    await tx.update(terms).set(q.action==='extend'?{end:q.end}:{extra:q.extra}).where(eq(terms.id,term.id))
    return term.id
  }
  if(q.action==='buy' && s.current && s.current.start===q.start && s.status==='保留期')
    await tx.update(terms).set({phase:'void'}).where(eq(terms.id,s.current.id))
  if(q.action==='buy' && s.current && !s.current.months && s.current.end>=s.today)
    await tx.update(terms).set({end:shift(s.today,-1)}).where(eq(terms.id,s.current.id))
  const {tier,name,months,start,base,extra,paidEnd,end}=q
  await tx.insert(terms).values({id:q.id,communityId:id,tier,name,months,start,base,extra,paidEnd,end})
  if(q.action==='buy'||q.action==='trial') {
    const [opening]=await tx.select().from(openings).where(eq(openings.communityId,id)).for('update')
    if(opening?.state==='awaiting_payment') {
      await tx.insert(chairs).values({communityId:id,memberId:opening.applicantId})
      await tx.update(openings).set({state:'active',version:opening.version+1,updatedAt:new Date()}).where(eq(openings.id,opening.id))
      await record(tx,{adminId:undefined},'opening.activated',{opening:opening.id,order:q.id},id)
    }
  }
  return q.id
}

// The first transfer stays on the original order. Only the exact seat shortage gets a new receipt.
export async function cover(tx:Tx,o:typeof orders.$inferSelect,adminId:string,input:PlanRequest) {
  const {receipt,received}=input,payer=input.payer?.trim(),reason=input.reason?.trim()
  const id=o.communityId,q=o.quote,s=await periods(tx,id)
  const quantity=s.used-q.base-q.extra
  const invalid=()=>fail('COVER_CHANGED','请核对原单、当前缺口、补款金额、付款方和独立流水',409)
  if(!o.issue?.includes('额度不足') || o.termId || s.waiting || !['buy','renew'].includes(q.action) ||
    s.status==='已归档' && s.recovery!=='approved' || !reason || !payer || !receipt ||
    quantity<=0 || !q.unit || received!==quantity*q.unit || o.received!==q.total) return invalid()
  const [match]=await tx.select({id:orders.id}).from(orders).where(eq(orders.receipt,receipt)).for('share')
  if(match) return invalid()
  const [c]=await tx.select().from(catalogs).where(eq(catalogs.version,q.version))
  const scope=s.status==='已归档'?{...s,status:'保留期'}:s
  const spec={...input,id:q.id,months:q.months,tier:q.tier,action:q.action}
  const full=price(id,scope,c.settings,{...spec,extra:q.quantity+quantity},true)
  const original=price(id,{...scope,used:q.base+q.extra},c.settings,{...spec,extra:q.quantity},true)
  if(full.total!==o.received+received || (q.action==='renew' && q.start!==full.start)) return invalid()
  const termId=await apply(tx,id,full,s)
  const extra:PlanQuote={...full,id:randomUUID(),action:full.start>s.today?'next':'add',total:received,
    price:0,discount:0,seatsFee:received,gift:0,quantity,paidEnd:full.end}
  await tx.update(orders).set({termId,issue:null,quote:original,updatedAt:new Date()}).where(eq(orders.id,o.id))
  await tx.insert(orders).values({id:extra.id,communityId:id,accountId:o.accountId,channel:'manual',
    quote:extra,termId,state:'paid',receipt,received,payer})
  await record(tx,{adminId},'plan.cover',{order:o.id,extra:extra.id,quantity,received,reason},id)
}

// A verified cash receipt survives any business mismatch. Never retry collection to resolve an entitlement.
export async function collect(tx:Tx,o:typeof orders.$inferSelect,receipt:string,received:number,payer:string,adminId?:string,reason?:string) {
  const id=o.communityId,q=o.quote,s=await periods(tx,id)
  if(!received || o.issue==='已转退款' || o.receipt && (o.receipt!==receipt || o.received!==received || o.payer!==payer))
    return fail('PAYMENT_CONFLICT','请核对原始收款记录',409)
  if(o.termId || (o.receipt && !adminId)) return
  const [match]=await tx.select({id:orders.id}).from(orders).where(eq(orders.receipt,receipt)).for('share')
  if(match && match.id!==o.id) return fail('PLAN_RECEIPT','此流水已登记',409)
  let issue:string|null=null,applied=q
  if(o.state==='closed'||o.issue==='订单关闭后到账') issue='订单关闭后到账'
  else if(q.total!==received) issue='实收与应付不符'
  else if(o.channel==='wechat' && (o.payer!==payer || o.issue==='微信付款方不符')) issue='微信付款方不符'
  else if(s.paused || (s.until && q.action!=='buy') || (s.waiting?.kind==='future' && q.action!=='add') || (s.status==='已归档' && s.recovery!=='approved')) issue='服务状态变化'
  else {
    const [c]=await tx.select().from(catalogs).where(eq(catalogs.version,q.version))
    try {
      applied=price(id,s.status==='已归档'?{...s,status:'保留期'}:s,c.settings,
        {command:'confirm',action:q.action,id:q.id,months:q.months,tier:q.tier,extra:q.quantity,offset:0,limit:1},true)
      if(applied.total!==received || (q.action==='add' && applied.start!==q.start) ||
        (q.action!=='buy' && applied.fingerprint!==q.fingerprint)) issue='日期、周期或报价变化'
    } catch(error) {
      if(!(error instanceof HttpException)) throw error
      issue=error.message
    }
  }
  const termId=issue?null:await apply(tx,id,applied,s)
  await tx.update(orders).set({state:'paid',termId,received,receipt,payer,issue,poll:null,updatedAt:new Date(),
    quote:termId?applied:q}).where(eq(orders.id,o.id))
  await record(tx,adminId?{adminId}:{adminId:undefined},'plan.collected',{order:o.id,termId,received,issue,reason,original:q},id)
}
