import { computed,onScopeDispose,ref,watch } from 'vue'
import { officeApi,officeError,OfficeError,type OfficeTypes } from '../../services/office'

export type MemberScope={readOnly?:boolean;group:string;name:string;actor:string;token:string;permissions:string[]}
export type Person=OfficeTypes['WorkRow']
type Page=OfficeTypes['WorkPage']
type Source='members.list'|'members.profile'|'members.revoke'|'members.remove'|'members.register'
type Filter='all'|'registered'|'ordinary'
export const pageSize=8

// A manager may only have one of the old action queues. Never broaden that
// queue to the full directory, or add up overlapping lists.
export function rosterSources(permissions:string[]) {
  const can=(key:string)=>permissions.includes(key)
  const sources:{section:Source;filter:Filter;label:string}[]=[]
  if (can('members.list') || can('members.profile')) {
    const section=can('members.list')?'members.list':'members.profile'
    sources.push({section,filter:'all',label:'全部'},{section,filter:'registered',label:'正式在册'},
      {section,filter:'ordinary',label:'普通成员'})
  } else {
    if(can('members.revoke')) sources.push({section:'members.revoke',filter:'registered',label:'正式在册'})
    if(can('members.register')||can('members.remove')) sources.push({
      section:can('members.register')?'members.register':'members.remove',filter:'ordinary',label:'普通成员'})
  }
  return sources
}
export function cell(page:Page,row:Person,label:string) {
  return row.cells[page.columns.indexOf(label)]
}
export function pages(current:number,total:number,size=pageSize) {
  const count=Math.ceil(total/size)
  const edge=current<4?1:Math.min(current-1,count-2)
  return Array.from(new Set([1,edge,edge+1,edge+2,count])).filter(i=>i>0 && i<=count).sort((a,b)=>a-b)
}
export function counts(page:Page|undefined,filter:Filter) {
  if (page?.total==null) return
  if (filter==='all') return page.total
  if (page.registered==null) return
  return filter==='registered'?page.registered:page.total-page.registered
}
export function useRoster(props:MemberScope,denied:(status:number)=>void) {
  const client=officeApi(props.token)
  const sources=rosterSources(props.permissions)
  const source=ref(sources[0]!)
  const list=ref<Page>(),details=ref<Page>()
  const term=ref(''),search=ref(''),page=ref(1),retry=ref(1)
  const loading=ref(false),error=ref(''),selected=ref(''),detailError=ref('')
  const total=computed(()=>counts(list.value,source.value.filter))
  const person=computed(()=>details.value?.items.find(item=>item.id===selected.value))
  const query=computed(()=>({
    section:source.value.section,search:term.value||undefined,
    qualification:source.value.filter==='all'?undefined:source.value.filter,
  }))
  let timer:ReturnType<typeof globalThis.setTimeout>|undefined
  let sequence=0,detailSeq=0
  function close() {
    detailSeq++
    selected.value=detailError.value=''
    details.value=undefined
  }
  function forbidden(err:unknown) {
    if (!(err instanceof OfficeError) || ![401,403].includes(err.status)) return false
    close()
    sequence++
    loading.value=false
    list.value=undefined
    error.value=officeError(err)
    denied(err.status)
    return true
  }
  async function load(next=1,reset=false) {
    const id=++sequence
    if (reset) {list.value=undefined;page.value=1}
    loading.value=true
    error.value=''
    retry.value=next
    try {
      const result=await client.officeWork(props.group,{...query.value,offset:(next-1)*pageSize,limit:pageSize})
      if(id!==sequence) return
      if (!result.items.length && next>1) {
        const remaining=counts(result,source.value.filter)??0
        return void load(Math.max(1,Math.min(next-1,Math.ceil(remaining/pageSize))))
      }
      list.value=result
      page.value=next
    } catch(e) {
      if (id===sequence && !forbidden(e)) error.value=officeError(e)
    } finally {if(id===sequence) loading.value=false}
  }
  function choose(option:typeof source.value) {
    globalThis.clearTimeout(timer)
    if (source.value.filter===option.filter && term.value===search.value.trim() && (loading.value||list.value)) return
    source.value=option
    term.value=search.value.trim()
    void load(1,true)
  }
  function apply() {choose(source.value)}
  watch(search,()=>{
    globalThis.clearTimeout(timer)
    if (term.value!==search.value.trim()) timer=globalThis.setTimeout(apply,260)
  })
  function reload(reset=false) {
    globalThis.clearTimeout(timer)
    const changed=term.value!==search.value.trim()
    term.value=search.value.trim()
    return load(reset||changed?1:page.value,changed||reset)
  }
  async function detail(target:string) {
    const id=++detailSeq
    selected.value=target
    details.value=undefined
    detailError.value=''
    try {
      const section=props.permissions.includes('members.profile')?'members.profile':source.value.section
      const result=await client.officeWork(props.group,{section,target,offset:0,limit:1})
      if(id!==detailSeq) return
      if (!result.items.some(row=>row.id===target)) {
        detailError.value='这名成员已不在当前名单，请关闭后刷新。'
        return
      }
      details.value=result
    } catch(e) {if(id===detailSeq && !forbidden(e)) detailError.value=officeError(e)}
  }
  const exportColumns=computed(()=>list.value?.columns.filter(c=>c!=='身份（主要在前）')??[])
  async function download(format:'excel'|'image',fields:number[]) {
    try {
      const result=await client.officeWork(props.group,{...query.value,section:'members.list',offset:0,limit:100,download:true,
        format,fields,expected:exportColumns.value})
      return {columns:result.columns,cells:result.items.map(r=>r.cells),file:result.file}
    } catch(e) {forbidden(e);throw e}
  }
  onScopeDispose(()=>{sequence++;detailSeq++;globalThis.clearTimeout(timer)})
  return {source,sources,list,details,selected,person,detailError,search,term,page,retry,loading,error,total,
    apply,choose,load,reload,detail,close,forbidden,exportColumns,download}
}
