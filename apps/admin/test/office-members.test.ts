import {effectScope,nextTick,ref,type EffectScope} from 'vue'
import {afterEach,describe,expect,it,vi} from 'vitest'
import {OfficeError,type OfficeTypes} from '../src/services/office'
import {counts,pages,rosterSources,useRoster} from '../src/modules/communities/member-roster'
import {useOfficeDraft} from '../src/modules/communities/office-draft'
import {officeMenu} from '../src/modules/communities/office-menu'

const mocks=vi.hoisted(()=>({work:vi.fn(),confirm:vi.fn()}))
vi.mock('../src/services/admin',()=>({}))
vi.mock('../src/services/office',async original=>({
  ...await original<typeof import('../src/services/office')>(),officeApi:()=>({officeWork:mocks.work}),
}))
vi.mock('element-plus',()=>({ElMessageBox:{confirm:mocks.confirm}}))
const scopes:EffectScope[]=[]
const scope=()=>{const s=effectScope();scopes.push(s);return s}
afterEach(()=>{
  scopes.splice(0).forEach(s=>s.stop())
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})
const page={items:[{id:'first',cells:['A','李','正式在册','本群·副会长'],titleNames:['副会长']}],
  columns:['会员编号','名称','资格','身份（主要在前）'],hasMore:true,total:30,registered:17}
const owner={group:'south',actor:'chair'}
function setup(permissions=['members.list','members.profile']) {
  const denied=vi.fn()
  const state=scope().run(()=>useRoster({permissions,...owner,name:'南湾',token:'session'},denied))!
  return {state,denied}
}
describe('member directory',()=>{
  it('merges repeated requests for the same filter until the list arrives',async()=>{
    mocks.work.mockResolvedValueOnce(page)
    const {state}=setup()
    const pending=state.load()
    state.apply()
    state.apply()
    await pending
    expect(mocks.work).toHaveBeenCalledTimes(1)
    expect(state.list.value).toEqual(page)
  })
  it('respects standalone permissions and never combines overlapping action queues',()=>{
    expect(rosterSources(['members.title','members.contact'])).toEqual([])
    expect(rosterSources(['members.remove','members.register','members.revoke']).map(s=>s.section)).toEqual(['members.revoke','members.register'])
    expect(rosterSources(['members.profile']).map(s=>s.section)).toEqual(Array(3).fill('members.profile'))
    const row:OfficeTypes['OfficeSummaryDto']={communityId:'1',owner:false,role:'assistant',permissions:['fees.review'],revision:'1',name:'南湾',operatingMode:'private',joined:true,registered:false}
    expect(officeMenu(row).flatMap(g=>g.items.map(i=>i.key))).toEqual(['members','fees'])
  })
  it('counts the three populations before filtering and bounds page links',()=>{
    expect(counts(page,'ordinary')).toBe(13)
    expect(counts(undefined,'registered')).toBeUndefined()
    expect(pages(1,0)).toEqual([])
    expect(pages(1,248)).toEqual([1,2,3,31])
    expect(pages(31,248)).toEqual([1,29,30,31])
    expect(pages(2,9)).toEqual([1,2])
  })
  it('preserves the successful page when the next request fails, and retries that page',async()=>{
    mocks.work.mockResolvedValueOnce(page).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(page)
    const {state}=setup()
    await state.load()
    await state.load(2)
    expect(state.error.value).toBeTruthy()
    expect(state.page.value).toBe(1)
    expect(state.list.value).toEqual(page)
    await state.load(state.retry.value)
    expect(mocks.work).toHaveBeenLastCalledWith('south',expect.objectContaining({offset:8,limit:8}))
    expect(state.page.value).toBe(2)
  })
  it('drops delayed list results and exports only applied search and qualification fields',async()=>{
    let finish!:(page:unknown)=>void
    mocks.work.mockImplementationOnce(()=>new Promise(r=>{finish=r})).mockResolvedValue(page)
    const {state}=setup(['members.list','members.export'])
    const first=state.load()
    state.search.value=' 李 '
    state.choose(state.sources[1]!)
    await nextTick()
    finish({...page,total:10})
    await first
    expect(state.total.value).toBe(17)
    expect(state.exportColumns.value).toEqual(['会员编号','名称','资格'])
    await state.download('excel',[0,1])
    expect(mocks.work).toHaveBeenLastCalledWith('south',expect.objectContaining({
      section:'members.list',search:'李',qualification:'registered',download:true,fields:[0,1],expected:state.exportColumns.value,
    }))
  })
  it('binds a drawer to its own target, requests profiles only with permission and clears on denial',async()=>{
    mocks.work.mockResolvedValueOnce(page).mockResolvedValueOnce(page).mockRejectedValueOnce(new OfficeError(403,'无权查看'))
    const {state,denied}=setup(['members.list'])
    await state.load()
    await state.detail('other')
    expect(state.person.value).toBeUndefined()
    expect(state.detailError.value).toBeTruthy()
    expect(mocks.work).toHaveBeenLastCalledWith('south',{section:'members.list',target:'other',offset:0,limit:1})
    await state.detail('first')
    expect(denied).toHaveBeenCalledWith(403)
    expect(state.selected.value).toBe('')
    expect(state.list.value).toBeUndefined()
  })
  it('never reopens a closed detail after a delayed profile request',async()=>{
    mocks.work.mockResolvedValueOnce(page)
    const {state}=setup()
    const wait=state.detail('first')
    state.close()
    await wait
    expect(mocks.work).toHaveBeenCalledWith('south',expect.objectContaining({section:'members.profile'}))
    expect(state.person.value).toBeUndefined()
  })
})
describe('office draft isolation',()=>{
  function storage(){
    const data=new Map<string,string>()
    vi.stubGlobal('localStorage',{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k)})
    return data
  }
  function mount(who=owner,key='title.new'){
    const value=ref({name:''})
    return {value,...scope().run(()=>useOfficeDraft(who,key,value))!}
  }
  it('asks before restoring and keeps other accounts, communities and objects separate',async()=>{
    const data=storage()
    mount().value.value.name='理事'
    mount({...owner,actor:'other'}).value.value.name='顾问'
    mount({...owner,group:'east'}).value.value.name='秘书长'
    mount(owner,'title.edit').value.value.name='会长'
    expect(mocks.confirm).not.toHaveBeenCalled()
    mocks.confirm.mockResolvedValueOnce('confirm')
    const restored=mount()
    expect(restored.ready.value).toBe(false)
    await vi.waitFor(()=>expect(restored.ready.value).toBe(true))
    expect(restored.value.value.name).toBe('理事')
    restored.clear()
    expect(data.size).toBe(3)
    mocks.confirm.mockRejectedValueOnce('cancel')
    const discard=mount(owner,'title.edit')
    await vi.waitFor(()=>expect(discard.ready.value).toBe(true))
    expect(discard.value.value.name).toBe('')
    expect(data.size).toBe(2)
  })
  it('does not delete another window’s new draft or persist a missing account',()=>{
    const data=storage()
    const first=mount(),second=mount()
    second.value.value.name='合伙人'
    first.clear()
    expect(first.warning.value).toBeTruthy()
    const missing=mount({...owner,actor:''})
    missing.value.value.name='未识别'
    expect(missing.warning.value).toBeTruthy()
    expect(data.size).toBe(1)
  })
})
