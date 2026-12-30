import { computed, onScopeDispose, ref, watch } from 'vue'
import { officeApi, officeError, OfficeError, type OfficeTypes } from '../../services/office'

type Chair = OfficeTypes['ChairDto']
type ChairAction = OfficeTypes['ChairInput']['action']
type Handover = OfficeTypes['HandoverDto']
type Reply = OfficeTypes['HandoverReply']['action']
type Target = Pick<Chair, 'name'|'number'>
export type ChairScope = { readOnly?:boolean; token:string; group:string; owner:boolean; name:string; actorName:string; active:boolean }
const size = 4

export function expired(row:Handover, now:number) {
  return row.state === 'invited' && Date.parse(row.expiresAt) <= now
}

export function canReply(row:Handover, action:Reply, now:number) {
  if (row.state !== 'invited' || expired(row, now)) return false
  return action === 'withdraw' ? !row.manual && !row.recipient : row.recipient
}

export function inboxSections(items:Handover[], now:number) {
  const groups = [
    { label:'待我接收', rows:[] as Handover[] },
    { label:'我发出的交接', rows:[] as Handover[] },
    { label:'平台协助交接', rows:[] as Handover[] },
    { label:'历史记录', rows:[] as Handover[], history:true },
  ]
  for (const row of items) {
    if (expired(row,now)) groups[3]!.rows.push({ ...row,state:'expired' })
    else if (row.state === 'invited' && row.recipient) groups[0]!.rows.push(row)
    else if (row.state === 'review' || (row.state === 'invited' && row.manual)) groups[2]!.rows.push(row)
    else if (row.state === 'invited') groups[1]!.rows.push(row)
    else groups[3]!.rows.push(row)
  }
  return groups.filter(group => group.rows.length)
}

export function useChairs(scope:ChairScope, denied:(status:number)=>void, changed:(action:ChairAction)=>void) {
  const data=ref<OfficeTypes['ChairsDto']>(), page=ref(1), retry=ref(1)
  const loading=ref(false), writing=ref(false), busy=computed(()=>loading.value || writing.value)
  const error=ref(''), choosing=ref(false), dialogError=ref(''), password=ref('')
  const dialog=ref<{ action:ChairAction; person:Target }>(), confirming=ref(false)
  const canManage=computed(()=>!scope.readOnly && !!data.value && scope.active && scope.owner && !busy.value && !error.value)
  let sequence=0
  function resetDialog() {
    password.value=''
    choosing.value=false
    confirming.value=false
    dialogError.value=''
    dialog.value=undefined
  }
  function invalidate(status:number,message='当前可用权限有变动，请刷新后重新核对。') {
    sequence++
    data.value=undefined
    error.value=message
    loading.value=writing.value=false
    resetDialog()
    denied(status)
  }
  function unauthorized(e:unknown) {
    if (!(e instanceof OfficeError) || (e.status!==401 && e.status!==403)) return false
    invalidate(e.status,officeError(e))
    return true
  }
  async function load(next=page.value, replace=false) {
    // A withdrawal supersedes any list read started before the reply.
    if (!scope.active || writing.value || (loading.value&&!replace) || choosing.value || dialog.value) return
    const id=++sequence
    loading.value=true
    retry.value=next
    error.value=''
    try {
      const result=await officeApi(scope.token).chairs(scope.group,(next-1)*size,size)
      if (id!==sequence) return
      if (result.items.some(row=>row.self && row.owner!==scope.owner)) return invalidate(403)
      // The only chair on the last page may just have been removed.
      if (!result.items.length && next>1) {
        loading.value=false
        return void load(Math.max(1,Math.min(next-1,Math.ceil(result.total/size))))
      }
      data.value=result
      page.value=next
    } catch(e) {
      if (id===sequence && !unauthorized(e)) error.value=officeError(e)
    } finally { if (id===sequence) loading.value=false }
  }
  function choose(action:ChairAction, person:Target) {
    if (!canManage.value || dialog.value) return
    if (action==='transfer' && data.value?.pendingNumber) return
    if (action!=='appoint') {
      const row=data.value?.items.find(item=>item.number===person.number)
      if (!row || row.owner || row.self) return
      person=row
    }
    resetDialog()
    dialog.value={action,person}
  }
  async function submit() {
    if (!dialog.value || !canManage.value) return
    const {action,person}=dialog.value
    if (action==='transfer') {
      if (!password.value || data.value?.pendingNumber) return
      if (!confirming.value) { confirming.value=true;return }
    }
    const id=sequence
    writing.value=true
    dialogError.value=''
    try {
      await officeApi(scope.token).changeChair(scope.group,{
        action,number:person.number,...(action==='transfer'?{password:password.value}:{}),
      })
    } catch(e) {
      if (id!==sequence) return
      // A wrong password is a failed identity check, not a lost community role.
      if (e instanceof OfficeError && e.code==='HANDOVER_IDENTITY') {
        dialogError.value=officeError(e)
        confirming.value=false
      } else if (e instanceof OfficeError && e.code==='CHAIR_REQUIRED') {
        resetDialog()
        error.value=officeError(e)
      } else if (!unauthorized(e)) {
        resetDialog()
        error.value=e instanceof OfficeError && e.status<500
          ? officeError(e)
          : '暂时无法确认操作结果。请先刷新名单，交接进度请在「我的交接通知」核对。'
      }
      return
    } finally {
      if (id===sequence) { password.value=''; writing.value=false }
    }
    if (id!==sequence) return
    resetDialog()
    const updatedPage=action==='appoint' ? Math.ceil(((data.value?.total??0)+1)/size) : page.value
    void load(updatedPage)
    changed(action)
  }
  watch(()=>[scope.group,scope.token,scope.owner,scope.active] as const,(current,previous)=>{
    if (!previous || previous[0]!==current[0] || previous[1]!==current[1]) page.value=1
    sequence++
    resetDialog()
    data.value=undefined
    error.value=''
    loading.value=writing.value=false
    if (scope.active) void load()
  },{immediate:true})
  onScopeDispose(()=>{sequence++;resetDialog()})
  return {size,page,data,retry,loading,writing,busy,error,dialog,dialogError,choosing,confirming,password,
    canManage,choose,submit,load,resetDialog,invalidate}
}
