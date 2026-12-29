<script setup lang="ts">
import { onScopeDispose,ref } from 'vue'
import { useOfficeDraft } from './office-draft'
import { canUpload, money, type Order, type PlanScope, type PlanSend } from './office-plan'
const props=defineProps<{order:Order;scope:PlanScope;send:PlanSend;disabled:boolean}>()
const {id}=props.order.quote
const late=props.order.state==='closed'
const payer=ref(''),error=ref(''),reading=ref(false),image=ref('')
const {ready,warning,clear}=useOfficeDraft(props.scope,
  'payment:'+id+':'+(props.order.proofRevision??'original'),payer,'「'+props.scope.name+'」的订单 '+id+' 还有未提交的付款方信息')
let version=0
onScopeDispose(()=>{version++;image.value=''})
function pick(event:globalThis.Event){
  const sequence=++version
  const input=event.target as globalThis.HTMLInputElement
  const file=input.files?.[0]
  image.value=error.value=''
  reading.value=false
  if(!file) return
  function invalid(){
    if (sequence!==version) return
    input.value=''
    reading.value=false
    error.value='请选择可正常打开的 JPG 或 PNG 图片，文件不超过 2.9 MB，像素不超过 2400 万。'
  }
  if(!['image/jpeg','image/png'].includes(file.type) || file.size>2900000) return invalid()
  reading.value=true
  const reader=new globalThis.FileReader()
  reader.onerror=invalid
  reader.onload=()=>{
    if (sequence!==version) return
    const preview=new globalThis.Image()
    preview.onerror=invalid
    preview.onload=()=>{
      if(sequence!==version) return
      if (preview.naturalWidth*preview.naturalHeight>24000000) return invalid()
      image.value=String(reader.result)
      reading.value=false
    }
    preview.src=String(reader.result)
  }
  reader.readAsDataURL(file)
}
async function submit(){
  if(props.disabled || reading.value || !ready.value || !canUpload(props.order) || id!==props.order.quote.id) return
  const name=payer.value.trim()
  if (!name || !image.value) {error.value='请填写原付款方并选择转账凭证。';return}
  const response=await props.send({command:'proof',id,payer:name,proof:image.value,proofRevision:props.order.proofRevision},
    (late?'补交已关闭订单的凭证，订单不会自动恢复。':'提交凭证，等待平台核款。')+'订单 '+id+' · '+money(props.order.quote.total)+' · '+name)
  if(response) {clear();image.value=''}
}
</script>
<template>
  <fieldset class="plan-voucher" :disabled="disabled || !ready">
    <p v-if="late" class="plan-caution">本单已关闭。仅在已经转账时补交凭证，请勿再次付款。</p>
    <p v-if="order.correction" class="plan-caution">请补正后重新提交。{{order.correction}}</p>
    <div class="plan-actions">
      <label>原付款方<input v-model.trim="payer" maxlength="128" placeholder="填写转账户名"/></label>
      <label>转账凭证<input type="file" accept="image/jpeg,image/png" @change="pick"/></label>
    </div>
    <small>仅限 JPG、PNG，最大 2.9 MB。凭证图片不会存入草稿。</small>
    <p v-if="warning" class="plan-caution">{{warning}}</p>
    <p v-if="error" class="plan-error" role="alert">{{error}}</p>
    <div class="plan-actions">
      <img v-if="image" :src="image" alt="本次待提交的转账凭证">
      <button class="daily-button primary" :disabled="reading" @click="submit">
        {{reading?'正在读取…':order.correction?'重新提交凭证':late?'补交转账凭证':'上传转账凭证'}}
      </button>
    </div>
  </fieldset>
</template>
