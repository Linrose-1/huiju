import { createHash,randomUUID } from 'node:crypto'
import { and,desc,eq,inArray,isNotNull,ne,or,sql } from 'drizzle-orm'
import sharp from 'sharp'
import { orders,refunds,reviews,terms,vouchers } from '../database/schema/subscriptions.js'
import { fail } from '../flow/common.js'
import { record,type Tx } from './common.js'
import { displayTime } from './board-period.js'
import { days,shift } from './subscription-pricing.js'
import type { periods } from './subscription-state.js'
import type { BillingPolicy,PlanQuote,PlanRequest,PlanTerm,RefundPart,RefundPreview,ReviewView } from './subscription-dto.js'

type State=Awaited<ReturnType<typeof periods>>
type Order=typeof orders.$inferSelect
type Review=typeof reviews.$inferSelect
type Actor={adminId:string}|{memberId:string}
const changed=():never=>fail('REVIEW_CHANGED','办理条件已变化，请刷新订单和审核记录',409)
const forbidden=():never=>fail('REVIEW_FORBIDDEN','无权办理此操作',403)
export async function saveVoucher(tx:Tx,communityId:string,id:string,raw?:string) {
  if(!raw || !/^data:image\/(jpeg|png);base64,/.test(raw)) return fail('PROOF_REQUIRED','请上传 JPG 或 PNG 凭证')
  const image=await sharp(Buffer.from(raw.split(',')[1]!,'base64'),{limitInputPixels:24000000})
    .rotate().resize({width:1800,withoutEnlargement:true}).jpeg({quality:88}).toBuffer().catch(()=>null)
  if(!image) return fail('PROOF_INVALID','凭证无法识别，请重新上传')
  await tx.insert(vouchers).values({id,communityId,image:'data:image/jpeg;base64,'+image.toString('base64')})
}

// Round only after combining the two service intervals of one purchase.
export function allocation(q:PlanQuote,t:PlanTerm,paid:number,date:string):Pick<RefundPart,'duration'|'remaining'|'amount'|'explanation'> {
  const seats=q.seatsFee
  const duration=Math.max(1,days(q.start,q.paidEnd??q.end))
  const remaining=Math.max(0,Math.min(duration,days(date,t.paidEnd??t.end)-1))
  const seatDays=Math.max(1,days(q.start,q.end))
  const left=Math.max(0,Math.min(seatDays,days(date,t.end)-1))
  const addon=q.action==='add'||q.action==='next'
  const numerator=BigInt(paid-seats)*BigInt(addon?left:remaining)*BigInt(seatDays)+BigInt(seats)*BigInt(left)*BigInt(duration)
  const denominator=BigInt(duration)*BigInt(seatDays)
  const amount=Math.min(paid,Number((2n*numerator+denominator)/(2n*denominator)))
  const explanation=!amount?'无剩余付费日或不足半分':date<t.start?'未生效，全额退回':
    addon?'按增购服务期折算':'套餐按付费日折算'+(seats?'，附加名额剩 '+left+'/'+seatDays+' 天':'')
  return {amount,remaining:addon?left:remaining,duration:addon?seatDays:duration,explanation}
}

async function calculate(tx:Tx,id:string,s:State,kind:string,existing?:Review):Promise<RefundPreview> {
  const date=existing?.requested??s.today
  if(!s.current || (kind!=='whole' && kind!=='future') || (kind==='future' && !s.next) ||
    (!existing && (s.waiting || s.until || !s.current.months))) return changed()
  const included=existing?await tx.select().from(refunds).where(eq(refunds.reviewId,existing.id)):[]
  const selected=[kind==='whole'?s.current:undefined,s.next].filter((t):t is PlanTerm=>!!t)
  if(existing?.termId && existing.termId!==s.current.id) {
    const [original]=await tx.select().from(terms).where(and(eq(terms.communityId,id),eq(terms.id,existing.termId)))
    if(original) selected.push(original)
  }
  const list=await tx.select().from(orders).where(and(eq(orders.communityId,id),eq(orders.state,'paid'),
    inArray(orders.termId,selected.map(t=>t.id)))).orderBy(orders.id).for('share')
  const parts:RefundPart[]=list.filter(o=>!included.some(r=>r.orderId===o.id)).map(o=>({
    order:o.id,channel:o.channel,paid:o.received!,returned:0,
    ...allocation(o.quote,selected.find(t=>t.id===o.termId)!,o.received!,date),
  }))
  const total=parts.reduce((sum,line)=>sum+line.amount,0)
  const fingerprint=createHash('sha256').update(JSON.stringify([id,kind,date,existing?.id,parts])).digest('hex')
  return {parts,kind,total,fingerprint}
}

async function addParts(tx:Tx,reviewId:string,parts:RefundPart[]) {
  if(parts.length) await tx.insert(refunds).values(parts.map(part=>({id:randomUUID(),orderId:part.order,reviewId,part,
    state:'waiting' as const,request:randomUUID()})))
}

// With the office row locked, the term transition and all refund obligations commit together.
async function decide(tx:Tx,r:Review,state:'approved'|'denied'|'withdrawn',reason:string,s:State,policy:BillingPolicy) {
  await tx.update(reviews).set({state,decision:reason}).where(eq(reviews.id,r.id))
  if(r.kind==='restore') return
  const approved=state==='approved'
  if(r.kind==='future') {
    await tx.update(terms).set({phase:approved?'void':'live'}).where(eq(terms.id,r.termId!))
  } else if(r.kind==='whole') {
    if(approved) {
      if((await calculate(tx,r.communityId,s,'whole',r)).parts.length) return fail('REFUND_SUPPLEMENT','有新增到账，请负责人先确认补充明细',409)
      await tx.update(terms).set({stopped:s.today,keep:policy.retention}).where(eq(terms.id,s.current!.id))
      if(s.next) await tx.update(terms).set({phase:'void'}).where(eq(terms.id,s.next.id))
    } else if(state==='denied' && s.paused) {
      const [original]=await tx.select().from(terms).where(eq(terms.id,r.termId!))
      const following=await tx.select().from(terms).where(and(eq(terms.communityId,r.communityId),eq(terms.phase,'live'))).for('update')
      const affected=following.filter(t=>t.id===original.id || t.start>original.start)
      const last=affected.reduce((end,t)=>end>t.end?end:t.end,original.end)
      const count=Math.max(0,days(r.requested,last<s.today?last:s.today)-1)
      for(const t of affected) if(count) await tx.update(terms).set({start:t.id===r.termId?t.start:shift(t.start,count),
        end:shift(t.end,count),paidEnd:t.paidEnd && shift(t.paidEnd,count)}).where(eq(terms.id,t.id))
    }
  }
  const lines=await tx.select().from(refunds).where(eq(refunds.reviewId,r.id)).for('update')
  for(const line of lines) {
    const due=approved && line.part.amount>0
    await tx.update(refunds).set({state:!approved?'cancelled':due?'due':'zero',
      poll:due && line.part.channel==='wechat'?sql`UTC_TIMESTAMP(3)`:null}).where(eq(refunds.id,line.id))
  }
}

export async function reviewAction(tx:Tx,id:string,actor:Actor,owner:boolean,input:PlanRequest,s:State,policy:BillingPolicy,old?:Order) {
  const admin='adminId' in actor
  const {command,kind}=input,reason=input.reason?.trim()??''
  const waiting=s.waiting
  const log=(review:string,detail={})=>record(tx,actor,'review.'+command,{review,reason,...detail},id)
  if(command==='restore') {
    if(!owner && !admin) return forbidden()
    if(!reason || s.status!=='已归档'||waiting||s.recovery==='approved') return changed()
    const key=randomUUID()
    await tx.insert(reviews).values({id:key,termId:s.current!.id,communityId:id,state:'waiting',requested:s.today,kind:'restore',reason})
    await log(key)
    return
  }
  if(command==='returnPayment') {
    if(!admin) return forbidden()
    if(!old?.received || !old.issue || old.termId || !reason || old.state!=='paid' || old.issue==='已转退款') return changed()
    const key=randomUUID()
    await tx.insert(reviews).values({id:key,communityId:id,state:'approved',requested:s.today,kind:'unapplied',reason,decision:reason})
    await addParts(tx,key,[{order:old.id,channel:old.channel,amount:old.received,paid:old.received,returned:0,duration:0,remaining:0,explanation:'到账未生效，全额退回'}])
    await tx.update(refunds).set({state:'due',poll:old.channel==='wechat'?sql`UTC_TIMESTAMP(3)`:null}).where(eq(refunds.reviewId,key))
    await tx.update(orders).set({issue:'已转退款'}).where(eq(orders.id,old.id))
    await log(key,{order:old.id})
    return
  }
  if(command==='refundPreview'||command==='request'||command==='supplement') {
    if(!owner) return forbidden()
    const extra=waiting?.kind==='whole' && input.id===waiting.id?waiting:undefined
    const quote=await calculate(tx,id,s,kind??'',extra)
    if(command==='refundPreview') return quote
    if(quote.fingerprint!==input.fingerprint || !quote.parts.length || !kind) return changed()
    if(extra) {
      if(command!=='supplement' || kind!=='whole') return changed()
      await addParts(tx,extra.id,quote.parts)
      await log(extra.id,{parts:quote.parts})
      return
    }
    if(command!=='request') return changed()
    const r:Review={id:randomUUID(),communityId:id,kind,requested:s.today,termId:(kind==='future'?s.next:s.current)!.id,
      reason:(input.disputed?'有争议 · ':'')+(reason||'负责人确认').slice(0,190),state:'waiting',decision:null,createdAt:new Date()}
    await tx.insert(reviews).values(r)
    await addParts(tx,r.id,quote.parts)
    if(kind==='future') await tx.update(terms).set({phase:'held'}).where(eq(terms.id,r.termId!))
    const [issue]=await tx.select({id:orders.id}).from(orders).where(and(eq(orders.communityId,id),or(eq(orders.state,'pending'),and(isNotNull(orders.issue),ne(orders.issue,'已转退款')) ))).limit(1)
    const auto=!input.disputed && !issue && (policy.review==='auto' || (policy.review==='conditional' && kind==='future'
      && policy.threshold!=null && quote.total<=policy.threshold))
    if(auto) await decide(tx,r,'approved','按平台策略自动通过',s,policy)
    await log(r.id,{auto,disputed:!!input.disputed,total:quote.total})
    return
  }
  if(command==='withdraw'||command==='approve'||command==='deny') {
    if(command==='withdraw'?!owner:!admin) return forbidden()
    if(!waiting || waiting.id!==input.id || (command!=='withdraw' && !reason)) return changed()
    await decide(tx,waiting,command==='approve'?'approved':command==='deny'?'denied':'withdrawn',reason,s,policy)
    await log(waiting.id)
    return
  }
  return changed()
}

export async function history(tx:Tx,id:string,admin:boolean,input:PlanRequest,archived=false) {
  // Apply archive visibility before the cursor. Older recovery requests must
  // remain reachable even when a full page of unrelated refunds is hidden.
  const rows=await tx.select().from(reviews).where(and(eq(reviews.communityId,id),
    archived?or(eq(reviews.kind,'restore'),eq(reviews.state,'waiting')):undefined))
    .orderBy(desc(reviews.createdAt),desc(reviews.id)).offset(input.offset).limit(input.limit+1)
  const result:ReviewView[]=[]
  const all=rows.length?await tx.select({line:refunds,payer:orders.payer,receipt:orders.receipt}).from(refunds)
    .innerJoin(orders,eq(orders.id,refunds.orderId)).where(inArray(refunds.reviewId,rows.map(r=>r.id))):[]
  for(const r of rows.slice(0,input.limit)) {
    const lines=all.filter(x=>x.line.reviewId===r.id).map(({line:l,payer,receipt})=>({
      ...l.part,id:l.id,state:l.state,note:admin?l.note??undefined:undefined,paidAt:l.paidAt??undefined,
      ...admin?{payer:payer??undefined,original:receipt??undefined,receipt:l.receipt??undefined,
        alternative:l.alternative??undefined,verified:!!l.reviewer}:{},
    }))
    result.push({id:r.id,kind:r.kind,requested:r.requested,state:r.state,reason:r.reason,decision:r.decision??undefined,lines,
      total:lines.reduce((a,l)=>a+l.amount,0),returned:lines.reduce((a,l)=>a+(l.state==='done'?l.amount:0),0)})
  }
  return {reviews:result,moreReviews:rows.length>input.limit}
}

export async function executeLine(tx:Tx,id:string,adminId:string,input:PlanRequest) {
  const {command,receipt,paidAt}=input,reason=input.reason?.trim()
  if(!input.id || !reason) return changed()
  const [found]=await tx.select({line:refunds,order:orders}).from(refunds).innerJoin(orders,eq(orders.id,refunds.orderId))
    .where(and(eq(orders.communityId,id),eq(refunds.id,input.id))).for('update')
  if(!found) return changed()
  const {line:l,order:o}=found,wx=o.channel==='wechat'
  if(l.state==='done' && command==='settle' && receipt===l.receipt && input.received===l.part.amount) return
  if(!['failed','due'].includes(l.state)) return changed()
  const update=(fields:Partial<typeof refunds.$inferInsert>)=>tx.update(refunds).set(fields).where(eq(refunds.id,l.id))
  if(command==='alternative') {
    if(wx && l.state!=='failed') return changed()
    await update({alternative:reason,proposer:adminId,reviewer:null,poll:null})
  } else if(command==='verify') {
    if(!l.proposer || l.proposer===adminId) return forbidden()
    await update({reviewer:adminId})
  } else if(command==='retry') {
    if(l.state!=='failed'||l.alternative) return changed()
    await tx.update(refunds).set({state:'due',request:randomUUID(),poll:wx?sql`UTC_TIMESTAMP(3)`:null,note:null}).where(eq(refunds.id,l.id))
  } else {
    if((wx||l.alternative) && !l.reviewer) return changed()
    if(command==='failed') await update({state:'failed',note:reason})
    else {
      const time=Date.parse(paidAt?.replace(' ','T')+':00+08:00')
      if(command!=='settle'||input.received!==l.part.amount || !receipt || !paidAt || !Number.isFinite(time) ||
        displayTime(time).slice(0,16)!==paidAt.replace('T',' ') || time>Date.now() || time<o.createdAt.getTime()-60000 ||
        !input.payer?.trim() || (o.payer && input.payer.trim()!==o.payer)) return changed()
      await saveVoucher(tx,id,l.id,input.proof)
      await update({state:'done',receipt,paidAt,note:reason})
    }
  }
  await record(tx,{adminId},'refund.'+command,{id:l.id,request:l.request,receipt,reason,paidAt,amount:l.part.amount},id)
}
