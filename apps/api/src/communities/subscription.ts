import { Injectable } from '@nestjs/common'
import { and,desc,eq } from 'drizzle-orm'
import { FlowDatabase,fail } from '../flow/common.js'
import { catalogs,orders,terms } from '../database/schema/subscriptions.js'
import { openings,openingSettings } from '../database/schema/community-office.js'
import { communities } from '../database/schema/communities.js'
import { record,type Tx } from './common.js'
import { OfficeAccount,requireChair } from './account.js'
import { lockOffice } from './handover.js'
import { OpeningService } from './opening.js'
import { displayTime,localDate } from './board-period.js'
import { catalog,periods } from './subscription-state.js'
import { price,reminders,shift,validateCatalog,type Periods } from './subscription-pricing.js'
import type { PlanCatalog,PlanOrder,PlanQuote,PlanRequest,Subscription } from './subscription-dto.js'

const stale=()=>fail('PLAN_STALE','订单、日期或报价已变化，请刷新并重新核对，勿重复付款',409)
type Actor={adminId:string}|{memberId:string}
type Order=typeof orders.$inferSelect
const pendingFor=(id:string)=>and(eq(orders.communityId,id),eq(orders.state,'pending'))

async function apply(tx:Tx,id:string,q:PlanQuote,s:Periods) {
  if(q.action==='extend' || q.action==='add' || q.action==='next') {
    const term=q.action==='next'?s.next:s.current
    if(!term) return stale()
    await tx.update(terms).set(q.action==='extend'?{end:q.end}:{extra:q.extra}).where(eq(terms.id,term.id))
    return term.id
  }
  if(q.action==='buy' && s.current && !s.current.months && s.current.end>=s.today)
    await tx.update(terms).set({end:shift(s.today,-1)}).where(eq(terms.id,s.current.id))
  const {tier,name,months,start,base,extra,paidEnd,end}=q
  await tx.insert(terms).values({id:q.id,communityId:id,tier,name,months,start,base,extra,paidEnd,end})
  return q.id
}
function orderView(row:Order,termEnd:string|null,today:string):PlanOrder {
  const {quote,state,received}=row
  const service=state==='pending'?'未办理':state==='closed'?'已关闭':(termEnd??quote.end)<today?'已结束':
    quote.start>today?'待生效':'生效中'
  return {quote,state,received,service,created:displayTime(row.createdAt.getTime())}
}

@Injectable()
export class SubscriptionService {
  constructor(private readonly db:FlowDatabase,private readonly accounts:OfficeAccount,private readonly opening:OpeningService) {}
  async configure(tx:Tx,adminId:string,input:PlanCatalog) {
    validateCatalog(input)
    await tx.select().from(openingSettings).where(eq(openingSettings.id,1)).for('update')
    const previous=await catalog(tx)
    if(input.version!==previous.version) return stale()
    const settings={...input,version:previous.version+1}
    await tx.insert(catalogs).values({version:settings.version,settings})
    await record(tx,{adminId},'plan.settings',{version:settings.version})
    return settings
  }
  async chair(id:string,input:PlanRequest,header?:string) {
    const memberId=await this.accounts.actor(header)
    return this.db.db.transaction(async tx=>{
      await lockOffice(tx,id)
      await requireChair(tx,id,memberId)
      if(input.command==='confirm' || input.action==='extend' || input.receipt || input.received!=null)
        return fail('PLAN_FORBIDDEN','仅平台可办理此操作',403)
      return this.run(tx,id,{memberId},input)
    })
  }
  async platform(tx:Tx,openingId:string,adminId:string,input:PlanRequest):Promise<Subscription> {
    const [row]=await tx.select().from(openings).where(eq(openings.id,openingId)).for('update')
    if(!row || !['active','awaiting_payment'].includes(row.state)) return stale()
    if(row.communityId) return this.run(tx,row.communityId,{adminId},input)
    const today=localDate(Date.now()),settings=await catalog(tx)
    const s={today,status:'待开通',trialAvailable:true,used:0}
    if(input.command==='view') return {...s,name:row.name,catalog:settings,alerts:[],orders:[],hasMore:false}
    if(!input.prefix || !['buy','trial'].includes(input.action??'')) return fail('PLAN_OPEN','请核对开户前缀及首次办理方式')
    const scope=openingId+input.prefix
    if(input.command==='preview') return {...s,name:row.name,catalog:settings,alerts:[],orders:[],hasMore:false,preview:price(scope,s,settings,input,true)}
    if(input.command!=='submit') return stale()
    const id=await this.opening.activate(tx,row,input.prefix,adminId)
    return this.run(tx,id,{adminId},input,scope)
  }
  private async run(tx:Tx,id:string,actor:Actor,input:PlanRequest,scope=id):Promise<Subscription> {
    const office=await lockOffice(tx,id)
    const admin='adminId' in actor
    const [group]=await tx.select({name:communities.name}).from(communities).where(eq(communities.id,id)).for('share')
    const settings=await catalog(tx)
    const s=await periods(tx,id)
    const [pending]=await tx.select().from(orders).where(pendingFor(id)).limit(1).for('update')
    const response=async (preview?:PlanQuote)=>{
      const fresh=await periods(tx,id)
      const [waiting]=await tx.select().from(orders).where(pendingFor(id)).limit(1).for('share')
      const list=await tx.select({order:orders,termEnd:terms.end}).from(orders).leftJoin(terms,eq(terms.id,orders.termId))
        .where(eq(orders.communityId,id)).orderBy(desc(orders.createdAt),desc(orders.id)).offset(input.offset).limit(input.limit+1).for('share')
      return {name:group.name,today:fresh.today,status:fresh.status,used:fresh.used,current:fresh.current,next:fresh.next,
        catalog:settings,alerts:reminders(fresh,fresh.grace),trialAvailable:fresh.trialAvailable && settings.trial && (admin || settings.self),
        orders:list.slice(0,input.limit).map(r=>orderView(r.order,r.termEnd,fresh.today)),hasMore:list.length>input.limit,
        pending:waiting?.quote,preview}
    }
    if(input.command==='view') return response()
    if(input.command==='preview') {
      if(pending) return stale()
      return response(price(scope,s,settings,input,admin))
    }
    if(!input.id) return stale()
    const [old]=await tx.select().from(orders).where(and(eq(orders.id,input.id),eq(orders.communityId,id))).for('update')
    if(input.command==='close') {
      if(old?.state==='closed') return response()
      if(!old || old.id!==pending?.id) return stale()
      await tx.update(orders).set({state:'closed',updatedAt:new Date()}).where(eq(orders.id,old.id))
      await record(tx,actor,'plan.close',{order:old.id},id)
      return response()
    }
    if(old && (input.command==='submit' || old.state!=='pending')) {
      if(old.state==='closed' || old.quote.fingerprint!==input.fingerprint ||
        (admin && (old.receipt!==(input.receipt??null) || old.received!==(input.received??0)))) return stale()
      return response()
    }
    if(input.command==='confirm' && (!admin || !old || old.id!==pending?.id) || pending && !old) return stale()
    const spec=old?{...input,action:old.quote.action,tier:old.quote.tier,months:old.quote.months,extra:old.quote.quantity}:input
    const q=price(scope,s,settings,spec,admin)
    if(q.fingerprint!==input.fingerprint || old && q.fingerprint!==old.quote.fingerprint) return stale()
    const free=q.action==='trial' || q.action==='extend'
    const activate=admin || free
    if(admin && !input.reason?.trim()) return fail('PLAN_REASON','请填写办理依据')
    if(admin && !free) {
      if(input.received!==q.total || !input.receipt) return fail('PLAN_AMOUNT','请核实实收金额与业务流水号',409)
      const [match]=await tx.select({id:orders.id}).from(orders).where(eq(orders.receipt,input.receipt)).for('share')
      if(match) return fail('PLAN_RECEIPT','该流水已办理，请勿重复登记',409)
    }
    const termId=activate?await apply(tx,id,q,s):null
    const state:Order['state']=free?'free':admin?'paid':'pending'
    const fields={state,termId,received:activate?q.total:null,receipt:admin && !free?input.receipt:null,updatedAt:new Date()}
    if(old) await tx.update(orders).set(fields).where(eq(orders.id,old.id))
    else await tx.insert(orders).values({id:q.id,communityId:id,accountId:office.accountId,quote:q,...fields})
    await record(tx,actor,'plan.'+state,{order:q.id,termId,action:q.action,reason:admin?input.reason?.trim():undefined,total:q.total},id)
    return response()
  }
}
