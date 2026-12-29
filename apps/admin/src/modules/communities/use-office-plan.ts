import { onScopeDispose, ref, shallowRef } from 'vue'
import { ElMessageBox } from 'element-plus'
import { officeApi, officeError, OfficeError } from '../../services/office'
import { resultMessage, type Plan, type PlanScope, type PlanSend } from './office-plan'

const size=10
// Order history and review history share one cursor. Paging must not replace the
// current order with an older bank slip or hide a pending withdrawal.
export function useOfficePlan(scope:PlanScope,denied:(status:number)=>void) {
  const api=officeApi(scope.token)
  const data=shallowRef<Plan>(),records=shallowRef<Plan>(),page=ref(1)
  const error=ref(''),notice=ref(''),historyError=ref(''),busy=ref(false),uncertain=ref(false)
  let active=true,retryPage=1
  onScopeDispose(()=>{active=false})
  function failed(e:unknown,history:boolean,write=false) {
    if (!active) return
    if (e instanceof OfficeError && (e.status===401 || e.status===403)) {
      data.value=records.value=undefined
      denied(e.status)
    }
    if (history) {historyError.value=officeError(e);return}
    uncertain.value=uncertain.value || (write && (!(e instanceof OfficeError) || e.status===409 || e.status>=500))
    error.value=officeError(e)+(uncertain.value?'。请先刷新核对办理记录，勿重复提交。':'')
  }
  const send:PlanSend=async (body,confirmation)=>{
    const write=!['preview','refundPreview','view'].includes(body.command)
    if (busy.value || !active || (write && (!confirmation || uncertain.value))) return
    busy.value=true
    try {
      if (write) {
        const confirmed=await ElMessageBox.confirm(scope.name+' · '+confirmation,'请再次核对',{
          confirmButtonText:'确认',cancelButtonText:'返回',closeOnClickModal:false,dangerouslyUseHTMLString:false,
        }).then(()=>true,()=>false)
        if (!confirmed || !active) return
      }
      error.value=notice.value=''
      const response=await api.subscription(scope.group,{...body,offset:0,limit:size})
      if (!active) return
      if (write || body.command==='view') {
        data.value=records.value=response
        page.value=1
        historyError.value=''
        uncertain.value=false
        notice.value=resultMessage(body.command,response)
      }
      return response
    } catch(e) {
      failed(e,false,write)
    } finally { if (active) busy.value=false }
  }
  async function flip(target:number) {
    if (!active || busy.value || !Number.isInteger(target) || target<1 || !data.value) return
    busy.value=true
    retryPage=target
    historyError.value=''
    try {
      const result=await api.subscription(scope.group,{command:'view',offset:(target-1)*size,limit:size})
      if (!active) return
      if (result.owner!==data.value.owner) {
        data.value=records.value=undefined
        denied(403)
        return
      }
      records.value=result
      page.value=target
    } catch(e) {failed(e,true)}
    finally { if (active) busy.value=false }
  }
  return { data,records,page,flip,retry:()=>flip(retryPage),size,send,refresh:()=>send({command:'view'}),
    error,notice,historyError,busy,uncertain }
}
