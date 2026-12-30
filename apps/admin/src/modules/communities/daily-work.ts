import { onScopeDispose, ref, shallowRef } from 'vue'
import { officeApi, officeError, OfficeError, type OfficeTypes } from '../../services/office'

export type DailyScope = { readOnly?:boolean; actor:string; group:string; name:string; permissions:string[]; token:string }
export type DailyArea = 'activity'|'circle'|'fees'
export type WorkQuery = Pick<OfficeTypes['WorkInput'],'section'|'activity'|'status'|'upcoming'>
export type DailyRow = OfficeTypes['WorkRow']
export type WorkResult = OfficeTypes['WorkPage']
export type Action = Extract<OfficeTypes['WorkAction']['action'],
  'unpublish'|'restore'|'hideComment'|'hideReview'|'removePost'|'restorePost'>
export type Moderation = {action:Action; id:string; title:string; excerpt?:string}
type Choice = {section:WorkQuery['section']; label:string}

export function dailyTabs(area:DailyArea, rights:string[]) {
  const items:Choice[]=[]
  const add=(section:Choice['section'], label:string, right:string=section)=>{
    if (rights.includes(right)) items.push({section,label})
  }
  if (area==='activity') {
    const main=(['activity.list','activity.roster','activity.moderate'] as const).find(k=>rights.includes(k))
    if (main) add(main,'活动列表')
    add('activity.feedback','活动评论')
    add('reviews','活动点评','activity.feedback')
  } else if (area==='circle') {
    add('circle.list','全部帖子')
    add('circle.review','内容核查')
    add('circle.moderate','违规处置')
  } else {
    add('fees.review','缴费审核')
    add('fees.follow','会费跟进')
    add('fees.ledger','会费明细')
    add('fees.settings','会费与收款')
  }
  return items
}
export const filters=[
  {key:'active',label:'有效报名'}, {key:'cancelled',label:'已取消'}, {key:'all',label:'全部报名'},
] as const

export function moderationFor(row:DailyRow, section:WorkQuery['section'], permissions:string[]):Moderation|undefined {
  const [title,content,status]=row.cells
  if (section==='activity.feedback'||section==='reviews') {
    if (!permissions.includes('activity.feedback')) return
    return {id:row.id,title:title||'活动',excerpt:content,action:section==='reviews'?'hideReview':'hideComment'}
  }
  if (status!=='已下架' && status!=='正常') return
  const removed=status==='已下架'
  if (section.startsWith('circle.') && permissions.includes('circle.moderate')) {
    return {id:row.id,title:title||'帖子',action:removed?'restorePost':'removePost'}
  }
  if (section.startsWith('activity.') && permissions.includes('activity.moderate')) {
    return {id:row.id,title:title||'活动',action:removed?'restore':'unpublish'}
  }
}
export function timeSpan(row:DailyRow) {
  const start=row.cells[1],end=row.cells[3]
  if (!start || start==='—') return '—'
  const tail=end && end!=='—' ? ' – '+(start.slice(0,10)===end.slice(0,10)?end.slice(11,16):end.slice(0,16)) : ''
  return start.slice(0,16)+tail
}

export function accessError(err:unknown, denied:(status:number)=>void) {
  if (err instanceof OfficeError && (err.status===401 || err.status===403)) {
    denied(err.status)
    return true
  }
  return false
}

// Each query owns its cursor. Failed page changes keep the old page and retry exactly the requested offset.
export function useWorkList(scope:DailyScope, size:number, denied:(status:number)=>void) {
  const api=officeApi(scope.token)
  const data=shallowRef<WorkResult>(), busy=ref(false), error=ref(''), page=ref(1)
  let serial=0, current:WorkQuery|undefined, retryPage=1, pending='', disposed=false
  function reset() {
    serial++
    busy.value=false
    pending=error.value=''
    page.value=retryPage=1
    data.value=undefined
    current=undefined
  }
  onScopeDispose(()=>{disposed=true;reset()})
  async function load(query:WorkQuery|undefined=current, next=page.value):Promise<void> {
    if (disposed || !query || next<1 || !Number.isInteger(next)) return
    const key=JSON.stringify([query,next])
    if (key===pending) return
    if (JSON.stringify(current)!==JSON.stringify(query)) reset()
    const request=++serial
    current={...query}
    retryPage=next
    busy.value=true
    pending=key
    error.value=''
    try {
      const result=await api.officeWork(scope.group,{...query,offset:(next-1)*size,limit:size})
      if (request!==serial) return
      if (result.hasMore && !result.items.length) throw new Error('无效分页')
      if (next>1 && !result.items.length) return void await load(query,next-1)
      page.value=next
      data.value=result
    } catch (err) {
      if (request!==serial) return
      if (accessError(err,denied)) reset()
      error.value=officeError(err)
    } finally {
      if (request===serial) { busy.value=false;pending='' }
    }
  }
  return {data,busy,error,page,size,load,reset,retry:()=>load(current,retryPage),flip:(next:number)=>load(current,next)}
}

export function rosterCells(row:DailyRow) {
  // Status, registration time and arrival time always follow every authorized custom answer.
  const cells=row.cells
  return { number:cells[0],name:cells[1],attendance:cells[2],title:cells[3],
    status:cells.at(-3), time:cells.at(-2)?.slice(0,16), arrival:cells.at(-1)?.slice(0,16)||'—' }
}
export function rosterFields(result:WorkResult,row:DailyRow) {
  return result.columns.slice(4,-3).map((label,i)=>({label,value:row.cells[i+4]||'—'}))
}
export function exportFields(columns:string[],list:boolean) {
  return columns.filter((_,i)=>!list || i!==3)
}
