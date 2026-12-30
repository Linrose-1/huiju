import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import * as admin from '../src/services/admin'
import type { OfficeTypes } from '../src/services/office'
import { openingPageSize, type Opening } from '../src/services/community-openings'
import { coreMetrics, quota, trendPoints } from '../src/modules/communities/chair-summary'
import { officeMenu } from '../src/modules/communities/office-menu'

const scopeList:vue.EffectScope[]=[]
afterEach(()=>{
  scopeList.splice(0).forEach(s=>s.stop())
  admin.clearSession()
  vi.unstubAllGlobals()
})
const account={id:'one',role:'super_admin' as const,openingAccess:'review' as const,displayName:'测试',username:'admin',active:true,mustChangePassword:false,createdAt:''}
const sample={id:'record',name:'示例',state:'pending',channel:'self',version:1,reason:null,updatedAt:'2026-12-12T13:21:00Z',memberNumber:'N',applicant:'申请人',contact:'',communityId:null} satisfies Opening
const records={enabled:true,version:1,items:[sample],hasMore:true}
function setup() {
  const sheet=readFileSync(new URL('../src/modules/communities/OpeningsPage.vue',import.meta.url),'utf8')
  const source=sheet.slice(sheet.indexOf('>')+1,sheet.indexOf('</script>'))
  const methods='filter,reset,load,loadPlans,actionLabel,decide,execute,applied,offset,loading,data,error,failedPage,tab,tabs,name,channel,state,reviewing,reason,formError,show,trial,blocked,detail,canReview'
  const code=ts.transpileModule(source+'\nexport { '+methods+' };',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const scope=vue.effectScope()
  scopeList.push(scope)
  const list=vi.fn(),plans=vi.fn(),decide=vi.fn(),success=vi.fn(),refreshOpeningAccess=vi.fn()
  const imports:Record<string,unknown>={
    vue:{...vue,onMounted(){}},
    '../../services/admin':{...admin,adminApi:{refreshOpeningAccess}},
    '../../services/community-openings':{openingPageSize,openingsApi:{list,plans,decide}},
    'element-plus':{ElMessage:{success},ElMessageBox:{confirm:()=>Promise.resolve()}},
  }
  const p={} as {
    reset(key:string):void; filter(key?:string):void;load(offset?:number):Promise<void>;loadPlans():Promise<void>
    actionLabel(row:Opening):string;decide(approve:boolean):void;execute(row:Opening):void
    name:vue.Ref<string>;state:vue.Ref<string>;channel:vue.Ref<string>;tab:vue.Ref<string>
    tabs:vue.ComputedRef<{key:string;label:string}[]>
    applied:vue.Ref<object>;offset:vue.Ref<number>;loading:vue.Ref<boolean>;data:vue.Ref<typeof records|undefined>
    error:vue.Ref<string>;failedPage:vue.Ref<number>;reviewing:vue.Ref<Opening|undefined>;reason:vue.Ref<string>
    formError:vue.Ref<string>;show:vue.Ref<boolean>;trial:vue.Ref<boolean|undefined>
    blocked:vue.Ref<boolean>;detail:vue.Ref<Opening|undefined>;canReview:vue.Ref<boolean>
  }
  scope.run(()=>new Function('require','exports','defineProps','defineEmits',code)(
    (name:string)=>imports[name],p,()=>({}),()=>vi.fn(),
  ))
  return {p,list,plans,decide,success,refreshOpeningAccess}
}
function office() {
  type Row=OfficeTypes['OfficeSummaryDto']
  const sheet=readFileSync(new URL('../src/modules/communities/OfficePage.vue',import.meta.url),'utf8')
  const source=sheet.slice(sheet.indexOf('>')+1,sheet.indexOf('</script>'))
  const methods='actor,selected,active,rows,load,select,error,checkRights,current'
  const code=ts.transpileModule(source+'\nexport { '+methods+' };',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const scope=vue.effectScope()
  scopeList.push(scope)
  const groups=vi.fn(),officeAccess=vi.fn()
  const doc={hidden:true}
  vi.stubGlobal('window',{setInterval:vi.fn(),addEventListener:vi.fn()})
  vi.stubGlobal('document',doc)
  const imports:Record<string,unknown>={
    vue:{...vue,onUnmounted(){}},
    '../../services/office':{officeApi:()=>({groups,officeAccess}),OfficeError:class extends Error {},officeError:()=>'无法加载'},
    './office-menu':{officeMenu},
  }
  const p={} as {
    actor:vue.Ref<{token:string}>;rows:vue.Ref<Row[]>;selected:vue.Ref<Row|undefined>;error:vue.Ref<string>
    load(append?:boolean):Promise<void>;select(row:Row):Promise<void>;active:vue.Ref<string|undefined>
    checkRights():Promise<void>;current:vue.Ref<{key:string}|undefined>
  }
  scope.run(()=>new Function('require','exports',code)((name:string)=>imports[name],p))
  p.actor.value={token:'session'}
  return {p,groups,officeAccess,doc}
}
describe('community desk access',()=>{
  const group:OfficeTypes['OfficeSummaryDto']={communityId:'g',name:'社群',owner:false,role:'assistant',permissions:[],revision:'1',operatingMode:'private',registered:false,joined:true}
  const batch={items:Array.from({length:20},(_,i)=>({...group,communityId:String(i+1)})),hasMore:true}
  const last={items:[{...group,communityId:'21',owner:true,role:'chair',permissions:['board.entry','members.list']}],hasMore:false}
  it('keeps historical rights, catches a service-only change, and clears a stale restriction when switching',async()=>{
    const {p,groups,officeAccess,doc}=office()
    const active={...group,permissions:['members.list','members.export']}
    const retained={...active,restriction:{cause:'试用结束',until:'2027-01-03',status:'保留期'} as const}
    groups.mockResolvedValueOnce({items:[active],hasMore:false}).mockResolvedValueOnce({items:[retained],hasMore:false})
    await p.load()
    doc.hidden=false
    officeAccess.mockResolvedValueOnce(retained)
    await p.checkRights()
    expect(p.selected.value?.restriction).toEqual(retained.restriction)
    expect(p.current.value?.key).toBe('members')
    expect(p.selected.value?.permissions).toEqual(active.permissions)
    expect(officeMenu(retained).flatMap(g=>g.items).map(i=>i.key)).not.toContain('service')
    const archived={...retained,restriction:{...retained.restriction,status:'已归档' as const}}
    expect(officeMenu(archived)).toEqual([])
    expect(officeMenu({...archived,role:'chair'}).flatMap(g=>g.items).map(i=>i.key)).toEqual(['service'])
    const {p:other,groups:choices,officeAccess:check}=office()
    choices.mockResolvedValueOnce({items:[retained,...last.items],hasMore:false})
    await other.load()
    check.mockResolvedValueOnce(active)
    await other.select(other.rows.value[0])
    expect(other.selected.value?.restriction).toBeUndefined()
  })
  it('opens a sole group even without rights and skips a board that has no usable tabs',async()=>{
    const {p,groups}=office()
    groups.mockResolvedValueOnce({items:[group],hasMore:false})
    await p.load()
    expect(p.selected.value?.communityId).toBe('g')
    expect(p.current.value).toBeUndefined()
    groups.mockResolvedValueOnce({items:[{...group,permissions:['board.entry','activity.list']}],hasMore:false})
    await p.load()
    expect(p.current.value?.key).toBe('activity')
  })
  it('requires a choice and verifies the new role before displaying a cached chair dashboard',async()=>{
    const {p,groups,officeAccess}=office()
    groups.mockResolvedValueOnce({items:[group,...last.items],hasMore:false})
    await p.load()
    expect(p.selected.value).toBeUndefined()
    officeAccess.mockResolvedValueOnce({role:'operator',owner:false,permissions:['board.entry','board.tasks'],revision:'2'})
    const switching=p.select(p.rows.value[1])
    expect(p.current.value).toBeUndefined()
    await switching
    expect(p.selected.value?.communityId).toBe('21')
    expect(p.selected.value?.owner).toBe(false)
    expect(p.current.value?.key).toBe('ops')
  })
  it('does not revive a previous selection if a newer refresh removes the group',async()=>{
    const {p,groups,officeAccess}=office()
    groups.mockResolvedValueOnce({items:[group,...last.items],hasMore:false}).mockResolvedValueOnce({items:[group],hasMore:false})
    await p.load()
    let finish!:()=>void
    officeAccess.mockReturnValueOnce(new Promise(resolve=>{finish=()=>resolve(last.items[0])}))
    const switching=p.select(p.rows.value[1])
    await p.load()
    finish()
    await switching
    expect(p.selected.value).toBeUndefined()
    expect(p.current.value).toBeUndefined()
  })
  it('keeps community 21 and its still-authorized screen across reload and falls back within that group on downgrade',async()=>{
    const {p,groups,officeAccess,doc}=office()
    groups.mockResolvedValueOnce(batch).mockResolvedValueOnce(last).mockResolvedValueOnce(batch).mockResolvedValueOnce(last)
    await p.load()
    await p.load(true)
    officeAccess.mockResolvedValueOnce(last.items[0])
    await p.select(p.rows.value[20])
    p.active.value='settings'
    await p.load()
    expect(groups.mock.calls.map(args=>args[0])).toEqual([0,20,0,20])
    expect(p.selected.value?.communityId).toBe('21')
    expect(p.current.value?.key).toBe('settings')
    doc.hidden=false
    const reduced={...group,communityId:'21',revision:'2',permissions:['members.list']}
    officeAccess.mockResolvedValueOnce(reduced)
    groups.mockResolvedValueOnce(batch).mockResolvedValueOnce({items:[reduced],hasMore:false})
    await p.checkRights()
    expect(p.selected.value?.communityId).toBe('21')
    expect(p.current.value?.key).toBe('members')
  })
  it('retries a failed later page without selecting a different group, and requires explicit reselection after removal',async()=>{
    const {p,groups,officeAccess}=office()
    groups.mockResolvedValueOnce(batch).mockResolvedValueOnce(last)
    await p.load()
    await p.load(true)
    officeAccess.mockResolvedValueOnce(last.items[0])
    await p.select(p.rows.value[20])
    p.active.value='settings'
    groups.mockResolvedValueOnce(batch).mockRejectedValueOnce(new Error('unavailable'))
    await p.load()
    expect(p.selected.value).toBeUndefined()
    expect(p.error.value).toBe('无法加载')
    groups.mockResolvedValueOnce(batch).mockResolvedValueOnce(last)
    await p.load()
    expect(p.selected.value?.communityId).toBe('21')
    groups.mockResolvedValue({...batch,hasMore:false})
    await p.load()
    expect(p.current.value).toBeUndefined()
    expect(p.active.value).toBeUndefined()
    await p.load()
    expect(p.selected.value).toBeUndefined()
    officeAccess.mockResolvedValueOnce(batch.items[2])
    await p.select(p.rows.value[2])
    expect(p.selected.value?.communityId).toBe('3')
  })
  const keys=(updates:Partial<typeof group>)=>officeMenu({...group,...updates}).flatMap(g=>g.items.map(i=>i.key))
  it('selects only available work areas and respects title-only and join-only permissions',()=>{
    expect(keys({})).toEqual([])
    expect(keys({permissions:['members.title']})).toEqual(['titles'])
    expect(keys({permissions:['members.join']})).toEqual(['members'])
    expect(keys({permissions:['activity.contact','fees.export','board.summary']})).toEqual([])
    expect(keys({role:'operator',permissions:['board.entry','activity.list','fees.ledger']})).toEqual(['ops','activity','fees'])
  })
  it('reserves owner settings and chair services for the right roles',()=>{
    const permissions=['board.entry','members.list','activity.list','circle.list','fees.follow']
    expect(keys({role:'chair',permissions})).toEqual(['chair','ops','members','activity','circle','fees','titles','admins','service'])
    expect(keys({role:'chair',owner:true,permissions})).toContain('settings')
  })
})
describe('chair dashboard source data',()=>{
  it('uses published events and verified amounts with original precision and preserves missing data',()=>{
    const entries=coreMetrics([
      {label:'成功报名人数',value:'77',area:'activity'},{label:'已核对实收（元）',area:'fees',value:'12345.60'},
      {label:'发布场次',area:'activity',value:'0'},{label:'活跃会员',area:'active',value:'—'},
    ])
    expect(entries.map(r=>r.value)).toEqual(['—','0','¥12,345.60'])
    expect(coreMetrics([])).toEqual([])
  })
  it('keeps server limits and counts separate when over quota or in retention',()=>{
    const seats=quota([{label:'正式在册',value:'12'},{label:'名额上限',value:'11'},{label:'剩余名额',value:'0'}])
    expect(seats).toMatchObject({used:'12',total:11,percent:100,remaining:'0',over:1})
    expect(quota([]).total).toBeUndefined()
  })
  it('tracks renewal, additional seats and retention on each overview pulse even at the same membership count',()=>{
    const metric=(label:string,value:string)=>({label,value,area:'service'})
    const members={label:'正式在册',value:'10'}
    const current=vue.ref([members,metric('名额上限','12'),metric('剩余名额','2'),metric('服务状态','试用中'),metric('服务到期','2027-01-01')])
    const service=vue.computed(()=>quota(current.value))
    expect(service.value).toMatchObject({total:12,remaining:'2',status:'试用中',notices:[]})
    current.value=[members,metric('名额上限','22'),metric('剩余名额','12'),metric('服务状态','付费使用中'),metric('服务到期','2028-01-01')]
    expect(service.value).toMatchObject({total:22,remaining:'12',end:'2028-01-01',notices:[]})
    const alert=metric('服务已结束，请重新开通。','查看订阅')
    current.value=[members,metric('服务状态','保留期'),alert]
    expect(service.value).toMatchObject({status:'保留期',notices:[alert],total:undefined,remaining:undefined})
  })
  it('renders sparse, zero, and multi-day charts without fabricating points',()=>{
    expect(trendPoints([]).line).toEqual([])
    expect(trendPoints([{label:'2026-01-01',value:0}]).line[0]).toMatchObject({tick:true,x:300,y:160})
    const chart=trendPoints(Array.from({length:23},(_,i)=>({label:'2026-12-'+(i+1),value:i})))
    expect(chart.line.filter(p=>p.tick)).toHaveLength(5)
    expect(chart.line.at(-1)?.x).toBe(600)
    expect(chart.levels[0]).toBeGreaterThanOrEqual(22)
  })
})
describe('platform openings',()=>{
  it('removes the reviewer, detail and list immediately on 403 before checking the changed authorization',async()=>{
    admin.session.account={...account,role:'operator'}
    const {p,list,decide,refreshOpeningAccess}=setup()
    let complete!:()=>void
    refreshOpeningAccess.mockImplementationOnce(()=>new Promise<void>(resolve=>{complete=resolve}))
    list.mockResolvedValueOnce(records)
    await p.load()
    p.reviewing.value=p.detail.value=sample
    p.show.value=true
    decide.mockRejectedValueOnce(new admin.AdminRequestError(403,'ADMIN_FORBIDDEN','无审核授权'))
    p.decide(true)
    await vi.waitFor(()=>expect(refreshOpeningAccess).toHaveBeenCalledTimes(1))
    expect(p.blocked.value).toBe(true)
    expect(p.show.value).toBe(false)
    expect(p.reviewing.value).toBeUndefined()
    expect(p.detail.value).toBeUndefined()
    expect(p.data.value).toBeUndefined()
    expect(p.canReview.value).toBe(false)
    admin.session.account.openingAccess='status'
    complete()
    await vi.waitFor(()=>expect(p.blocked.value).toBe(false))
    expect(p.canReview.value).toBe(false)
    expect(p.actionLabel(sample)).toBe('查看详情')
  })
  it('clears data on permission failure, blocks a stale review and deduplicates simultaneous reads',async()=>{
    admin.session.account={...account}
    const {p,list,decide}=setup()
    list.mockResolvedValueOnce(records).mockRejectedValueOnce(new admin.AdminRequestError(403,'ADMIN_FORBIDDEN','无权查看'))
    await Promise.all([p.load(),p.load()])
    expect(list).toHaveBeenCalledTimes(1)
    expect(p.data.value?.items).toHaveLength(1)
    p.reviewing.value=sample
    p.show.value=true
    admin.session.account={...account,role:'operator',openingAccess:'status'}
    p.decide(true)
    expect(decide).not.toHaveBeenCalled()
    await p.load()
    expect(p.show.value).toBe(false)
    expect(p.data.value).toBeUndefined()
  })
  it('does not request plans or financial tabs for progress-only accounts, or offer approvals',async()=>{
    admin.session.account={...account,openingAccess:'status',role:'basic'}
    const {p,list,plans,decide}=setup()
    p.filter('payment')
    p.reset('billing')
    expect(p.tabs.value.map(t=>t.key)).toEqual(['all','pending'])
    await p.loadPlans()
    p.execute(sample)
    p.reviewing.value=sample
    p.decide(true)
    expect(p.actionLabel(sample)).toBe('查看详情')
    expect(list).not.toHaveBeenCalled()
    expect(plans).not.toHaveBeenCalled()
    expect(decide).not.toHaveBeenCalled()
  })
  it('keeps the financial queues inside their entry point, including after search and reset',async()=>{
    admin.session.account={...account}
    const {p,list}=setup()
    list.mockResolvedValue(records)
    const keys=()=>p.tabs.value.map(t=>t.key)
    p.reset('payment')
    expect(keys()).toEqual(['all','pending','payment','refund'])
    for (const key of ['billing','payment','refund','billing']) {
      p.reset(key)
      expect(keys()).toEqual(['billing','payment','refund'])
      expect(p.tab.value).toBe(key)
      expect(p.applied.value).toMatchObject({billing:key==='billing'?'pending':key})
      p.name.value='望江'
      p.filter()
      expect(p.tabs.value[0]?.label).toBe('全部待办')
      expect(p.applied.value).toMatchObject({q:'望江',billing:key==='billing'?'pending':key})
    }
    p.reset('all')
    expect(keys()).toEqual(['all','pending','payment','refund'])
    expect(p.applied.value).toEqual({billing:undefined,state:undefined,q:undefined,channel:undefined})
    await vi.waitFor(()=>expect(p.loading.value).toBe(false))
  })
  it('uses the applied server query on later pages and retries the failed page without replacing previous records',async()=>{
    admin.session.account={...account}
    const {p,list}=setup()
    list.mockResolvedValueOnce(records).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({...records,hasMore:false})
    p.name.value=' 示例 '
    p.channel.value='self'
    p.state.value='active'
    p.filter('refund')
    await vi.waitFor(()=>expect(p.loading.value).toBe(false))
    p.name.value='未提交'
    await p.load(8)
    expect(p.data.value).toEqual(records)
    expect(p.offset.value).toBe(0)
    expect(p.failedPage.value).toBe(8)
    await p.load(p.failedPage.value)
    expect(p.offset.value).toBe(8)
    expect(list.mock.calls.map(args=>args[0])).toEqual([0,8,8])
    expect(list.mock.calls[2][1]).toEqual({q:'示例',channel:'self',state:'active',billing:'refund'})
  })
  it('discards late successful and failed responses, including after a change of identity',async()=>{
    admin.session.account={...account}
    const {p,list}=setup()
    let finish!:(v:unknown)=>void
    list.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce({...records,items:[]})
    const earlier=p.load(16)
    p.reset('pending')
    await vi.waitFor(()=>expect(p.loading.value).toBe(false))
    finish(records)
    await earlier
    expect(p.applied.value).toMatchObject({state:'pending'})
    expect(p.offset.value).toBe(0)
    expect(p.data.value?.items).toEqual([])
    list.mockRejectedValueOnce(new Error('offline'))
    const dropping=p.load()
    admin.clearSession()
    await dropping
    expect(p.error.value).toBe('')
  })
  it('distinguishes records needing subscription actions and approvals',()=>{
    admin.session.account={...account}
    const {p}=setup()
    expect(p.actionLabel(sample)).toBe('审核申请')
    expect(p.actionLabel({...sample,state:'active',billingAction:'payment'})).toBe('核对收款')
    expect(p.actionLabel({...sample,state:'active',billingAction:'recovery'})).toBe('审核恢复')
    expect(p.actionLabel({...sample,state:'active',billingAction:'refund'})).toBe('审核退款')
    expect(p.actionLabel({...sample,state:'active',subscriptionStatus:'免费试点'})).toBe('查看详情')
    expect(p.actionLabel({...sample,state:'awaiting_payment'})).toBe('办理订阅')
  })
  it('blocks duplicate decisions, preserves failed input and refreshes only after success',async()=>{
    admin.session.account={...account}
    const {p,list,decide,success}=setup()
    vi.stubGlobal('location',{origin:'http://localhost'})
    vi.stubGlobal('localStorage',{removeItem:vi.fn(),setItem:vi.fn()})
    p.reviewing.value=sample
    p.show.value=true
    p.decide(false)
    expect(p.formError.value).toContain('原因')
    p.reason.value='补齐资料'
    decide.mockRejectedValueOnce(new Error('未能提交')).mockResolvedValueOnce({})
    list.mockResolvedValueOnce(records)
    p.decide(false)
    p.decide(false)
    await vi.waitFor(()=>expect(p.formError.value).toBeTruthy())
    expect(decide).toHaveBeenCalledTimes(1)
    expect(p.reason.value).toBe('补齐资料')
    expect(p.show.value).toBe(true)
    expect(list).not.toHaveBeenCalled()
    p.decide(false)
    await vi.waitFor(()=>expect(success).toHaveBeenCalledTimes(1))
    expect(list).toHaveBeenCalledTimes(1)
    expect(p.show.value).toBe(false)
  })
})
