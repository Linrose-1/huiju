import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { OfficeError } from '../src/services/office'
import { useOfficePlan } from '../src/modules/communities/use-office-plan'
import { canUpload, orderStatus, planOptions, quotaLabel, refundImpact, refundOptions, refundSource, termLabel,
  type Plan, type Order, type Quote } from '../src/modules/communities/office-plan'

const api=vi.hoisted(()=>({subscription:vi.fn(),confirm:vi.fn()}))
vi.mock('element-plus',()=>({ElMessageBox:{confirm:api.confirm}}))
vi.mock('../src/services/admin',()=>({}))
vi.mock('../src/services/office',async read=>({...await read<typeof import('../src/services/office')>(),officeApi:()=>api}))

const today='2026-12-29'
const current={id:'now',name:'基础版',tier:0,base:20,extra:3,start:'2026-12-10',end:'2027-01-09',months:1,paidEnd:'2027-01-09'}
const next={...current,id:'next',start:'2027-01-10',end:'2027-02-09',paidEnd:'2027-02-09'}
const base:Plan={today,name:'同创',owner:true,status:'生效中',current,used:14,orders:[],trialAvailable:false,alerts:[],hasMore:false,
  catalog:{version:1,tiers:[],trial:false,self:false,trialTier:0,seats:20,days:30,grace:7}}
const quote:Quote={...current,action:'buy',version:1,fingerprint:'f',gift:0,price:1000,discount:0,unit:500,
  seatsFee:1500,total:2500,quantity:3,duration:31,billed:31}
const order:Order={channel:'bank',quote,state:'pending',received:null,created:today,service:'未办理'}
const review={id:'r',kind:'whole',requested:today,state:'waiting',reason:'申请',lines:[],total:0,returned:0}
const who={group:'g',actor:'owner',token:'t',name:base.name}
const deny=vi.fn()

describe('office subscription availability',()=>{
  it('labels the original purchase by order ID and never guesses when it is on another page',()=>{
    expect(refundSource([order],quote.id)).toBe('购买套餐 · 基础版 月付')
    expect(refundSource([order],'older')).toBe('原订单')
  })
  it('separates buying, trial, renewal, next-period seats and recovery',()=>{
    expect(planOptions({...base,current:undefined})).toEqual(['buy'])
    expect(planOptions({...base,current:undefined,trialAvailable:true})).toEqual(['trial','buy'])
    expect(planOptions({...base,current:{...current,months:0},status:'试用中'})).toEqual(['buy'])
    expect(planOptions(base)).toEqual(['renew','add'])
    expect(planOptions({...base,next})).toEqual(['add','next'])
    expect(planOptions({...base,status:'续费宽限'})).toEqual(['renew'])
    expect(planOptions({...base,status:'保留期',until:today})).toEqual(['buy'])
    expect(planOptions({...base,status:'已归档'})).toEqual([])
    expect(planOptions({...base,status:'已归档',recovery:'approved'})).toEqual(['buy'])
    expect(termLabel({...base,status:'保留期',until:today})).toBe('上期')
    expect(quotaLabel(current,26)).toBe('超出 3 人')
  })
  it('blocks duplicate requests and respects the effective date of a pending withdrawal',()=>{
    expect(planOptions({...base,pending:quote})).toEqual([])
    expect(planOptions({...base,orders:[{...order,issue:'付款待核对'}]})).toEqual([])
    expect(planOptions({...base,orders:[{...order,issue:'已转退款'}]})).toEqual(['renew','add'])
    expect(planOptions({...base,reviews:[review]})).toEqual(['renew','add'])
    expect(planOptions({...base,reviews:[{...review,requested:'2026-12-28'}]})).toEqual([])
    expect(planOptions({...base,reviews:[{...review,kind:'future'}]})).toEqual(['add'])
  })
  it('allows only owners to manage withdrawal, supplements and restoration',()=>{
    expect(refundOptions({...base,next})).toMatchObject({whole:true,future:true,restore:false})
    expect(refundOptions({...base,owner:false,next})).toMatchObject({whole:false,future:false,restore:false})
    expect(refundOptions({...base,status:'已归档',until:today})).toMatchObject({whole:false,restore:true})
    expect(refundOptions({...base,status:'已归档',recovery:'approved'}).restore).toBe(false)
    expect(refundOptions({...base,reviews:[review]})).toMatchObject({supplement:review,withdraw:review,whole:false})
    expect(refundOptions({...base,owner:false,reviews:[review]}).withdraw).toBeUndefined()
    expect(refundOptions({...base,reviews:[{...review,kind:'future'}]}).supplement).toBeUndefined()
    expect(refundImpact('future')).not.toContain('停止')
  })
  it('distinguishes bank proof, corrections, late transfers, manual and WeChat orders',()=>{
    expect(orderStatus(order)).toContain('待提交')
    expect(orderStatus({...order,correction:'须清晰'})).toContain('补正')
    expect(orderStatus({...order,proof:true})).toContain('待核款')
    expect(orderStatus({...order,channel:'wechat'})).toContain('微信')
    expect(orderStatus({...order,channel:'manual'})).toContain('平台办理')
    expect(canUpload({...order,state:'closed'})).toBe(true)
    expect(orderStatus({...order,state:'closed'})).toContain('可补交凭证')
    expect(orderStatus({...order,state:'closed',proof:true})).toBe('已关闭 · 待核款')
    expect(orderStatus({...order,state:'closed',channel:'manual'})).toBe('已关闭')
    for(const changed of [{channel:'wechat'},{state:'paid' as const},{proof:true},{issue:'已转退款'}]) {
      expect(canUpload({...order,...changed})).toBe(false)
    }
  })
})

describe('plan request guard',()=>{
  let scope:EffectScope
  beforeEach(()=>{scope=effectScope();vi.resetAllMocks()})
  afterEach(()=>scope.stop())
  const setup=()=>scope.run(()=>useOfficePlan(who,deny))!
  it('keeps the current order and review while paging older records, recovers after failure',async()=>{
    const first={...base,pending:quote,orders:[order],reviews:[review],hasMore:true}
    api.subscription.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(base)
    const desk=setup()
    await desk.refresh()
    await desk.flip(2)
    expect(desk.records.value).toBe(first)
    expect(desk.historyError.value).toBeTruthy()
    await desk.retry()
    expect(api.subscription).toHaveBeenLastCalledWith('g',{command:'view',offset:10,limit:10})
    expect(desk.data.value).toBe(first)
    expect(desk.records.value).toBe(base)
    expect(desk.historyError.value).toBe('')
  })
  it('does not commit without confirmation, on cancel or after leaving the community',async()=>{
    const desk=setup()
    const close={command:'close',id:'a'} as const
    await desk.send(close)
    api.confirm.mockRejectedValueOnce('cancel')
    await desk.send(close,'关闭')
    api.confirm.mockResolvedValueOnce('ok')
    const promise=desk.send(close,'关闭')
    scope.stop()
    await promise
    expect(api.subscription).not.toHaveBeenCalled()
  })
  it('suppresses double submission and requires an explicit read after an uncertain outcome',async()=>{
    const desk=setup()
    api.confirm.mockResolvedValue('ok')
    api.subscription.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(base)
    const send=()=>desk.send({command:'submit',id:'order'},'办理')
    await Promise.all([send(),send()])
    await send()
    expect(api.subscription).toHaveBeenCalledTimes(1)
    expect(desk.uncertain.value).toBe(true)
    await desk.refresh()
    expect(desk.uncertain.value).toBe(false)
    expect(desk.page.value).toBe(1)
  })
  it.each([401,403])('removes visible records if service access fails with %s',async status=>{
    const desk=setup()
    api.subscription.mockResolvedValueOnce(base).mockRejectedValueOnce(new OfficeError(status,'已撤权'))
    await desk.refresh()
    await desk.flip(2)
    expect(deny).toHaveBeenCalledWith(status)
    expect(desk.records.value).toBeUndefined()
    expect(desk.data.value).toBeUndefined()
  })
})
