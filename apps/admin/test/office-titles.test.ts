import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { OfficeError } from '../src/services/office'
import { appointmentKey, assignment, chairCatalog, selectTitle, titleDraftKey, titleSummary, titleTabs, toggleTarget, useTitlePages, useTitleSave, when, type Person } from '../src/modules/communities/title-tools'

const scopes:EffectScope[]=[]
function scoped<T>(setup:()=>T) {
  const scope=effectScope()
  scopes.push(scope)
  return scope.run(setup)!
}
afterEach(()=>{scopes.splice(0).forEach(scope=>scope.stop())})
const person=(n:number):Person=>({memberId:'m'+n,revision:'v'+n,name:'同名',number:'C'+n,titles:[]})
const page=(name:string)=>({items:[name],hasMore:false,total:1})

describe('社群职务管理',()=>{
  it('只授权职务分配时不能查看会长专属设置和历史',()=>{
    expect(titleTabs(false,['members.title']).map(t=>t.label)).toEqual(['分配职务'])
    expect(titleTabs(false,['members.list','members.register'])).toEqual([])
    expect(titleTabs(true,['members.title']).map(t=>t.label)).toEqual(['职务名称','分配职务','简称与展示设置','身份历史'])
  })
  it('改变主职保留原主职为兼任，移除主职由下一项递补',()=>{
    const original=['副会长','秘书长','理事']
    const next=selectTitle(original,'秘书长',true)
    expect(next).toEqual(['秘书长','副会长','理事'])
    expect(selectTitle(next,'秘书长')).toEqual(['副会长','理事'])
    expect(selectTitle([], '理事')).toEqual(['理事'])
    expect(original[0]).toBe('副会长')
  })
  it('跨页按会员 ID 选择，最多 100 人，提交保留核对时的修订号及主次顺序',()=>{
    const selection=Array.from({length:101},(_,i)=>person(i)).reduce(toggleTarget,[] as Person[])
    expect(selection).toHaveLength(100)
    expect(toggleTarget(selection,person(7))).toHaveLength(99)
    const ids=['A','B']
    const batch=assignment(19,selection,ids)
    ids.reverse()
    selection[0].revision='new'
    expect(batch.version).toBe(19)
    expect(batch.targets[0]).toEqual({memberId:'m0',revision:'v0'})
    expect(batch.ids).toEqual(['A','B'])
    expect(batch.targets).toHaveLength(100)
    expect(assignment(19,selection,[]).ids).toEqual([])
    expect(appointmentKey(selection,19)).toBe(appointmentKey(selection.reverse(),19))
    expect(appointmentKey(selection,19)).not.toBe(appointmentKey([person(0)],19))
  })
  it('服务端只返回分配权限的版本或任一设置缺失时不得挂载会长编辑器',()=>{
    const catalog={items:[],hasMore:false,defaultName:'',settings:{version:2,automatic:false,shortName:'',circle:false,defaultId:'',scope:'registered' as const}}
    expect(chairCatalog(catalog).settings).toEqual(catalog.settings)
    expect(()=>chairCatalog({...catalog,settings:{version:2}})).toThrow('完整职务设置')
    expect(()=>chairCatalog({...catalog,defaultName:undefined})).toThrow('完整职务设置')
    for (const field of ['automatic','shortName','circle','defaultId','scope']) {
      expect(()=>chairCatalog({...catalog,settings:{...catalog.settings,[field]:undefined}})).toThrow('完整职务设置')
    }
  })
  it('目录版本变化隔离设置和新建、编辑草稿，任何目标会员的修订号变化隔离整批草稿',()=>{
    for (const id of [undefined,'','role']) expect(titleDraftKey(2,id)).not.toBe(titleDraftKey(3,id))
    const people=[person(3),person(4)]
    const initial=appointmentKey(people,2)
    expect(appointmentKey(people,3)).not.toBe(initial)
    people[1].revision='other'
    expect(appointmentKey(people,2)).not.toBe(initial)
  })
  it('保存前核对实际简称、范围、商友圈和默认职务，关闭或留空均明确展示',()=>{
    const rule={version:3,shortName:' 南湾 ',automatic:true,defaultId:'m',circle:true,scope:'private' as const}
    expect(titleSummary(rule,'南湾商会','理事')).toEqual([
      ['社群简称','南湾'],['身份可见范围','仅本人及本社群管理员'],['商友圈展示','开启（遵循身份可见范围）'],['入会默认职务','理事'],
    ])
    expect(titleSummary({...rule,shortName:'',automatic:false,circle:false,scope:'public'},'南湾商会','理事')).toEqual([
      ['社群简称','南湾商会（使用全称）'],['身份可见范围','所有人（含游客）'],['商友圈展示','关闭'],['入会默认职务','关闭自动分配'],
    ])
  })
  it('服务端分页失败保留上一页，重试原页，最后一页被清空后回到有效页',async()=>{
    const request=vi.fn().mockResolvedValueOnce(page('第一项')).mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(page('第九项')).mockResolvedValueOnce({items:[],total:8,hasMore:false})
      .mockResolvedValueOnce(page('最新内容'))
    const list=scoped(()=>useTitlePages(request,vi.fn()))
    await list.load()
    await list.load(2)
    expect(list.page.value).toBe(1)
    expect(list.data.value?.items).toEqual(['第一项'])
    expect(list.error.value).toBeTruthy()
    await list.retry()
    expect(list.page.value).toBe(2)
    expect(list.data.value?.items).toEqual(['第九项'])
    await list.load(2)
    expect(list.page.value).toBe(1)
    expect(request.mock.calls.map(c=>c[0])).toEqual([0,8,8,8,0])
  })
  it('搜索重置页码，去重并忽略上一个查询的迟到响应，空结果可区分',async()=>{
    let finish!:(value:ReturnType<typeof page>)=>void
    const request=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}))
      .mockResolvedValueOnce({items:[],total:0,hasMore:false})
    const list=scoped(()=>useTitlePages(request,vi.fn()))
    const stale=list.load(2,'甲')
    await list.load(1,'甲')
    await list.load(3,'乙')
    finish(page('过期'))
    await stale
    expect(request.mock.calls).toEqual([[0,'甲'],[0,'乙']])
    expect(list.data.value?.items).toEqual([])
    expect(list.error.value).toBe('')
    expect(list.busy.value).toBe(false)
  })
  it.each([401,403])('失去访问权限 %i 时立刻清除旧名单并通知外层',async status=>{
    const denied=vi.fn()
    const list=scoped(()=>useTitlePages(vi.fn().mockResolvedValueOnce(page('陈')).mockRejectedValueOnce(new OfficeError(status,'权限已失效')),denied))
    await list.load()
    await list.load(2)
    expect(list.data.value).toBeUndefined()
    expect(denied).toHaveBeenCalledWith(status)
  })
  it('重复确认只提交一次，版本冲突保留编辑，成功只通知一次',async()=>{
    const done=vi.fn(),denied=vi.fn()
    const submit=scoped(()=>useTitleSave(denied,done))
    const request=vi.fn().mockRejectedValueOnce(new OfficeError(409,'职务已更新')).mockResolvedValueOnce({ok:true})
    await Promise.all([submit.save(request),submit.save(request)])
    expect(request).toHaveBeenCalledTimes(1)
    expect(submit.error.value).toBe('职务已更新')
    expect(done).not.toHaveBeenCalled()
    await submit.save(request)
    expect(done).toHaveBeenCalledTimes(1)
    expect(submit.error.value).toBe('')
    expect(denied).not.toHaveBeenCalled()
  })
  it('提交未收到回应时禁止重发，提示刷新核实结果',async()=>{
    const done=vi.fn()
    const submit=scoped(()=>useTitleSave(vi.fn(),done))
    const request=vi.fn().mockRejectedValue(new Error('断开连接'))
    await submit.save(request)
    await submit.save(request)
    expect(request).toHaveBeenCalledTimes(1)
    expect(submit.uncertain.value).toBe(true)
    expect(submit.error.value).toContain('刷新')
    expect(done).not.toHaveBeenCalled()
  })
  it('切换社群后过期成功回包不能覆盖新表单或清除草稿',async()=>{
    const done=vi.fn()
    const submit=scoped(()=>useTitleSave(vi.fn(),done))
    const late=submit.save(async()=>({ok:true}))
    scopes[0].stop()
    await late
    expect(done).not.toHaveBeenCalled()
  })
  it('身份历史统一按北京时间展示',()=>{
    expect(when('2026-12-31T16:30:10Z')).toBe('2027-01-01 00:30')
  })
})
