import { effectScope, nextTick, reactive, type EffectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OfficeError, type OfficeTypes } from '../src/services/office'
import { canReply, inboxSections, useChairs } from '../src/modules/communities/chair-tools'

const api=vi.hoisted(()=>({chairs:vi.fn(),changeChair:vi.fn()}))
vi.mock('../src/services/admin',()=>({}))
vi.mock('../src/services/office',async original=>({
  ...await original<typeof import('../src/services/office')>(),officeApi:()=>api,
}))
const scopes:EffectScope[]=[]
afterEach(()=>{
  scopes.splice(0).forEach(scope=>scope.stop())
  vi.resetAllMocks()
})
const owner={name:'许秋',number:'A01',owner:true,self:true}
const chair={name:'陈榕',number:'A02',owner:false,self:false}
const first={items:[owner,chair],total:2,hasMore:false}
async function setup(isOwner=true) {
  const props=reactive({token:'session',name:'滨江读书会',actorName:'许秋',group:'west',owner:isOwner,active:true})
  const denied=vi.fn(),changed=vi.fn(),scope=effectScope()
  scopes.push(scope)
  const state=scope.run(()=>useChairs(props,denied,changed))!
  await nextTick()
  return {state,props,denied,changed,scope}
}

describe('chair administration',()=>{
  it('discards the pre-withdrawal list if it arrives after the updated list',async()=>{
    api.chairs.mockResolvedValueOnce(first)
    const {state}=await setup()
    let finish!:(result:unknown)=>void
    api.chairs.mockReturnValueOnce(new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(first)
    const old=state.load()
    await state.load(1,true)
    finish({...first,pendingNumber:chair.number})
    await old
    expect(api.chairs).toHaveBeenCalledTimes(3)
    expect(state.data.value?.pendingNumber).toBeUndefined()
    expect(state.busy.value).toBe(false)
  })
  it('prevents non-owner changes and operations on the owner, self and outsiders',async()=>{
    const view={...first,items:[{...owner,self:false},{...chair,self:true}]}
    api.chairs.mockResolvedValueOnce(view).mockResolvedValueOnce(first)
    const {state}=await setup(false)
    expect(state.data.value).toEqual(view)
    state.choose('appoint',chair)
    expect(state.dialog.value).toBeUndefined()
    const {state:manager}=await setup()
    manager.choose('remove',owner)
    manager.choose('transfer',{name:'林',number:'A03'})
    expect(manager.dialog.value).toBeUndefined()
    await manager.submit()
    expect(api.changeChair).not.toHaveBeenCalled()
  })
  it('stops mutations and asks the page to recheck access if the owner changed',async()=>{
    api.chairs.mockResolvedValueOnce({...first,items:[{...owner,owner:false},{...chair,owner:true}]})
    const {state,denied}=await setup()
    expect(state.data.value).toBeUndefined()
    expect(state.canManage.value).toBe(false)
    expect(denied).toHaveBeenCalledWith(403)
  })
  it('requires a password and explicit confirmation, then locks the submission and refreshes the queue',async()=>{
    let done!:()=>void
    api.chairs.mockResolvedValueOnce(first).mockResolvedValueOnce({...first,pendingNumber:chair.number})
    api.changeChair.mockImplementationOnce(()=>new Promise<void>(resolve=>{done=resolve}))
    const {state,changed}=await setup()
    state.choose('transfer',chair)
    await state.submit()
    expect(state.confirming.value).toBe(false)
    state.password.value='example'
    await state.submit()
    expect(api.changeChair).not.toHaveBeenCalled()
    expect(state.confirming.value).toBe(true)
    const task=state.submit()
    await state.submit()
    await state.load()
    expect(api.changeChair).toHaveBeenCalledTimes(1)
    expect(api.changeChair).toHaveBeenCalledWith('west',{number:chair.number,action:'transfer',password:'example'})
    done()
    await task
    expect(changed).toHaveBeenCalledWith('transfer')
    expect(state.password.value).toBe('')
    expect(state.data.value?.pendingNumber).toBe(chair.number)
    state.choose('transfer',chair)
    expect(state.dialog.value).toBeUndefined()
  })
  it('allows password correction without treating identity verification failure as revocation',async()=>{
    api.chairs.mockResolvedValue(first)
    api.changeChair.mockRejectedValueOnce(new OfficeError(403,'请核对个人电脑密码','HANDOVER_IDENTITY'))
    const {state,denied}=await setup()
    state.choose('transfer',chair)
    state.password.value='example'
    await state.submit()
    await state.submit()
    expect(state.dialogError.value).toMatch('请核对个人电脑密码')
    expect(state.password.value).toBe('')
    expect(state.confirming.value).toBe(false)
    expect(denied).not.toHaveBeenCalled()
    expect(state.canManage.value).toBe(true)
  })
  it('refreshes the last page for an added chair and omits credentials from appointments',async()=>{
    api.chairs.mockResolvedValueOnce({...first,total:4}).mockResolvedValueOnce({items:[chair],total:5,hasMore:false})
    api.changeChair.mockResolvedValueOnce({ok:true})
    const {state,changed}=await setup()
    state.choose('appoint',{name:'许成',number:'B18'})
    await state.submit()
    expect(api.changeChair).toHaveBeenCalledWith('west',{action:'appoint',number:'B18'})
    expect(api.chairs).toHaveBeenLastCalledWith('west',4,4)
    expect(changed).toHaveBeenCalledWith('appoint')
  })
  it('blocks resubmission after an uncertain mutation and lets the user recheck the current page',async()=>{
    api.chairs.mockResolvedValue(first)
    api.changeChair.mockRejectedValueOnce(new TypeError('offline'))
    const {state,changed}=await setup()
    state.choose('remove',chair)
    await state.submit()
    expect(state.error.value).toMatch('无法确认操作结果')
    state.choose('remove',chair)
    await state.submit()
    expect(api.changeChair).toHaveBeenCalledTimes(1)
    expect(changed).not.toHaveBeenCalled()
    await state.load()
    expect(state.canManage.value).toBe(true)
  })
  it('keeps page and rows on network failure, then clears the list on lost access',async()=>{
    api.chairs.mockResolvedValueOnce({...first,total:9,hasMore:true}).mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new OfficeError(403,'只限会长管理员','OFFICE_FORBIDDEN'))
    const {state,denied}=await setup()
    await state.load(2)
    expect(state.page.value).toBe(1)
    expect(state.data.value?.items).toEqual(first.items)
    expect(state.retry.value).toBe(2)
    await state.load(state.retry.value)
    expect(api.chairs).toHaveBeenLastCalledWith('west',4,4)
    expect(denied).toHaveBeenCalledWith(403)
    expect(state.data.value).toBeUndefined()
  })
  it('does not show an old group after a switch and clears input when hiding the tab',async()=>{
    let finish!:(value:typeof first)=>void
    api.chairs.mockImplementationOnce(()=>new Promise<typeof first>(resolve=>{finish=resolve}))
      .mockResolvedValueOnce({...first,items:[chair],total:1})
    const {state,props}=await setup()
    props.group='east'
    await nextTick()
    finish(first)
    await nextTick()
    expect(state.data.value?.items).toEqual([chair])
    state.choose('transfer',chair)
    state.password.value='example'
    props.active=false
    await nextTick()
    expect(state.password.value).toBe('')
    expect(state.dialog.value).toBeUndefined()
    expect(state.data.value).toBeUndefined()
  })
  it('returns to the last available page when the last item on a page is removed',async()=>{
    api.chairs.mockResolvedValueOnce({...first,total:5,hasMore:true})
      .mockResolvedValueOnce({total:5,hasMore:false,items:[chair]})
      .mockResolvedValueOnce({total:4,hasMore:false,items:[]})
      .mockResolvedValueOnce({...first,total:4})
    api.changeChair.mockResolvedValueOnce({ok:true})
    const {state}=await setup()
    await state.load(2)
    state.choose('remove',chair)
    await state.submit()
    await nextTick()
    expect(state.page.value).toEqual(1)
    expect(api.chairs).toHaveBeenLastCalledWith('west',0,4)
  })
})

describe('handover notifications',()=>{
  const now=Date.parse('2026-12-29T08:00:00Z')
  const row:OfficeTypes['HandoverDto']={
    id:'example',communityId:'west',community:'滨江读书会',previous:'许秋',next:'陈榕',
    createdAt:'2026-12-29T07:00:00Z',expiresAt:'2026-12-30T07:00:00Z',
    manual:false,recipient:true,state:'invited',
  }
  it('separates the sender, recipient, assisted review and history of different communities',()=>{
    const sent={...row,recipient:false,communityId:'east'}
    const review={...row,manual:true,state:'review' as const}
    const expired={...row,expiresAt:new Date(now).toISOString()}
    const sections=inboxSections([row,sent,review,expired],now)
    expect(sections.map(g=>g.label)).toEqual(['待我接收','我发出的交接','平台协助交接','历史记录'])
    expect(sections[1]?.rows[0]?.communityId).toBe('east')
    expect(sections[3]?.rows[0]?.state).toBe('expired')
    expect(canReply(expired,'accept',now)).toBe(false)
    expect(canReply(review,'accept',now)).toBe(false)
    expect(inboxSections([],now)).toEqual([])
  })
  it('restricts reply actions by role and prohibits withdrawing a platform initiated transfer',()=>{
    const sent={...row,recipient:false}
    expect(canReply(row,'withdraw',now)).toBe(false)
    expect(canReply(row,'accept',now)).toBe(true)
    expect(canReply({...row,manual:true},'decline',now)).toBe(true)
    expect(canReply(sent,'accept',now)).toBe(false)
    expect(canReply(sent,'decline',now)).toBe(false)
    expect(canReply(sent,'withdraw',now)).toBe(true)
    expect(canReply({...sent,manual:true},'withdraw',now)).toBe(false)
    expect(canReply({...row,state:'invalid'},'accept',now)).toBe(false)
  })
})
