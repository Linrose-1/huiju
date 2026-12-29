import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { OfficeError } from '../src/services/office'
import { dailyTabs, exportFields, moderationFor, rosterCells, rosterFields, timeSpan, useWorkList,
  type WorkResult } from '../src/modules/communities/daily-work'
import { amountCents, currentFee, feeText } from '../src/modules/communities/fee-form'

const officeWork=vi.hoisted(()=>vi.fn())
vi.mock('../src/services/admin',()=>({}))
vi.mock('../src/services/office',async read=>({...await read<typeof import('../src/services/office')>(),officeApi:()=>({officeWork})}))
const row={id:'p',cells:['工坊交流','正文','正常']}
const first={columns:['标题','内容','状态'],items:[row],hasMore:true}
const second={...first,items:[{...row,id:'q'}],hasMore:false}
const empty={...first,items:[],hasMore:false}
const data={actor:'a',group:'g',token:'t',name:'读书会',permissions:['circle.list']}
let scope:EffectScope
const denied=vi.fn()
beforeEach(()=>{scope=effectScope();vi.resetAllMocks()})
afterEach(()=>scope.stop())
function list() {return scope.run(()=>useWorkList(data,6,denied))!}
const all={section:'circle.list'} as const

describe('daily office permissions',()=>{
  it('uses one list for the granted activity scope and keeps both feedback types',()=>{
    expect(dailyTabs('activity',['activity.contact','activity.export','activity.stats'])).toEqual([])
    expect(dailyTabs('activity',['activity.roster','activity.moderate'])[0]?.section).toBe('activity.roster')
    expect(dailyTabs('activity',['activity.moderate'])[0]?.section).toBe('activity.moderate')
    expect(dailyTabs('activity',['activity.roster','activity.list','activity.moderate','activity.feedback']).map(t=>t.section))
      .toEqual(['activity.list','activity.feedback','reviews'])
  })
  it('does not grant financial or review data from a follow-up right',()=>{
    expect(dailyTabs('fees',['fees.export','fees.follow']).map(t=>t.section)).toEqual(['fees.follow'])
    expect(dailyTabs('fees',['fees.ledger','fees.review','fees.settings']).map(t=>t.section)).toEqual(['fees.review','fees.ledger','fees.settings'])
  })
  it('separates read and moderation, including recovery and comment actions',()=>{
    expect(dailyTabs('circle',['circle.review']).map(t=>t.section)).toEqual(['circle.review'])
    expect(moderationFor(row,'circle.review',['circle.review'])).toBeUndefined()
    expect(moderationFor(row,'circle.list',['circle.moderate'])?.action).toBe('removePost')
    expect(moderationFor({...row,cells:['','','已下架']},'circle.moderate',['circle.moderate'])?.action).toBe('restorePost')
    expect(moderationFor(row,'activity.list',['activity.list'])).toBeUndefined()
    expect(moderationFor(row,'activity.roster',['activity.moderate'])?.action).toBe('unpublish')
    expect(moderationFor(row,'activity.feedback',['activity.moderate'])).toBeUndefined()
    expect(moderationFor(row,'reviews',['activity.feedback'])?.action).toBe('hideReview')
  })
  it('uses positions for granted fields even if a custom question duplicates a protected label',()=>{
    const columns=['用户编号','姓名','到场','主要身份','报名时间','主要身份','报名状态','报名时间','到场时间']
    const person={id:'m',cells:['A','赵晴','未到场','理事','周五','嘉宾','已取消','2026-12-28 13:00:10','']}
    expect(rosterCells(person)).toMatchObject({title:'理事',status:'已取消',arrival:'—',time:'2026-12-28 13:00'})
    expect(rosterFields({...empty,columns},person)).toEqual([{label:'报名时间',value:'周五'},{label:'主要身份',value:'嘉宾'}])
    expect(exportFields(columns,true)).toEqual([...columns.slice(0,3),...columns.slice(4)])
    expect(exportFields(columns,false)).toEqual(columns)
    expect(timeSpan({id:'a',cells:['','2026-12-31 23:30:00','','2027-01-01 02:00:00']})).toBe('2026-12-31 23:30 – 2027-01-01 02:00')
  })
})

describe('paginated work lists',()=>{
  it('keeps the previous page when the next fails and retries its exact cursor',async()=>{
    const l=list()
    officeWork.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(second)
    await l.load(all)
    await l.flip(2)
    expect(l.page.value).toBe(1)
    expect(l.data.value).toEqual(first)
    expect(l.error.value).toBeTruthy()
    await l.retry()
    expect(officeWork).toHaveBeenLastCalledWith('g',{...all,offset:6,limit:6})
    expect(l.page.value).toBe(2)
    expect(l.error.value).toBe('')
  })
  it('deduplicates requests and drops stale reads on changed status and disposal',async()=>{
    const l=list()
    let done!:(value:WorkResult)=>void
    officeWork.mockReturnValueOnce(new Promise(resolve=>{done=resolve})).mockResolvedValueOnce(second)
    const a=l.load(all)
    await l.load(all)
    expect(officeWork).toHaveBeenCalledTimes(1)
    await l.load({section:'circle.review'},1)
    done(first)
    await a
    expect(l.data.value).toEqual(second)
    officeWork.mockReturnValueOnce(new Promise(resolve=>{done=resolve}))
    const b=l.load(all)
    scope.stop()
    done(first)
    await b
    expect(l.data.value).toBeUndefined()
  })
  it('retreats a page after moderation and clears sensitive data on revocation',async()=>{
    const l=list()
    officeWork.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({...first,hasMore:false}).mockRejectedValueOnce(new OfficeError(403,'权限已收回'))
    await l.load(all)
    await l.flip(2)
    await l.load()
    expect(l.page.value).toBe(1)
    await l.load()
    expect(denied).toHaveBeenCalledWith(403)
    expect(l.data.value).toBeUndefined()
  })
})

describe('fee settings',()=>{
  it.each([['0.01',1],['2.9',290],['600',60000],['21000001.15',2100000115],['21474836.47',2147483647]] as const)('accepts exact cents for %s',(input,cents)=>expect(amountCents(input)).toBe(cents))
  it.each(['0','0.00','-2','0.009','21474836.48','12e3','1.1.1',''])('rejects %s',input=>expect(amountCents(input)).toBeUndefined())
  it('keeps an unset organization distinct from a free one and preserves version for updates',()=>{
    expect(feeText(empty)).toBe('未设置入会方式')
    const page={...empty,items:[{id:'rev',cells:['免费','0.00','']}]}
    expect(currentFee(page)).toMatchObject({mode:'free',amount:'',version:'rev'})
    expect(feeText(page)).toBe('免费入会')
  })
})
