import {effectScope, type EffectScope} from 'vue'
import {afterEach,expect,describe,it,vi} from 'vitest'
import {OfficeError} from '../src/services/office'
import {roleCount,eventCount,eventTime,permissionSummary,useAdminList} from '../src/modules/communities/admin-directory'
import {pages} from '../src/modules/communities/member-roster'

vi.mock('../src/services/admin',()=>({}))
const directory={total:13,operators:3,items:[],catalog:[]}
const replies={total:14,items:[{name:'张宁'}]}
const scopes:EffectScope[]=[]
function setup(){
  const scope=effectScope(),read=vi.fn(),denied=vi.fn()
  scopes.push(scope)
  const list=scope.run(()=>useAdminList(6,read,denied))!
  return {list,read,denied,scope}
}
afterEach(()=>{scopes.splice(0).forEach(s=>s.stop());vi.useRealTimers()})

describe('community administrator directory',()=>{
  it('uses the matched population and the size of each page type',()=>{
    expect(roleCount(directory)).toBe(13)
    expect(roleCount(directory,'operator')).toBe(3)
    expect(roleCount(directory,'assistant')).toBe(10)
    expect(pages(1,13,6)).toEqual([1,2,3])
    expect(pages(1,13,7)).toEqual([1,2])
    expect(pages(1,13,4)).toEqual([1,2,3,4])
    expect(eventTime('2026-12-23T17:31:26Z')).toBe('2026-12-24 01:31')
    expect(eventCount('会长管理员')).toBe('会长管理员')
    expect(eventCount('助理 · 无权限',0)).toBe('0 项')
  })
  it('uses individual permissions and the service catalog to count sensitive grants',()=>{
    const items=[false,true,true].map((s,i)=>({key:String(i),group:'会员',label:'会员',sensitive:s,preset:!s}))
    expect(permissionSummary({number:'1',name:'张宁',revision:'1',role:'operator',permissions:['0','2']},items))
      .toEqual({normal:1,sensitive:1})
  })
  it('keeps the most recent search even if the earlier page returns later',async()=>{
    vi.useFakeTimers()
    const {list,read}=setup()
    let resolve!:(result:unknown)=>void
    read.mockReturnValueOnce(new Promise(done=>{resolve=done})).mockResolvedValueOnce(replies)
    const original=list.load(2)
    list.search.value=' 经理 '
    list.search.value=' 张宁 '
    await vi.advanceTimersByTimeAsync(300)
    expect(read).toHaveBeenLastCalledWith(0,6,'张宁',undefined)
    resolve({items:[{name:'旧'}],total:20})
    await original
    expect(list.data.value).toEqual(replies)
    expect(list.page.value).toBe(1)
  })
  it('coalesces repeated reads, keeps the original page on failure and retries the right offset',async()=>{
    const {list,read}=setup()
    read.mockResolvedValueOnce(replies).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(replies)
    await Promise.all([list.load(),list.load()])
    expect(read).toHaveBeenCalledTimes(1)
    await list.load(2)
    expect(list.error.value).toBeTruthy()
    expect(list.data.value).toEqual(replies)
    expect(list.page.value).toBe(1)
    await list.retry()
    expect(read).toHaveBeenLastCalledWith(6,6,'',undefined)
    expect(list.page.value).toBe(2)
  })
  it('drops data on revocation and stops late requests on disposal',async()=>{
    const {list,read,denied,scope}=setup()
    read.mockResolvedValueOnce(replies).mockRejectedValueOnce(new OfficeError(403,'已撤权')).mockResolvedValueOnce(replies)
    await list.load()
    await list.load(2)
    expect(denied).toHaveBeenCalledWith(403)
    expect(list.data.value).toBeUndefined()
    const delayed=list.load()
    scope.stop()
    await delayed
    expect(list.data.value).toBeUndefined()
  })
  it('corrects the last page after removal',async()=>{
    const {list,read}=setup()
    read.mockResolvedValueOnce({total:6,items:[]}).mockResolvedValueOnce({total:6,items:[{name:'陈晓'}]})
    await list.load(2)
    await vi.waitFor(()=>expect(list.busy.value).toBe(false))
    expect(read).toHaveBeenLastCalledWith(0,6,'',undefined)
    expect(list.page.value).toBe(1)
  })
})
