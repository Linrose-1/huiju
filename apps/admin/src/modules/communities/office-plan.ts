import type { OfficeTypes } from '../../services/office'

export type Plan=OfficeTypes['Subscription']
export type Order=OfficeTypes['PlanOrder']
export type Quote=OfficeTypes['PlanQuote']
export type Refund=OfficeTypes['RefundPreview']
type Input=OfficeTypes['PlanRequest']
export type PlanScope={group:string;token:string;actor:string;name:string}
export type Booking=Exclude<Quote['action'],'extend'>
export type Request=Omit<Input,'offset'|'limit'|'command'> & {
  command:'view'|'preview'|'submit'|'close'|'proof'|'refundPreview'|'request'|'supplement'|'restore'|'withdraw'
}
export type PlanSend=(body:Request,confirmation?:string)=>Promise<Plan|undefined>
export const actionLabel:Record<Quote['action'],string>={
  buy:'购买套餐',renew:'续费或升降级',add:'本期增购',next:'下期补购',trial:'开通试用',extend:'试用延期',
}
const channels:Record<string,string>={bank:'对公转账',manual:'人工开通',wechat:'微信支付'}
const kinds:Record<string,string>={future:'取消下期',whole:'整体退订',restore:'归档恢复',unapplied:'异常收款退回'}
const states:Record<string,string>={
  waiting:'待审核',approved:'已通过',denied:'未通过',withdrawn:'已撤回',processing:'渠道处理中',failed:'退款失败',
  done:'已退款',zero:'无需退款',due:'待退款',cancelled:'已取消',pending:'待处理',paid:'已收款',free:'免费',closed:'已关闭',
}
export const channelLabel=(key?:string)=>channels[key??'']??'待核对'
export const reviewLabel=(key:string)=>kinds[key]??'服务申请'
export const stateLabel=(key:string)=>states[key]??'待核对'
export const money=(cents:number)=>'¥ '+(cents/100).toFixed(2)
export const cycle=(months:number)=>months===12?'年付':months===3?'季付':months===1?'月付':'试用'
export function refundSource(orders:Order[],id:string) {
  const quote=orders.find(o=>o.quote.id===id)?.quote
  return quote?actionLabel[quote.action]+' · '+quote.name+' '+cycle(quote.months):'原订单'
}
export const waiting=(data:Plan)=>data.reviews?.find(r=>r.state==='waiting')
export const pendingOrder=(data:Plan)=>data.orders.find(o=>o.quote.id===data.pending?.id)
export function orderStatus(order:Order) {
  if (order.issue) return order.issue==='已转退款'?'已转退款':'到账待核对'
  if (order.state==='closed') {
    if (order.proof) return '已关闭 · 待核款'
    return canUpload(order)?'已关闭 · 可补交凭证':'已关闭'
  }
  if (order.state!=='pending') return stateLabel(order.state)
  if (order.channel==='wechat') return '待确认微信支付'
  if (order.channel==='bank') return order.proof?'凭证已交 · 待核款':order.correction?'待补正凭证':'待提交转账凭证'
  return '待平台办理'
}
export function canUpload(order:Order) {
  return order.channel==='bank' && !order.proof && !order.issue && (order.state==='pending' || order.state==='closed')
}
export function planOptions(data:Plan):Booking[] {
  if (data.pending || data.orders.some(o=>o.issue && o.issue!=='已转退款')) return []
  const review=waiting(data)
  if (data.status==='已归档') return data.recovery==='approved'?['buy']:[]
  if (review?.kind==='whole' && review.requested<data.today) return []
  const current=data.current
  if (review?.kind==='future') return current?.months && current.end>=data.today && !data.until?['add']:[]
  const options:Booking[]=[]
  if (data.trialAvailable) options.push('trial')
  if (!current || data.until || !current.months) options.push('buy')
  else {
    if (!data.next) options.push('renew')
    if (data.status!=='续费宽限') {
      options.push('add')
      if (data.next) options.push('next')
    }
  }
  return options
}
export function refundOptions(data:Plan) {
  const review=waiting(data)
  const eligible=!!data.owner && !review && !!data.current?.months && !data.until && data.status!=='已归档'
  return {whole:eligible,future:eligible && !!data.next,
    restore:!!data.owner && !review && data.status==='已归档' && data.recovery!=='approved',
    withdraw:data.owner?review:undefined,supplement:data.owner && review?.kind==='whole'?review:undefined}
}
export function quotaLabel(term:OfficeTypes['PlanTerm'],used:number) {
  const remaining=term.base+term.extra-used
  return remaining<0?'超出 '+(-remaining)+' 人':'剩余 '+remaining+' 人'
}
export const termLabel=(data:Plan)=>data.status==='已归档'||data.until?'上期':data.status==='续费宽限'?'到期套餐':'本期'
export function refundImpact(kind:string) {
  if (kind==='future') return '仅取消下期服务，本期继续使用。审核期间下期不会生效。'
  return '申请当天计为已使用。审核跨天后暂停新增业务，整体退订获批即停止本群服务，含已续的下期。'
}
export function resultMessage(command:Request['command'],result:Plan) {
  switch(command) {
    case 'submit': return result.pending?'已提交办理申请，请按订单提示继续。':'办理成功，请核对服务期限和名额。'
    case 'close': return '未收款订单已关闭。如已转账，请按原单补交凭证或联系平台。'
    case 'proof': return '凭证已提交，请等待平台核款，勿重复转账。'
    case 'withdraw': return '申请已撤回，请核对服务状态。'
    case 'supplement': return '新增到账明细已补充，请等待平台核对。'
    case 'restore': return '已申请恢复，请等待审核通过后再办理套餐。'
    case 'request': return waiting(result)?'申请已提交，等待审核。':'申请已处理，实际退款进度请查看退订记录。'
    default: return ''
  }
}
