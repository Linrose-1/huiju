<script setup lang="ts">
import { computed,ref } from 'vue'
import { useOfficeDraft } from './office-draft'
import { channelLabel, money, refundImpact, refundOptions, refundSource, reviewLabel, type Plan, type PlanSend,
  type PlanScope,type Refund } from './office-plan'

const props=defineProps<{scope:PlanScope;data:Plan;send:PlanSend;disabled:boolean}>()
const rights=computed(()=>refundOptions(props.data))
const current=computed(()=>rights.value.withdraw)
const preview=ref<Refund>(),problem=ref(''),supplement=ref<string>()
const form=ref({reason:'',disputed:false})
const key=['recovery',props.data.current?.id,props.data.next?.id,current.value?.id].join(':')
const {ready,warning,clear}=useOfficeDraft(props.scope,key,form,'「'+props.scope.name+'」还有未提交的服务申请说明')
const blocked=computed(()=>!ready.value || props.disabled)
async function calculate(kind:'future'|'whole',id?:string) {
  if (blocked.value || (id?id!==rights.value.supplement?.id:!rights.value[kind])) return
  problem.value=''
  preview.value=undefined
  const result=await props.send({command:'refundPreview',kind,id})
  if (result?.refund?.kind===kind) {
    supplement.value=id
    preview.value=result.refund
  }
}
async function submit() {
  const q=preview.value
  if (blocked.value || !q?.parts.length || (q.kind!=='whole' && q.kind!=='future')) return
  const id=supplement.value
  if (id?id!==rights.value.supplement?.id:!rights.value[q.kind]) return
  const reply=await props.send({command:id?'supplement':'request',id,kind:q.kind,fingerprint:q.fingerprint,
    disputed:!id && form.value.disputed,reason:form.value.reason.trim()||undefined},
    (id?'补充退订明细':reviewLabel(q.kind))+'，本次核算 '+money(q.total)+'。'+refundImpact(q.kind)+
    (!id && form.value.disputed?'将提交人工审核。':''))
  if(reply) finish()
}
function finish() {
  clear()
  form.value={reason:'',disputed:false}
  preview.value=undefined
  supplement.value=undefined
}
async function restore(){
  if (blocked.value || !rights.value.restore) return
  if(!form.value.reason.trim()){problem.value='请填写申请恢复的原因。';return}
  const reply=await props.send({command:'restore',reason:form.value.reason.trim()},'提交归档恢复申请，等待平台核实归属和数据可恢复性。审核通过后仍需重新办理套餐。')
  if(reply) finish()
}
async function withdraw(){
  const request=current.value
  if (blocked.value || !request) return
  const reply=await props.send({command:'withdraw',id:request.id,reason:form.value.reason.trim()||undefined},
    '撤回 '+request.requested+' 的「'+reviewLabel(request.kind)+'」申请。'+(request.kind==='future'?'下期服务将按原安排生效。':''))
  if(reply) finish()
}
</script>
<template>
  <section v-if="rights.whole || rights.restore || current" class="desk-card plan-box">
    <h2>{{rights.restore || current?.kind==='restore'?'归档恢复':'退订与退款'}}</h2>
    <p v-if="warning" class="plan-caution">{{warning}}</p>
    <fieldset :disabled="blocked">
      <p v-if="current" class="plan-caution">{{current.requested}} 提交的「{{reviewLabel(current.kind)}}」正在审核。{{current.kind==='whole'?'若审核期间有新增到账，请再次核对明细。':''}}</p>
      <p v-else-if="rights.restore">请说明需要恢复的原因，平台核实归属和数据可恢复性后处理。审核前请勿付款。</p>
      <p v-else class="plan-note">先核算可退金额，查看每笔原订单的退费明细。核算不会发起退订。</p>
      <label class="plan-reason">办理说明<input v-model="form.reason" maxlength="200" :placeholder="rights.restore?'请填写申请恢复原因':'选填，说明申请原因或争议事项'"/></label>
      <p v-if="problem" class="plan-error" role="alert">{{problem}}</p>
      <div v-if="!preview" class="plan-actions">
        <button v-if="rights.future" class="daily-button" @click="calculate('future')">核算取消下期</button>
        <button v-if="rights.whole" class="daily-button" @click="calculate('whole')">核算整体退订</button>
        <button v-if="rights.restore" class="daily-button" @click="restore">申请恢复</button>
        <button v-if="rights.supplement" class="daily-button" @click="calculate('whole',rights.supplement.id)">核对新增到账</button>
        <button v-if="current" class="daily-button" @click="withdraw">撤回申请</button>
      </div>
      <div v-else class="plan-edit">
        <h3>{{supplement?'补充新增到账':reviewLabel(preview.kind)}} · 本次可退 {{money(preview.total)}}</h3>
        <p v-if="!preview.parts.length">没有可补充的订单明细。</p>
        <div v-for="part in preview.parts" :key="part.order" class="plan-line">
          <div class="refund-head">
            <b>{{refundSource(data.orders,part.order)}} · {{channelLabel(part.channel)}}</b>
            <b>可退 {{money(part.amount)}}</b>
          </div>
          <p>实付 {{money(part.paid)}} · 剩 {{part.remaining}} / {{part.duration}} 天 · {{part.explanation}}</p>
          <small>订单号 {{part.order}}</small>
        </div>
        <p class="plan-caution">{{refundImpact(preview.kind)}}</p>
        <label v-if="!supplement" class="plan-check"><input type="checkbox" v-model="form.disputed"/>有争议，转人工审核</label>
        <div class="plan-actions">
          <button v-if="preview.parts.length" class="daily-button danger" @click="submit">{{supplement?'确认补充明细':'确认申请'}}</button>
          <button class="daily-button" @click="preview=undefined">返回</button>
        </div>
      </div>
    </fieldset>
  </section>
</template>
