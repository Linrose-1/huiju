import { effectScope,type EffectScope } from 'vue'
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest'
import { OfficeError } from '../src/services/office'
import { policyPreview,usePolicyEditor,validHome,type Policy } from '../src/modules/communities/policy-rules'

const mocks=vi.hoisted(()=>({save:vi.fn(),confirm:vi.fn()}))
vi.mock('../src/services/admin',()=>({}))
vi.mock('../src/services/office',async original=>({
  ...await original<typeof import('../src/services/office')>(),officeApi:()=>({savePolicy:mocks.save}),
}))
vi.mock('element-plus',()=>({ElMessageBox:{confirm:mocks.confirm}}))

const original:Policy={mode:'private',join:'default',invite:'default',circleName:'',version:1}
const owner={name:'南湾',actor:'chair',group:'south',token:'session'}
const scopes:EffectScope[]=[]
const data=new Map<string,string>()
beforeEach(()=>{
  vi.stubGlobal('localStorage',{
    getItem:(key:string)=>data.get(key)??null,
    setItem:(key:string,value:string)=>data.set(key,value),
    removeItem:(key:string)=>data.delete(key),
  })
})
afterEach(()=>{
  scopes.splice(0).forEach(s=>s.stop())
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  data.clear()
})

function mount(base=original,member=owner) {
  const scope=effectScope()
  scopes.push(scope)
  const saved=vi.fn(),denied=vi.fn()
  const state=scope.run(()=>usePolicyEditor(member,base,saved,denied))!
  return {...state,saved,denied,scope}
}

describe('社群设置预览',()=>{
  it('按模式展示实际规则，保留手动设定的来源',()=>{
    const before=policyPreview(original)
    const after=policyPreview({...original,mode:'open'})
    expect(before.rows.map(r=>r.value)).toEqual(['独立私域','仅限邀请','管理员和正式在册会员','跟随平台'])
    expect(after.rows.map(r=>r.value)).toEqual(['开放运营','自由加入','全体成员','跟随平台'])
    expect(before.effect).toContain('再次开放也不会自动公开')
    expect(after.effect).toContain('不会自动公开')
    const pinned=policyPreview({...original,mode:'open',join:'review',invite:'admins'})
    expect(pinned.rows.slice(1,3).map(r=>r.value)).toEqual(['审核加入','仅管理员'])
    expect(pinned.rows[1].source).toBe('手动指定')
    expect(pinned.joining).toContain('审核通过')
  })
  it('只有空值、三个汉字、一至六个英文字母符合首页名称约束',()=>{
    for (const s of ['',' abc ','商友圈','ABCDEf','X']) expect(validHome(s)).toBe(true)
    for (const s of ['商友','123','商友A','A B','商友圈子','abcdefg','⭐']) expect(validHome(s)).toBe(false)
    const editor=mount()
    editor.form.value.circleName='商友'
    editor.review()
    expect(editor.reviewed.value).toBeUndefined()
    editor.discard()
    expect(data.size).toBe(0)
  })
})

describe('保存社群设置',()=>{
  it('未确认不提交，重复确认只发送一次，保留版本和规则来源',async()=>{
    const s=mount()
    await s.save()
    s.form.value={...original,mode:'open',join:'review',circleName:' 商友圈 '}
    await s.save()
    expect(mocks.save).not.toHaveBeenCalled()
    const expected={...original,mode:'open',join:'review',circleName:'商友圈'}
    const next={...expected,version:2}
    mocks.save.mockResolvedValueOnce(next)
    s.review()
    await Promise.all([s.save(),s.save()])
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(owner.group,expected)
    expect(s.saved).toHaveBeenCalledExactlyOnceWith(next)
    expect(data.size).toBe(0)
  })
  it('已核对后又编辑时不能提交之前的确认结果',async()=>{
    const s=mount()
    s.form.value.join='free';s.review()
    s.form.value.invite='admins'
    await s.save()
    expect(s.reviewed.value).toBeUndefined()
    expect(mocks.save).not.toHaveBeenCalled()
  })
  it('草稿按社群、账号和版本区分，恢复后仍需确认',async()=>{
    mount().form.value.join='review'
    mount({...original,version:2})
    mount(original,{...owner,actor:'other'})
    mount(original,{...owner,group:'other'})
    expect(mocks.confirm).not.toHaveBeenCalled()
    mocks.confirm.mockResolvedValueOnce('confirm')
    const s=mount()
    expect(s.ready.value).toBe(false)
    expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining('南湾 · 社群设置'),'恢复上次未提交的草稿？',
      expect.objectContaining({dangerouslyUseHTMLString:false}))
    await vi.waitFor(()=>expect(s.ready.value).toBe(true))
    expect(s.form.value.join).toBe('review')
    expect(mocks.save).not.toHaveBeenCalled()
    mocks.confirm.mockRejectedValueOnce('cancel')
    const clean=mount()
    await vi.waitFor(()=>expect(clean.ready.value).toBe(true))
    expect(clean.form.value.join).toBe('default')
    expect(data.size).toBe(0)
  })
  it('版本冲突保留未提交内容，须重新载入后再确认',async()=>{
    mocks.save.mockRejectedValueOnce(new OfficeError(409,'更新','POLICY_CHANGED'))
    const s=mount()
    s.form.value.mode='open';s.review()
    await s.save()
    expect(s.conflict.value).toBe(true)
    s.conflict.value=false
    s.review()
    await s.save()
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(data.size).toBe(1)
  })
  it.each([401,403])('授权失效 %s 时退出，禁止后续操作',async status=>{
    mocks.save.mockRejectedValueOnce(new OfficeError(status,'无权访问'))
    const s=mount()
    s.form.value.join='invitation'
    expect(s.changed.value).toBe(true)
    s.review();await s.save()
    expect(s.denied).toHaveBeenCalledExactlyOnceWith(status)
    expect(s.enabled.value).toBe(false)
    expect(s.saved).not.toHaveBeenCalled()
  })
  it('未知结果不重发，保留草稿等待核对',async()=>{
    mocks.save.mockRejectedValueOnce(new TypeError('network'))
    const s=mount()
    s.form.value.mode='open'
    s.review();await s.save();s.review();await s.save()
    expect(s.blocked.value).toBe(true)
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(data.size).toBe(1)
  })
  it('离开后收到旧响应时不改动重开的草稿和页面',async()=>{
    const first=mount()
    first.form.value.mode='open'
    mocks.save.mockResolvedValueOnce({...original,mode:'open',version:2})
    first.review()
    const task=first.save()
    first.scope.stop()
    mocks.confirm.mockResolvedValueOnce('confirm')
    const next=mount()
    await vi.waitFor(()=>expect(next.ready.value).toBe(true))
    next.form.value.join='review'
    await task
    expect(first.saved).not.toHaveBeenCalled()
    expect(next.form.value.join).toBe('review')
    expect(data.size).toBe(1)
  })
})
