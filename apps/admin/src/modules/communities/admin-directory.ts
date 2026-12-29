import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { OfficeError, officeError, type OfficeTypes } from '../../services/office'

type Directory=OfficeTypes['DelegatePage']
type Role=OfficeTypes['DelegateDto']['role']
export function roleCount(list:Directory,role?:Role){
  if(!role)return list.total
  return role==='operator'?list.operators:list.total-list.operators
}
export function permissionSummary(row:OfficeTypes['DelegateDto'],catalog:Directory['catalog']){
  const keys=new Set(row.permissions)
  const sensitive=catalog.filter(r=>r.sensitive&&keys.has(r.key)).length
  return {sensitive,normal:catalog.filter(r=>!r.sensitive&&keys.has(r.key)).length}
}
export function eventCount(value:string,n?:number){return n===undefined?value:n+' 项'}
export function eventTime(value:string){
  const d=new Date(value)
  return Number.isFinite(d.getTime())?new Date(d.getTime()+8*3600000).toISOString().slice(0,16).replace('T',' '):'—'
}
type List={total:number;items:unknown[]}
export function useAdminList<T extends List>(size:number,read:(offset:number,limit:number,query:string,role?:Role)=>Promise<T>,
  denied:(status:number)=>void,count:(result:T,role?:Role)=>number=result=>result.total){
  const data=shallowRef<T>(),page=ref(1),search=ref(''),role=ref<Role>(),error=ref(''),busy=ref(false)
  const total=computed(()=>data.value?count(data.value,role.value):0)
  const term=computed(()=>search.value.trim())
  let seq=0,attempt=1,active=true,timer:ReturnType<typeof setTimeout>|undefined
  let pending=''
  function invalidate(){
    clearTimeout(timer)
    pending=''
    seq++
    data.value=undefined
    error.value=''
    page.value=1
    busy.value=false
    attempt=1
  }
  async function load(next=page.value){
    clearTimeout(timer)
    const key=JSON.stringify([next,term.value,role.value])
    if(!active||pending===key)return
    const request=++seq
    pending=key
    attempt=next
    busy.value=true
    error.value=''
    try{
      const res=await read((next-1)*size,size,term.value,role.value)
      if(seq!==request)return
      if(!res.items.length && next>1){
        const last=Math.max(1,Math.ceil(count(res,role.value)/size))
        if(last<next)return void load(last)
      }
      data.value=res
      page.value=next
    }catch(e){
      if(seq!==request)return
      if(e instanceof OfficeError && [401,403].includes(e.status)){
        invalidate()
        denied(e.status)
      }
      error.value=officeError(e)
    }finally{
      if(seq===request){busy.value=false;pending=''}
    }
  }
  watch(term,()=>{
    invalidate()
    busy.value=true
    timer=setTimeout(()=>void load(1),260)
  },{flush:'sync'})
  function filter(next?:Role){
    if(role.value===next)return
    role.value=next
    invalidate()
    void load(1)
  }
  onScopeDispose(()=>{active=false;invalidate()})
  return {data,page,search,role,total,busy,error,load,filter,invalidate,retry:()=>load(attempt)}
}
