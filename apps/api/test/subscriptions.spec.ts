import { describe,it,expect } from 'vitest'
import { lifecycle } from '../src/communities/subscription-state.js'
import { defaults,lastDay,price,reminders,serviceDeadline,validateCatalog,type Periods } from '../src/communities/subscription-pricing.js'
import type { PlanRequest, PlanTerm } from '../src/communities/subscription-dto.js'
describe('社群管理的服务限制与账单日期一致', () => {
  const paid = { months: 1, end: '2026-04-30', paidEnd: '2026-04-30', stopped: null, keep: null }
  const policy = async () => ({ grace: 7, retention: 3 })
  it('不把未订阅、服务中、赠送期和宽限期误判成只读', async () => {
    for (const row of [undefined, paid, { ...paid, paidEnd: '2026-04-15' }]) {
      expect((await lifecycle(row, '2026-04-30', policy)).restriction).toBeUndefined()
    }
    expect(await lifecycle(paid, '2026-05-07', policy)).toMatchObject({ status: '续费宽限', restriction: undefined })
  })
  it('使用阶段开始时的政策，保留期最后一天仍可恢复，次日归档', async () => {
    const history = async (day: string) => ({ grace: day === '2026-05-01' ? 7 : 2, retention: day === '2026-05-08' ? 3 : 90 })
    const last = { status: '保留期', until: '2026-05-10', cause: '宽限结束' }
    for (const day of ['2026-05-08', '2026-05-10']) {
      expect((await lifecycle(paid, day, history)).restriction).toEqual(last)
    }
    expect((await lifecycle(paid, '2026-05-11', history)).restriction).toEqual({ ...last, status: '已归档' })
  })
  it('试用结束次日起保留，已退订按当日和原定期限算', async () => {
    expect((await lifecycle({ ...paid, months: 0, paidEnd: null }, '2026-05-01', policy)).restriction)
      .toEqual({ status: '保留期', until: '2026-05-03', cause: '试用结束' })
    expect((await lifecycle({ ...paid, stopped: '2026-04-15', keep: 2 }, '2026-04-15', policy)).restriction)
      .toEqual({ status: '保留期', until: '2026-04-16', cause: '整体退订' })
  })
})
const c=defaults()
c.trial=true;c.seats=100
c.tiers.forEach((t,i)=>{
  t.base=100*(i+1)
  t.prices.forEach((p,j)=>{p.price=10000*(j+1);p.discount=100;p.unit=1200})
})
const term:PlanTerm={id:'a',tier:0,months:1,name:'测试',base:100,extra:0,start:'2026-04-01',end:'2026-04-30',paidEnd:'2026-04-30'}
const s:Periods={today:'2026-04-21',used:99,status:'生效中',current:term,trialAvailable:false}
const quote=(action:PlanRequest['action'],values:Partial<PlanRequest>={},state=s)=>price('a',state,c,{offset:0,limit:20,command:'preview',action,...values},true)
describe('subscription calendar and quotas',()=>{
  it('管理首页只在需要提醒时显示对应期限，宽限和保留使用服务实际规则',()=>{
    const active={...s,grace:11}
    expect(serviceDeadline(active)).toEqual({label:'到期日',value:term.end})
    expect(serviceDeadline({...active,status:'试用中',current:{...term,months:0}})).toEqual({label:'试用至',value:term.end})
    expect(serviceDeadline({...active,next:{...term,start:'2026-05-01'}})).toBeUndefined()
    expect(serviceDeadline({...active,current:{...term,end:'2026-05-22'}})).toBeUndefined()
    expect(serviceDeadline({...active,today:'2026-05-04',status:'续费宽限'})).toEqual({label:'宽限至',value:'2026-05-11'})
    const expired={...active,today:'2026-05-18',until:'2026-10-31'}
    expect(serviceDeadline({...expired,status:'保留期'})).toEqual({label:'保留至',value:expired.until})
    expect(serviceDeadline({...expired,status:'已归档'})).toBeUndefined()
    expect(serviceDeadline({...active,status:'未订阅',current:undefined})).toBeUndefined()
  })
  it('uses exact natural months including month end and leap years',()=>{
    expect(lastDay('2024-01-31',1)).toBe('2024-02-29')
    expect(lastDay('2024-02-29',12)).toBe('2025-02-28')
    expect(lastDay('2026-11-30',3)).toBe('2027-02-28')
    expect(lastDay('2026-04-30',1)).toBe('2026-05-29')
  })
  it('quotes all nine combinations, rejects missing prices and invalid discounts',()=>{
    for(const tier of [0,1,2]) for(const [j,months] of [1,3,12].entries()) {
      expect(quote('renew',{tier,months,extra:1})).toMatchObject({start:'2026-05-01',base:100*(tier+1),total:10000*(j+1)+1100})
    }
    const blank=defaults()
    expect(()=>price('a',s,blank,{command:'preview',action:'renew',offset:0,limit:20},true)).toThrow()
    blank.tiers[0].prices[1].discount=100
    expect(()=>validateCatalog(blank)).toThrow()
  })
  it('appends ten unused trial days without extending the paid portion',()=>{
    const q=quote('buy',{}, {...s,current:{...term,months:0,paidEnd:null}})
    expect(q).toMatchObject({start:'2026-04-21',paidEnd:'2026-05-20',end:'2026-05-30',gift:10,total:9900})
    expect(quote('renew',{}, {...s,current:q}).start).toBe('2026-05-31')
  })
  it('prorates to the cent once, includes today and preserves the last service date',()=>{
    expect(quote('add',{extra:3})).toMatchObject({total:1200,duration:30,billed:10,end:'2026-04-30'})
    const half=defaults()
    half.tiers[0].prices[0].unit=1
    const cent=(extra:number)=>price('a',{...s,today:'2026-04-30'},half,{command:'preview',action:'add',extra,offset:0,limit:20},true).total
    expect([cent(14),cent(15),cent(30)]).toEqual([0,1,1])
  })
  it('warns without consuming next seats and keeps the excess restriction beyond day seven',()=>{
    expect(reminders({...s,used:89},7).join()).not.toContain('90%')
    expect(reminders({...s,used:90},7)[0]).toContain('90%')
    expect(reminders({...s,used:100},7)[0]).toBe('在册名额已满，剩余 0 人')
    expect(reminders({...s,used:101,today:'2026-04-07'},7)[0]).toContain('至 2026-04-07')
    expect(reminders({...s,used:101,today:'2026-04-08'},7)[0]).toContain('已结束')
    expect(()=>quote('renew',{}, {...s,used:101})).toThrow()
    expect(quote('renew',{extra:1}, {...s,used:101}).extra).toBe(1)
  })
})
