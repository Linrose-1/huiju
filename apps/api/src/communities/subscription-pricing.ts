import { createHash,randomUUID } from 'node:crypto'
import { fail } from '../flow/common.js'
import { day } from './board-period.js'
import type { PlanCatalog, PlanQuote, PlanRequest, PlanTerm } from './subscription-dto.js'

export const defaults=():PlanCatalog=>({
  version:0,trial:false,self:false,days:30,trialTier:0,seats:0,grace:7,
  tiers:['一档','二档','三档'].map(name=>({name,base:0,prices:[1,3,12].map(()=>({price:0,unit:0,discount:0}))})),
})
export function validateCatalog(c:PlanCatalog) {
  if(c.self && !c.trial || c.trial && !c.seats) fail('PLAN_TRIAL','请先开启试用并配置试用名额')
  const names=new Set<string>(),sizes=new Set<number>()
  for(const t of c.tiers) {
    if(Array.isArray(t) || !t?.name || t.prices.some(p=>!p || Array.isArray(p))) fail('PLAN_FORMAT','请核对套餐内容')
    t.name=t.name.trim()
    if(names.has(t.name) || t.base && sizes.has(t.base)) fail('PLAN_REPEAT','档位名称和已配置的基础人数不能重复')
    names.add(t.name);sizes.add(t.base)
    for(const p of t.prices) if(p.discount && p.discount>=p.price || p.price && !t.base)
      fail('PLAN_PRICE','请先配置基础人数，优惠金额应小于套餐价格')
  }
}
const ms=(s:string)=>Date.parse(s+'T00:00:00Z')
const iso=(n:number)=>new Date(n).toISOString().slice(0,10)
export const shift=(s:string,n:number)=>iso(ms(s)+n*day)
export const days=(a:string,b:string)=>Math.round((ms(b)-ms(a))/day)+1
export function lastDay(start:string,months:number) {
  const date=new Date(ms(start))
  const y=date.getUTCFullYear(),m=date.getUTCMonth()+months
  return iso(Math.min(Date.UTC(y,m,date.getUTCDate()-1),Date.UTC(y,m+1,0)))
}
export const capacity=(term:PlanTerm)=>term.base+term.extra
export type Periods={today:string;current?:PlanTerm;next?:PlanTerm;used:number;status:string;trialAvailable:boolean}
const conflict=(msg:string)=>fail('PLAN_CHANGED',msg,409)
export function price(scope:string,s:Periods,c:PlanCatalog,input:PlanRequest,platform:boolean):PlanQuote {
  const {today,current,next,used}=s
  const {action}=input
  if(!action) return fail('PLAN_ACTION','请选择办理事项')
  const id=input.id??randomUUID()
  let tier=input.tier??0,months=input.months??1,quantity=input.extra??0
  let start=today,end:string,paidEnd:string|null=null,base:number,extra=quantity,gift=0,unit=0,amount=0,discount=0
  let name:string,duration=0,billed=0
  const active=current && current.end>=today && s.status!=='保留期' && s.status!=='已归档'
  if(action==='trial' || action==='extend') {
    months=quantity=extra=0
    if(action==='trial') {
      if(!s.trialAvailable || !c.trial || !platform && !c.self) return conflict('当前无法开通试用')
      tier=c.trialTier;name=c.tiers[tier]!.name;base=c.seats
      end=shift(today,c.days-1)
    } else {
      if(!platform || !active || current.months || !input.days || !input.reason?.trim()) return conflict('请选择有效试用并填写延期天数和原因')
      tier=current.tier;name=current.name;base=current.base
      start=shift(current.end,1);end=shift(start,input.days-1)
    }
    gift=days(start,end)
  } else if(action==='add' || action==='next') {
    const target=action==='next'?next:current
    if(!target?.months || !active || !quantity) return conflict('请在付费服务期内选择有效的增购人数和周期')
    tier=target.tier;months=target.months;name=target.name;base=target.base
    start=action==='next'?target.start:today;end=target.end;paidEnd=end
    extra=target.extra+quantity;duration=days(target.start,target.end);billed=days(start,end)
    if(extra>10000000) return conflict('增购人数过多')
  } else {
    if(action==='renew') {
      if(!current?.months || next || s.status==='保留期') return conflict('当前不能重复续费，请核对下期服务')
      start=shift(current.end,1)
    } else {
      if(current?.months && s.status!=='保留期') return conflict('已有付费服务，请选择续费')
      if(active && !current.months) gift=days(today,current.end)
    }
    const plan=c.tiers[tier]!,rate=plan.prices[[1,3,12].indexOf(months)]!
    if(!plan.base || !rate.price) return conflict('此档位或周期暂未定价，请联系平台')
    base=plan.base;name=plan.name;amount=rate.price;discount=rate.discount
    paidEnd=lastDay(start,months);end=shift(paidEnd,gift)
    duration=billed=days(start,end)
  }
  if(used>base+extra && action!=='add' && action!=='next' && action!=='extend')
    return fail('PLAN_DEFICIT','额度不足，还差 '+(used-base-extra)+' 个名额，请增加额度或调整在册人数',409)
  if(months) unit=c.tiers[tier]!.prices[[1,3,12].indexOf(months)]!.unit
  if(quantity && !unit) return conflict('该周期尚未设置增购单价')
  // Round once at the order level. Never round a daily price before multiplying.
  const seatsFee=quantity?Number((BigInt(unit)*BigInt(quantity)*BigInt(billed)*2n+BigInt(duration))/(BigInt(duration)*2n)):0
  const total=amount-discount+seatsFee
  if(total>2000000000) return conflict('订单金额过大，请联系平台')
  const data={id,action,tier,months,name,start,end,paidEnd,base,extra,quantity,price:amount,discount,unit,seatsFee,total,gift,duration,billed,version:c.version}
  const fingerprint=createHash('sha256').update(JSON.stringify([scope,current?.id,next?.id,data])).digest('hex')
  return {...data,fingerprint}
}

// 管理首页沿用服务时点和续费策略。已续下期时，本期结束不代表服务中断。
export function serviceDeadline(s:Periods & {until?:string;grace:number}) {
  const {status,current,until}=s
  if (status==='保留期' && until) return {label:'保留至',value:until}
  if (!current || until || status==='已归档') return
  if (status==='续费宽限') return {label:'宽限至',value:shift(current.end,s.grace)}
  if (!s.next && current.end>=s.today && days(s.today,current.end)<=31) {
    return {label:current.months?'到期日':'试用至',value:current.end}
  }
}

export function reminders(s:Periods & {until?:string;paused?:boolean},grace:number,owner=false) {
  const {today,current:t,next,used,status}=s
  const alerts:string[]=[]
  if(!t) return alerts
  if(status==='保留期') {
    const left=s.until?days(today,s.until)-1:Infinity
    if(owner && left<=30) return [(left<=1?'即将归档':left<=7?'一周内归档':'一个月内归档')+'，请在 '+s.until+' 前重新开通或导出']
    return ['服务已结束，请重新开通。']
  }
  if(s.paused) alerts.push('退订审核中，暂停新增业务')
  const left=capacity(t)-used
  if(left<0) alerts.push('已超额 '+(-left)+' 人，暂停新增在册，现有会员不受影响。'+
    (days(t.start,today)<=7?'超额处理期至 '+shift(t.start,6):'超额处理期已结束，请尽快补足名额。'))
  else if(!left || used*10>=capacity(t)*9) alerts.push((left?'名额使用已达 90%':'在册名额已满')+'，剩余 '+left+' 人')
  if(next && used>capacity(next)) alerts.push('下期还差 '+(used-capacity(next))+' 个名额，本期可用名额不变')
  if(status==='续费宽限') alerts.push('续费宽限至 '+shift(t.end,grace)+'，请先续费，不能单独增购。')
  else if(!next && days(today,t.end)<=31) {
    const leftDays=days(today,t.end)
    const stage=leftDays<=2?'即将到期':leftDays<=8?'一周内到期':'一个月内到期'
    alerts.push((t.months?'付费服务':'试用')+stage+'，至 '+t.end+'，含今天剩 '+leftDays+' 天')
  }
  return alerts
}
