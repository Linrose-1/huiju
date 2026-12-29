import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { and,desc,eq,isNotNull,ne,sql } from 'drizzle-orm'
import { FlowDatabase,fail } from '../flow/common.js'
import { catalogs,orders,terms,vouchers } from '../database/schema/subscriptions.js'
import { openings,openingSettings } from '../database/schema/community-office.js'
import { communities } from '../database/schema/communities.js'
import { record,type Tx } from './common.js'
import { apply,collect,cover } from './collection.js'
import { WechatPay } from './wechat-pay.js'
import { SettlementWorker } from './settlement-worker.js'
import { executeLine,history,reviewAction,saveVoucher } from './settlement.js'
import { wechatIdentities } from '../database/schema/members.js'
import { deskToken,OfficeAccount,requireChair } from './account.js'
import { lockOffice } from './handover.js'
import { OpeningService } from './opening.js'
import { displayTime,localDate } from './board-period.js'
import { catalog,periods } from './subscription-state.js'
import { days,price,reminders,validateCatalog } from './subscription-pricing.js'
import type { PlanCatalog,PlanOrder,PlanQuote,PlanRequest,Subscription } from './subscription-dto.js'

const stale=()=>fail('PLAN_STALE','订单、日期或报价已变化，请刷新并重新核对，勿重复付款',409)
type Actor={adminId:string}|{memberId:string;mini:boolean}
type Order=typeof orders.$inferSelect
const pendingFor=(id:string)=>and(eq(orders.communityId,id),eq(orders.state,'pending'))

function orderView(row:Order,termEnd:string|null,today:string,admin:boolean,proof:boolean,phase:string|null,stopped:string|null):PlanOrder {
  const {quote,state,received}=row
  const service=row.issue?'未生效':phase==='void'||stopped?'已终止':phase==='held'?'取消审核中':state==='pending'?'未办理':state==='closed'?'已关闭':(termEnd??quote.end)<today?'已结束':
    quote.start>today?'待生效':'生效中'
  return {quote,state,received,service,channel:row.channel,proof,issue:row.issue??undefined,
    proofRevision:row.proofRevision??undefined,correction:row.correction??undefined,
    ...admin?{payer:row.payer??undefined,receipt:row.receipt??undefined}:{},created:displayTime(row.createdAt.getTime())}
}

@Injectable()
export class SubscriptionService {
  constructor(private readonly db:FlowDatabase,private readonly accounts:OfficeAccount,private readonly opening:OpeningService,
    private readonly pay:WechatPay,private readonly worker:SettlementWorker) {}
  async configure(tx:Tx,adminId:string,input:PlanCatalog) {
    validateCatalog(input)
    await tx.select().from(openingSettings).where(eq(openingSettings.id,1)).for('update')
    const previous=await catalog(tx)
    if(input.version!==previous.version) return stale()
    const billing=input.billing??previous.billing
    if(Array.isArray(billing) || billing.bank && !billing.account.trim()) return fail('BANK_ACCOUNT','启用对公转账前请填写收款户名、开户行及账号')
    if(billing.wechat && !previous.billing.wechat) this.pay.ready()
    const settings={...input,billing,version:previous.version+1}
    await tx.insert(catalogs).values({version:settings.version,settings})
    await record(tx,{adminId},'plan.settings',{version:settings.version})
    return settings
  }
  async chair(id:string,input:PlanRequest,header?:string) {
    const memberId=await this.accounts.actor(header)
    const mini=!deskToken(header)
    if(id.startsWith('opening-')) {
      if(!mini || !/^opening-[0-9a-f-]{36}$/.test(id)) return stale()
      return this.checkout(id.slice(8),memberId,input)
    }
    if(input.command==='query' && input.id) {
      await this.db.db.transaction(async tx=>{
        await requireChair(tx,id,memberId,false,true)
        const [order]=await tx.select().from(orders).where(and(eq(orders.id,input.id!),eq(orders.communityId,id)))
        if(!order || order.channel!=='wechat') return stale()
      })
      await this.worker.query(input.id)
    }
    return this.db.db.transaction(async tx=>{
      await lockOffice(tx,id,true)
      await requireChair(tx,id,memberId,false,true)
      if(input.command==='confirm' || input.action==='extend' || input.receipt || input.received!=null)
        return fail('PLAN_FORBIDDEN','仅平台可办理此操作',403)
      return this.run(tx,id,{memberId,mini},input)
    })
  }
  private async checkout(key:string,memberId:string,input:PlanRequest):Promise<Subscription> {
    const fetchOpening=async(tx:Tx)=>{
      const [row]=await tx.select().from(openings).where(and(eq(openings.id,key),eq(openings.applicantId,memberId),
        eq(openings.channel,'self'))).for('update')
      if(!row || !['active','awaiting_payment'].includes(row.state)) return fail('OPENING_OWNER','仅申请人可办理已通过的开户申请',403)
      return row
    }
    if(input.command==='query' && input.id) {
      await this.db.db.transaction(async tx=>{
        const row=await fetchOpening(tx)
        if(!row.communityId || row.state==='active') return
        const [order]=await tx.select().from(orders).where(and(eq(orders.communityId,row.communityId),eq(orders.id,input.id!)))
        if(!order || order.channel!=='wechat') return stale()
        return order.id
      }).then(order=>order?this.worker.query(order):undefined)
    }
    return this.db.db.transaction(async tx=>{
      const row=await fetchOpening(tx)
      if(row.state==='active') return {name:row.name,status:'已开通',today:localDate(Date.now()),alerts:['已开通，请进入社群管理。'],
        trialAvailable:false,orders:[],hasMore:false,used:0,catalog:await catalog(tx)}
      if(!['view','preview','submit','proof','pay','query','close'].includes(input.command) ||
        input.action && input.action!=='buy' || input.receipt || input.received!=null) return stale()
      if(row.communityId) {
        const result=await this.run(tx,row.communityId,{memberId,mini:true},input)
        return {...result,owner:false,trialAvailable:false}
      }
      const settings=await catalog(tx)
      const s={today:localDate(Date.now()),status:'待开通',used:0,trialAvailable:false}
      const view={...s,name:row.name,catalog:settings,alerts:[],orders:[],hasMore:false}
      if(input.command==='view') return view
      if(!input.prefix || input.action!=='buy') return fail('OPENING_PREFIX','请填写名称前两个字的拼音首字母')
      const scope=key+input.prefix
      if(input.command==='preview') return {...view,preview:price(scope,s,settings,input,false)}
      if(input.command!=='submit') return stale()
      const id=await this.opening.activate(tx,row,input.prefix)
      return this.run(tx,id,{memberId,mini:true},input,scope)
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
    const office=await lockOffice(tx,id,true)
    const admin='adminId' in actor
    const [group]=await tx.select({name:communities.name}).from(communities).where(eq(communities.id,id)).for('share')
    const settings=await catalog(tx)
    const s=await periods(tx,id)
    const policy=settings.billing,owner=!admin && office.ownerId===actor.memberId
    const extras:Partial<Subscription>={}
    const [pending]=await tx.select().from(orders).where(pendingFor(id)).limit(1).for('update')
    const response=async (preview?:PlanQuote)=>{
      const fresh=await periods(tx,id)
      const [waiting]=await tx.select().from(orders).where(pendingFor(id)).limit(1).for('share')
      const list=await tx.select({order:orders,termEnd:terms.end,phase:terms.phase,stopped:terms.stopped,voucher:vouchers.id}).from(orders).leftJoin(terms,eq(terms.id,orders.termId)).leftJoin(vouchers,
        and(eq(vouchers.communityId,orders.communityId),eq(vouchers.id,sql`coalesce(${orders.proofRevision},${orders.id})`)))
        .where(eq(orders.communityId,id)).orderBy(desc(orders.createdAt),desc(orders.id)).offset(input.offset).limit(input.limit+1).for('share')
      const archiveNotice=fresh.recovery==='approved'?'恢复审核已通过，请重新购买套餐。':
        fresh.recovery==='waiting'?'恢复申请正在审核，通过前请勿付款。':'已归档，需由社群负责人申请恢复，审核通过后再购买套餐。'
      const alerts=fresh.until?[fresh.cause+' · '+(fresh.status==='已归档'?archiveNotice:'可自助恢复至 '+fresh.until)]:reminders(fresh,fresh.grace)
      if(fresh.until && owner && fresh.status==='保留期' && days(fresh.today,fresh.until)<=31)
        alerts.push('保留期含今天剩 '+days(fresh.today,fresh.until)+' 天，请及时重新开通或导出。')
      if(fresh.paused && !alerts.some(a=>a.includes('退订审核中'))) alerts.push('退订审核中，暂停新增在册、发活动和帖子、续费与增购。')
      if(fresh.waiting?.kind==='future') alerts.push('下期取消审核中，暂不生效。')
      const archived=!admin && fresh.status==='已归档' && fresh.recovery!=='approved'
      const [version]=waiting?.channel==='bank'?await tx.select().from(catalogs).where(eq(catalogs.version,waiting.quote.version)):[]
      const bankAccount=version?.settings.billing?.account
      const records=await history(tx,id,admin,input,archived)
      return {...extras,...records,owner,bankAccount,recovery:fresh.recovery,until:fresh.until,pendingChannel:waiting?.channel,name:group.name,today:fresh.today,status:fresh.status,used:fresh.used,current:fresh.current,next:fresh.next,
        catalog:settings,alerts,trialAvailable:fresh.trialAvailable && settings.trial && (admin || settings.self),
        orders:archived?[]:list.slice(0,input.limit).map(r=>orderView(r.order,r.termEnd,fresh.today,admin,!!r.voucher,r.phase,r.stopped)),
        hasMore:(!archived && list.length>input.limit)||records.moreReviews,
        pending:waiting?.quote,preview}
    }
    const command=input.command
    if(command==='view'||command==='query') return response()
    const [old]=input.id?await tx.select().from(orders).where(and(eq(orders.id,input.id),eq(orders.communityId,id))).for('update'):[]
    if(old?.channel==='bank' && ['proof','returnProof','reconcile','confirm','voucher'].includes(command)
      && (input.proofRevision??null)!==old.proofRevision) return stale()
    if(command==='voucher') {
      if(!admin || !input.id) return fail('PROOF_DENIED','无权查阅凭证',403)
      const [v]=await tx.select().from(vouchers).where(and(eq(vouchers.communityId,id),eq(vouchers.id,old?.proofRevision??input.id)))
      if(!v) return stale()
      extras.image=v.image
      return response()
    }
    if(['settle','failed','alternative','verify','retry'].includes(command)) {
      if(!admin) return fail('PLAN_FORBIDDEN','仅平台可以核销退款',403)
      await executeLine(tx,id,actor.adminId,input)
      return response()
    }
    if(['restore','request','withdraw','approve','deny','refundPreview','supplement','returnPayment'].includes(command)) {
      extras.refund=await reviewAction(tx,id,actor,owner,input,s,policy,old)
      return response()
    }
    if(command==='returnProof') {
      if(!admin) return fail('PROOF_DENIED','仅平台可退回转账凭证',403)
      const reason=input.reason?.trim()
      if(old?.channel!=='bank'||!old.payer||old.receipt||!reason||!['pending','closed'].includes(old.state)) return stale()
      // Retain the immutable previous image. The next submission must use this new revision.
      const proofRevision=randomUUID()
      await tx.update(orders).set({payer:null,correction:reason,proofRevision,updatedAt:new Date()}).where(eq(orders.id,old.id))
      await record(tx,actor,'plan.proof.return',{order:old.id,previous:old.proofRevision??old.id,payer:old.payer,proofRevision,reason},id)
      return response()
    }
    if(command==='proof') {
      if(admin || old?.channel!=='bank'||!input.payer?.trim()||old.receipt||old.payer||!['pending','closed'].includes(old.state)) return stale()
      const voucher=old.proofRevision??old.id
      await saveVoucher(tx,id,voucher,input.proof)
      await tx.update(orders).set({payer:input.payer.trim(),correction:null,updatedAt:new Date()}).where(eq(orders.id,old.id))
      await record(tx,actor,'plan.proof',{order:old.id,voucher},id)
      return response()
    }
    if(command==='cover') {
      if(!admin || !old || !policy.manual) return fail('PLAN_FORBIDDEN','请由平台开启人工办理后核对补款',403)
      await cover(tx,old,actor.adminId,input)
      return response()
    }
    if(command==='reconcile' && admin && old?.channel==='wechat' && old.issue && old.receipt && old.received && old.payer && input.reason?.trim()) {
      await collect(tx,old,old.receipt,old.received,old.payer,actor.adminId,input.reason)
      return response()
    }
    if(command==='reconcile'||command==='confirm' && old?.channel==='bank') {
      if(!admin || !old || old.channel==='wechat' || old.state==='free' ||
        !input.reason?.trim() || !input.receipt || !input.received || !input.payer?.trim() || (old.payer && old.payer!==input.payer.trim())) return stale()
      if(old.channel==='bank' && !old.payer) {
        if(old.state!=='closed' || !input.proof) return stale()
        const voucher=old.proofRevision??old.id
        await saveVoucher(tx,id,voucher,input.proof)
        await tx.update(orders).set({correction:null}).where(eq(orders.id,old.id))
        await record(tx,actor,'plan.proof.late',{order:old.id,voucher,reason:input.reason},id)
      }
      await collect(tx,old,input.receipt,input.received,input.payer.trim(),actor.adminId,input.reason)
      return response()
    }
    if(s.status==='已归档' && s.recovery==='approved') s.status='保留期'
    if(command!=='close' && (s.status==='已归档' || s.paused ||
      s.waiting?.kind==='future' && (old?.quote.action??input.action)!=='add' ||
      s.until && (old?.quote.action??input.action)!=='buy')) return fail('PLAN_SUSPENDED','请先完成审核或重新开通',409)
    if(command==='preview' || command==='submit' && !old) {
      const [unresolved]=await tx.select({id:orders.id}).from(orders).where(and(eq(orders.communityId,id),isNotNull(orders.issue),ne(orders.issue,'已转退款'))).limit(1)
      if(unresolved) return fail('PLAN_UNRESOLVED','有已收款未生效的订单，请先核对处理，勿重复付款',409)
    }
    if(command==='pay') {
      if(admin || !actor.mini || !policy.wechat || old?.channel!=='wechat'||old.state!=='pending') return stale()
      const q=old.quote
      if(!old.payer) {
        const current=price(id,s,settings,{...input,action:q.action,tier:q.tier,months:q.months,extra:q.quantity},false)
        // Initial checkout is quoted against the approved application before it has a billing scope.
        if(q.action==='buy' ? current.version!==q.version || current.start!==q.start || current.end!==q.end || current.total!==q.total :
          current.fingerprint!==q.fingerprint) return stale()
      }
      const [identity]=await tx.select().from(wechatIdentities).where(and(eq(wechatIdentities.memberId,actor.memberId),
        eq(wechatIdentities.appId,this.pay.appId??''))).for('share')
      if(!identity || old.payer && old.payer!==identity.openId) return fail('PAYMENT_PAYER','请使用下单微信账号支付',403)
      extras.payment=await this.pay.prepay(old.id,old.quote.total,identity.openId)
      await tx.update(orders).set({payer:identity.openId,poll:sql`UTC_TIMESTAMP(3)`}).where(eq(orders.id,old.id))
      return response()
    }
    if(input.command==='preview') {
      if(pending) return stale()
      return response(price(scope,s,settings,input,admin))
    }
    if(!input.id) return stale()
    if(input.command==='close') {
      if(old?.state==='closed') return response()
      if(!old || old.id!==pending?.id || (!admin && old.channel!=='wechat' && old.payer)) return stale()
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
    const channel=old?.channel??input.channel??'manual'
    const selfTrial=input.action==='trial' && !admin
    if(!old && !selfTrial && (!policy[channel] || (admin && channel!=='manual') || (channel==='wechat' && (admin || !actor.mini)) ||
      ((input.action==='trial'||input.action==='extend') && channel!=='manual'))) return fail('PLAN_CHANNEL','此办理渠道未开放',409)
    if(old && channel!=='manual') return stale()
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
    const fields={state,termId,channel,payer:admin?input.payer?.trim()||null:null,received:activate?q.total:null,receipt:admin && !free?input.receipt:null,updatedAt:new Date()}
    if(old) await tx.update(orders).set(fields).where(eq(orders.id,old.id))
    else await tx.insert(orders).values({id:q.id,communityId:id,accountId:office.accountId,quote:q,...fields})
    await record(tx,actor,'plan.'+state,{order:q.id,termId,action:q.action,reason:admin?input.reason?.trim():undefined,total:q.total},id)
    return response()
  }
}
