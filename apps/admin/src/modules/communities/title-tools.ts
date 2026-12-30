import { onScopeDispose, ref, shallowRef } from 'vue'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'
import { pageSize } from './member-roster'

export type TitleScope = { readOnly?:boolean; group:string; actor:string; name:string; token:string }
export type Person = OfficeTypes['TitleMember']
export { pageSize }
export const assignmentLimit = 100
const sections = [
  { key:'catalog', label:'职务名称' },
  { key:'assign', label:'分配职务' },
  { key:'settings', label:'简称与展示设置' },
  { key:'history', label:'身份历史' },
] as const

export function titleTabs(chair:boolean, permissions:string[]) {
  return sections.filter(tab => tab.key === 'assign' ? permissions.includes('members.title') : chair)
}

export const visibility = {
  registered:'仅本社群在册会员',
  private:'仅本人及本社群管理员',
  platform:'平台会员',
  public:'所有人（含游客）',
} satisfies Record<OfficeTypes['TitleSettings']['scope'],string>

export type ChairCatalog = OfficeTypes['TitlePage'] & {settings:OfficeTypes['TitleSettings'];defaultName:string}
export function completeSettings(rule?:OfficeTypes['TitleCatalogSettings']):rule is OfficeTypes['TitleSettings'] {
  return !!rule && Number.isInteger(rule.version) && rule.version>0 && typeof rule.shortName==='string' &&
    typeof rule.automatic==='boolean' && typeof rule.circle==='boolean' && typeof rule.defaultId==='string' &&
    typeof rule.scope==='string' && Object.hasOwn(visibility,rule.scope)
}
// Assignment-only users receive just the catalog version. Never turn omitted
// fields into defaults or mount a settings draft after a role change.
export function chairCatalog(page:OfficeTypes['TitlePage']):ChairCatalog {
  if (!completeSettings(page.settings) || typeof page.defaultName!=='string') {
    throw new OfficeError(403,'暂时无法读取完整职务设置，请刷新管理权限后重试。')
  }
  return {...page,settings:page.settings,defaultName:page.defaultName}
}
export function titleDraftKey(version:number, id?:string) {
  return (id===undefined?'title-settings':'title-definition.'+(id||'new'))+'.v'+version
}
export function titleSummary(rule:OfficeTypes['TitleSettings'], groupName:string, defaultName:string) {
  return [
    ['社群简称',rule.shortName.trim() || groupName+'（使用全称）'],
    ['身份可见范围',visibility[rule.scope]],
    ['商友圈展示',rule.circle?'开启（遵循身份可见范围）':'关闭'],
    ['入会默认职务',rule.automatic?defaultName:'关闭自动分配'],
  ]
}
export function rejectAccess(e:unknown, denied:(status:number)=>void) {
  if (!(e instanceof OfficeError) || (e.status !== 401 && e.status !== 403)) return false
  denied(e.status)
  return true
}

export function useTitleSave(denied:(status:number)=>void, saved:()=>void) {
  const saving=ref(false), error=ref(''), uncertain=ref(false)
  let active=true
  onScopeDispose(()=>{active=false})
  async function save(request:()=>Promise<unknown>) {
    if (saving.value || !active || uncertain.value) return
    saving.value=true
    error.value=''
    try {
      await request()
      if (!active) return
      saving.value=false
      saved()
    } catch (e) {
      if (active) {
        rejectAccess(e,denied)
        uncertain.value=!(e instanceof OfficeError) || e.status>=500
        error.value=uncertain.value?'未能确认保存结果。请先返回刷新，核对实际职务和设置。':officeError(e)
      }
    } finally {
      saving.value=false
    }
  }
  return {saving,error,uncertain,save}
}

// Keep the previous page visible on pagination failure, never across a changed search or permission.
type List = {items:unknown[]; hasMore:boolean; total?:number}
export function useTitlePages<T extends List>(request:(offset:number, search:string)=>Promise<T>, denied:(status:number)=>void) {
  const data = shallowRef<T>()
  const page = ref(1), busy = ref(false), error = ref('')
  let generation = 0, query = '', target = 1
  onScopeDispose(() => { generation++ })
  async function load(next = 1, search = query):Promise<void> {
    if (busy.value && next===target && search===query) return
    if (query!==search) {
      data.value = undefined
      page.value = 1
      next = 1
    }
    const ticket = ++generation
    busy.value = true
    error.value = ''
    query = search
    target = next
    try {
      const result = await request((next-1)*pageSize, search)
      if (generation!==ticket) return
      if (!result.items.length && next>1) {
        // Somebody may have revoked the last member on this page.
        const last = Math.max(1, Math.ceil((result.total??0)/pageSize))
        return await load(Math.min(next-1,last),search)
      }
      data.value = result
      page.value = next
    } catch(e) {
      if (generation!==ticket) return
      if (rejectAccess(e,denied)) data.value = undefined
      error.value = officeError(e)
    } finally {
      if (generation===ticket) busy.value = false
    }
  }
  return {data,page,busy,error,load,retry:()=>load(target)}
}

export function selectTitle(ids:string[], id:string, primary=false) {
  const rest=ids.filter(key=>key!==id)
  if (primary) return [id,...rest]
  return rest.length===ids.length ? [...ids,id] : rest
}
export function assignment(version:number, people:Person[], ids:string[]):OfficeTypes['Appointment'] {
  return {version, ids:[...ids], targets:people.map(({memberId, revision})=>({memberId,revision}))}
}
export function toggleTarget(selected:Person[], row:Person) {
  if (selected.some(r=>r.memberId===row.memberId)) return selected.filter(r=>r.memberId!==row.memberId)
  return selected.length < assignmentLimit ? [...selected,row] : selected
}
export function appointmentKey(people:Person[], version:number) {
  return 'title-assignment.v'+version+'.'+people.map(p=>p.memberId+':'+p.revision).sort().join('.')
}
export function useOptions(props:{token:string;group:string;catalog:OfficeTypes['TitlePage']}, denied:(status:number)=>void, chairOnly=false) {
  const all=shallowRef(props.catalog.items), more=ref(props.catalog.hasMore), loading=ref(false), failed=ref('')
  let active=true
  onScopeDispose(()=>{active=false})
  async function next() {
    if (!more.value || loading.value) return
    loading.value=true
    failed.value=''
    try {
      const response=await officeApi(props.token).titleCatalog(props.group,all.value.length,100)
      if (!active) return
      if (chairOnly) chairCatalog(response)
      if (response.settings.version!==props.catalog.settings.version || (!response.items.length && response.hasMore)) {
        failed.value='职务目录有更新，请返回并刷新后再试。'
        return
      }
      all.value=all.value.concat(response.items)
      more.value=response.hasMore
    } catch(e) {
      if (!active) return
      if (rejectAccess(e,denied)) all.value=[]
      failed.value=officeError(e)
    } finally {loading.value=false}
  }
  return {all,more,loading,failed,next}
}
export const when = (iso:string) => new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,16).replace('T',' ')
