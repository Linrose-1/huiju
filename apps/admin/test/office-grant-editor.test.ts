import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive, type EffectScope } from 'vue'
import { OfficeError } from '../src/services/office'
import { useGrantEditor, type GrantProps } from '../src/modules/communities/grant-editor'

const calls = vi.hoisted(() => ({changeDelegate:vi.fn(),restore:vi.fn()}))
vi.mock('../src/services/admin', () => ({}))
vi.mock('../src/services/office', async original => ({
  ...await original<typeof import('../src/services/office')>(), officeApi:()=>calls,
}))
vi.mock('element-plus', () => ({ ElMessageBox:{confirm:calls.restore} }))

const grant = { key:'members.list', group:'会员与入会', label:'会员名单', preset:true, sensitive:false }
const extra = { ...grant, key:'members.active', label:'活跃统计', preset:false }
const sensitive = { ...grant, key:'members.contact', label:'联系方式', sensitive:true, preset:false }
const fees = { ...grant, key:'fees.review', group:'会费', label:'审批收费申请', sensitive:true, preset:false }
const assistant:GrantProps['target'] = {
  number:'A2',name:'戴田',role:'assistant',permissions:[],revision:'',
}
const appointed:GrantProps['target'] = {
  ...assistant,role:'operator',permissions:[grant.key,sensitive.key],revision:'rev1',
}
const scopes:EffectScope[] = [], drafts = new Map<string,string>()
beforeEach(()=>{
  vi.resetAllMocks()
  drafts.clear()
  vi.stubGlobal('localStorage',{
    getItem:(k:string)=>drafts.get(k)??null,
    setItem:(k:string,v:string)=>drafts.set(k,v),
    removeItem:(k:string)=>drafts.delete(k),
  })
})
afterEach(()=>{
  scopes.splice(0).forEach(s=>s.stop())
  vi.unstubAllGlobals()
})
function setup(target=assistant, options:Partial<GrantProps>={}) {
  const scope=effectScope(), saved=vi.fn(), denied=vi.fn()
  const props=reactive<GrantProps>({token:'session',actor:'chair',group:'lake',name:'湖畔创享会',target:{...target},
    catalog:[grant,extra,sensitive,fees],...options})
  scopes.push(scope)
  const editor=scope.run(()=>useGrantEditor(props,saved,denied))!
  return {editor,props,scope,saved,denied}
}

describe('community administrator permission editor',()=>{
  it('shows saved grants in retention without restoring or clearing an existing local draft',async()=>{
    const writing=setup(appointed)
    writing.editor.toggle(extra)
    writing.scope.stop()
    const pending=new Map(drafts)
    expect(pending.size).toBe(1)
    const {editor}=setup(appointed,{readOnly:true})
    expect(editor.ready.value).toBe(true)
    expect(editor.locked.value).toBe(true)
    expect(editor.form.value.permissions).toEqual(appointed.permissions)
    editor.toggle(extra)
    editor.ask('clear')
    await editor.submit()
    expect(editor.preview.value).toBeUndefined()
    expect(calls.changeDelegate).not.toHaveBeenCalled()
    expect(calls.restore).not.toHaveBeenCalled()
    expect(drafts).toEqual(pending)
  })
  it('presets only regular rights for a new operator and starts an assistant from zero',()=>{
    const {editor}=setup(assistant,{catalog:[grant,extra,{...sensitive,preset:true}]})
    expect(editor.form.value).toEqual({role:'operator',permissions:[grant.key]})
    editor.select('assistant')
    expect(editor.form.value.permissions).toEqual([])
    editor.toggle(extra)
    editor.select('operator')
    expect(editor.form.value.permissions).toEqual([grant.key])
    editor.ask('clear')
    expect(editor.preview.value).toBeUndefined()
  })
  it('does not add or remove sensitive permissions with module controls',()=>{
    const {editor}=setup()
    editor.batch(grant.group,true)
    expect(editor.form.value.permissions).toEqual([grant.key,extra.key])
    editor.toggle(sensitive)
    editor.toggle(fees)
    editor.batch(grant.group,false)
    expect(editor.form.value.permissions).toEqual([sensitive.key,fees.key])
    expect(editor.counts.value).toEqual({regular:0,sensitive:2})
  })
  it('only confirms newly selected sensitive rights, including repeat confirmations after cancelling',async()=>{
    const {editor,saved}=setup(appointed)
    editor.toggle(fees)
    editor.toggle(grant)
    editor.ask('edit')
    expect(editor.preview.value).toMatchObject({added:[fees.label],removed:[grant.label],sensitive:[fees]})
    await editor.submit()
    expect(editor.confirmingRisk.value).toBe(true)
    editor.cancel()
    await editor.submit()
    expect(calls.changeDelegate).not.toHaveBeenCalled()
    editor.ask('edit')
    await editor.submit()
    await editor.submit()
    expect(calls.changeDelegate).not.toHaveBeenCalled()
    await editor.submit(true)
    expect(calls.changeDelegate).toHaveBeenCalledWith('lake',{
      action:'edit',number:'A2',revision:'rev1',role:'operator',permissions:[sensitive.key,fees.key],confirmed:[fees.key],
    })
    expect(saved).toHaveBeenCalledTimes(1)
    expect(drafts.size).toBe(0)
  })
  it('resets an existing grant on every role switch and reconfirms retained sensitive rights',async()=>{
    const {editor}=setup(appointed)
    editor.select('assistant')
    editor.select('operator')
    expect(editor.form.value.permissions).toEqual([])
    editor.select('assistant')
    editor.toggle(sensitive)
    editor.ask('edit')
    await editor.submit()
    expect(calls.changeDelegate).not.toHaveBeenCalled()
    expect(editor.preview.value?.request.confirmed).toEqual([sensitive.key])
  })
  it.each(['clear','remove'] as const)('applies %s to the original role independently of unsaved edits',async action=>{
    const {editor}=setup(appointed)
    editor.select('assistant')
    editor.toggle(fees)
    editor.ask(action)
    expect(editor.preview.value?.removed).toEqual([grant.label,sensitive.label])
    await editor.submit()
    expect(calls.changeDelegate).toHaveBeenCalledWith('lake',{
      action,number:'A2',revision:'rev1',role:'operator',permissions:[],confirmed:[],
    })
  })
  it('locks the confirmed changes, prevents duplicate grants and ignores stale success',async()=>{
    let finish!:()=>void
    calls.changeDelegate.mockReturnValueOnce(new Promise<void>(resolve=>{finish=resolve}))
    const {editor,scope,saved}=setup()
    editor.toggle(extra)
    editor.ask('appoint')
    editor.select('assistant')
    editor.toggle(sensitive)
    const first=editor.submit()
    editor.cancel()
    await editor.submit()
    expect(calls.changeDelegate).toHaveBeenCalledTimes(1)
    expect(calls.changeDelegate).toHaveBeenCalledWith('lake',expect.objectContaining({
      action:'appoint',role:'operator',permissions:[grant.key,extra.key],confirmed:[],
    }))
    scope.stop()
    finish()
    await first
    expect(saved).not.toHaveBeenCalled()
    expect(drafts.size).toBe(1)
  })
  it('does not submit after a community switch or a changed revision',async()=>{
    const {editor,props}=setup(appointed)
    editor.ask('edit')
    props.group='east'
    await editor.submit()
    props.group='lake'
    props.target.revision='rev2'
    await editor.submit()
    expect(calls.changeDelegate).not.toHaveBeenCalled()
  })
  it.each([401,403])('notifies the parent after permission rejection %s',async status=>{
    const {editor,denied}=setup()
    calls.changeDelegate.mockRejectedValueOnce(new OfficeError(status,'无权限'))
    editor.ask('appoint')
    await editor.submit()
    expect(denied).toHaveBeenCalledWith(status)
    expect(editor.locked.value).toBe(true)
  })
  it.each([new OfficeError(409,'已变更'),new OfficeError(503,'请稍后重试'),new Error('offline')])(
    'keeps drafts and requires a list refresh after uncertainty or conflict',async error=>{
      const {editor}=setup()
      calls.changeDelegate.mockRejectedValueOnce(error)
      editor.toggle(extra)
      editor.ask('appoint')
      await editor.submit()
      expect(editor.error.value).toBeTruthy()
      expect(editor.needsReload.value).toBe(true)
      editor.ask('appoint')
      await editor.submit()
      expect(calls.changeDelegate).toHaveBeenCalledTimes(1)
      expect(drafts.size).toBe(1)
    })
  it('allows a fresh confirmation after an explicit validation rejection',async()=>{
    const {editor,saved}=setup()
    calls.changeDelegate.mockRejectedValueOnce(new OfficeError(400,'请核对'))
    editor.toggle(extra)
    editor.ask('appoint')
    await editor.submit()
    expect(editor.error.value).toBe('请核对')
    expect(editor.locked.value).toBe(false)
    expect(drafts.size).toBe(1)
    editor.ask('appoint')
    await editor.submit()
    expect(saved).toHaveBeenCalledTimes(1)
    expect(drafts.size).toBe(0)
  })
  it('isolates drafts by target and revision and asks before restoring the exact match',async()=>{
    const a=setup(appointed)
    a.editor.toggle(extra)
    a.scope.stop()
    setup({...appointed,number:'A3'})
    setup({...appointed,revision:'rev2'})
    setup(assistant)
    setup(appointed,{actor:'other'})
    setup(appointed,{group:'east'})
    expect(calls.restore).not.toHaveBeenCalled()
    calls.restore.mockResolvedValueOnce('confirm')
    const {editor}=setup(appointed)
    expect(editor.ready.value).toBe(false)
    editor.ask('edit')
    expect(editor.preview.value).toBeUndefined()
    await vi.waitFor(()=>expect(editor.ready.value).toBe(true))
    expect(editor.form.value.permissions).toContain(extra.key)
    expect(calls.changeDelegate).not.toHaveBeenCalled()
    calls.restore.mockRejectedValueOnce('cancel')
    const {editor:discard}=setup(appointed)
    await vi.waitFor(()=>expect(discard.ready.value).toBe(true))
    expect(discard.form.value.permissions).toEqual(appointed.permissions)
    expect(drafts.size).toBe(0)
  })
  it('does not trust obsolete draft keys or silently drop existing rights outside the catalog',async()=>{
    setup().editor.toggle(extra)
    calls.restore.mockResolvedValueOnce('confirm')
    const {editor}=setup(assistant,{catalog:[grant]})
    await vi.waitFor(()=>expect(editor.ready.value).toBe(true))
    expect(editor.form.value.permissions).toEqual([grant.key])
    expect(editor.warning.value).toBeTruthy()
    const unavailable=setup(appointed,{catalog:[grant]})
    expect(unavailable.editor.needsReload.value).toBe(true)
    expect(setup(assistant,{catalog:[]}).editor.needsReload.value).toBe(true)
  })
})
