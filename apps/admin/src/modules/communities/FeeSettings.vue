<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { officeApi, officeError, OfficeError, type OfficeTypes } from '../../services/office'
import { accessError, type DailyScope, type WorkResult } from './daily-work'
import { useOfficeDraft } from './office-draft'
import { amountCents, currentFee, feeText } from './fee-form'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<{scope:DailyScope; page:WorkResult}>()
const emit=defineEmits<{saved:[];refresh:[];denied:[status:number]}>()
const initial=currentFee(props.page)
const form=ref({...initial})
// Never persist the receiving QR itself. Ask for the file again when restoring a draft.
const {warning,ready,clear}=useOfficeDraft(props.scope,'fees.settings',form,'「'+props.scope.name+'」还有未保存的会费设置')
const upload=ref<OfficeTypes['OfficeFeeInput']['qr']>()
const picker=ref<globalThis.HTMLInputElement>()
const saving=ref(false), choosing=ref(false), confirm=ref(false), error=ref(''), conflict=ref(false)
const paid=computed(()=>form.value.mode==='paid')
const busy=computed(()=>!!props.scope.readOnly || saving.value || choosing.value || !ready.value)
const changed=computed(()=>JSON.stringify(form.value)!==JSON.stringify(initial))
const fee=computed(()=>paid.value?amountCents(form.value.amount):0)
const code=computed(()=>upload.value?'data:'+upload.value.mimeType+';base64,'+upload.value.base64:props.page.qr)
let active=true
onScopeDispose(()=>{active=false})
function undo() {
  if (busy.value) return
  upload.value=undefined
  form.value={...initial}
  clear()
  error.value=''
}
function pick(e:globalThis.Event) {
  const field=e.target as globalThis.HTMLInputElement
  const file=field.files?.[0]
  field.value=''
  if (!file || busy.value) return
  error.value=''
  if (!['image/jpeg','image/png'].includes(file.type) || file.size>2097152) {
    error.value='请选择 2 MB 以内的 PNG 或 JPG 收款码。';return
  }
  choosing.value=true
  const reader=new globalThis.FileReader()
  const failed=()=>{if(active){choosing.value=false;error.value='图片无法读取，请重新选择。'}}
  reader.onerror=failed
  reader.onload=()=>{
    if (!active) return
    const preview=new globalThis.Image()
    preview.onerror=failed
    preview.onload=()=>{
      if (!active) return
      const data=String(reader.result).split(',')[1]
      if (!data || preview.naturalWidth*preview.naturalHeight>16000000) return failed()
      upload.value={mimeType:file.type==='image/png'?'image/png':'image/jpeg',base64:data}
      form.value.replace=true
      choosing.value=false
    }
    preview.src=String(reader.result)
  }
  reader.readAsDataURL(file)
}
function review() {
  if (busy.value || conflict.value || !changed.value) return
  error.value=''
  if (form.value.mode!=='free' && !paid.value) error.value='请选择会员入会方式。'
  else if (paid.value && !fee.value) error.value='请输入 0.01 至 21474836.47 元的会费，最多两位小数。'
  else if (paid.value && form.value.replace && !upload.value) error.value='请重新选择草稿中的收款码，或撤销更改。'
  else confirm.value=true
}
async function save() {
  if (!confirm.value || busy.value || !active || conflict.value || fee.value===undefined) return
  saving.value=true
  const input:OfficeTypes['OfficeFeeInput']={version:initial.version,mode:paid.value?'paid':'free',
    amountCents:fee.value,instructions:paid.value?form.value.instructions.trim():'',qr:paid.value?upload.value:undefined}
  try {
    await officeApi(props.scope.token).officeFee(props.scope.group,input)
    if (!active) return
    clear()
    emit('saved')
  } catch(e) {
    if (!active || accessError(e,status=>emit('denied',status))) return
    conflict.value=!(e instanceof OfficeError) || e.status===409 || e.status>=500
    error.value=conflict.value?'设置已变化或保存结果未确认，请重新加载核对生效内容。':officeError(e)
  } finally {saving.value=confirm.value=false}
}
</script>
<template>
  <section class="desk-card fee-editor">
    <header><h3>会员入会方式</h3><span>{{scope.name}}</span></header>
    <el-alert v-if="warning" type="warning" :title="warning" :closable="false"/>
    <el-alert v-if="ready && form.version!==initial.version" type="warning" title="这份草稿来自较早的设置。请对照右侧当前生效内容后再保存。" :closable="false"/>
    <div class="fee-grid">
      <fieldset :disabled="busy || conflict">
        <div class="setting-line"><b>入会方式</b>
          <div class="daily-switch" role="group" aria-label="入会方式">
            <button :aria-pressed="form.mode==='free'" @click="form.mode='free';error=''">免费入会</button>
            <button :aria-pressed="paid" @click="form.mode='paid';error=''">收费入会</button>
          </div>
        </div>
        <template v-if="paid">
          <label class="setting-line"><b>每人会费</b>
            <span><input v-model.trim="form.amount" inputmode="decimal" maxlength="11" placeholder="请输入金额"> 元 / 人</span>
          </label>
          <label class="setting-line"><b>收款说明</b>
            <textarea v-model="form.instructions" rows="4" maxlength="1000" placeholder="填写付款方式和转账备注要求"/>
          </label>
          <div class="setting-line"><b>收款码</b>
            <div class="qr-file">
              <img v-if="code" :src="code" alt="收款码">
              <div>
                <input ref="picker" hidden type="file" accept="image/jpeg,image/png" aria-label="选择收款码" @change="pick">
                <button class="daily-button" @click="picker?.click()">{{choosing?'正在读取…':code?'替换收款码':'上传收款码'}}</button>
                <small>PNG 或 JPG，最大 2 MB</small>
                <small v-if="form.replace && !upload">草稿不保存图片，请重新选择收款码。</small>
              </div>
            </div>
          </div>
        </template>
        <p v-else>{{form.mode?'免费入会无需缴费。用户提交在册申请，由社群审核。':'请选择入会方式并保存，会员才能申请在册。'}}</p>
      </fieldset>
      <aside>
        <h3>当前生效</h3><p>{{feeText(page)}}</p>
        <small v-if="initial.mode==='paid'">{{page.qr?'已设置线下收款码':'未设置收款码'}}</small>
        <small v-else-if="initial.mode==='free'">无需收款</small>
        <p class="daily-help"><DeskIcon name="info"/>已提交的申请沿用原金额。调整会费不会改变社群向平台购买的套餐。</p>
      </aside>
    </div>
    <div v-if="error" role="alert" class="daily-failure">
      {{error}}<button v-if="conflict" class="desk-link" @click="emit('refresh')">重新加载</button>
    </div>
    <footer>
      <span>{{changed?'尚未保存':initial.mode?'设置已生效':'尚未设置'}}</span>
      <button class="daily-button" :disabled="busy || !changed || conflict" @click="undo">撤销更改</button>
      <button class="daily-button primary" :disabled="busy || !changed || conflict" @click="review">保存设置</button>
    </footer>
    <el-dialog v-model="confirm" title="确认更新会费设置" width="min(510px,94vw)" :show-close="!saving"
      :close-on-click-modal="false" :close-on-press-escape="!saving" align-center>
      <div class="daily-dialog">
        <dl>
          <dt>社群</dt><dd>{{scope.name}}</dd>
          <dt>当前设置</dt><dd>{{feeText(page)}}</dd>
          <dt>更新为</dt><dd><b>{{paid?'收费入会 ¥ '+((fee||0)/100).toFixed(2)+' / 人':'免费入会'}}</b></dd>
          <template v-if="paid">
            <dt>收款说明</dt><dd>{{form.instructions.trim()||'未填写'}}</dd>
            <dt>收款码</dt><dd>{{upload?'使用新上传的收款码':page.qr?'沿用现有收款码':'未设置'}}</dd>
          </template>
        </dl>
        {{paid?'请核对收款方和金额。':page.qr?'免费入会将停用收款码，今后改回收费需重新上传。':'免费入会无需缴费。'}}已提交的申请仍按原金额核对。
      </div>
      <template #footer>
        <el-button :disabled="saving" @click="confirm=false">返回修改</el-button>
        <el-button type="primary" :loading="saving" @click="save">确认保存</el-button>
      </template>
    </el-dialog>
  </section>
</template>
<style scoped>
.fee-editor { padding:0 24px; overflow-wrap:anywhere }
header,footer,.qr-file {display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header {justify-content:space-between;min-height:66px;border-bottom:1px solid var(--edge)}
footer {border-top:1px solid var(--edge);padding:18px 0}
header span,footer span,small {font-size:14px;color:var(--secondary)}
footer span {margin-right:auto}
.fee-grid {display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,33%);gap:32px;padding:26px 0}
fieldset {padding:0;margin:0;min-width:0;border:0}
.setting-line {display:grid;grid-template-columns:100px minmax(0,1fr);gap:10px;align-items:start;margin-bottom:22px}
.setting-line b {padding-top:10px}
input,textarea {border:1px solid #cdded6;border-radius:7px;font:inherit;padding:10px 12px;max-width:100%;box-sizing:border-box}
input {width:165px}
textarea {resize:vertical;line-height:1.6;width:100%}
input:focus,textarea:focus {outline:1px solid var(--pine)}
aside {padding:22px;background:#f4f9f7;border-radius:8px;align-self:start;line-height:1.65}
aside p {margin:12px 0 4px}
.qr-file img {width:112px;max-height:130px;object-fit:contain;border:1px solid var(--edge)}
small {display:block;margin-top:9px}
@media(max-width:950px){.fee-grid{grid-template-columns:1fr}.setting-line{grid-template-columns:82px minmax(0,1fr)}}
@media(max-width:550px){.setting-line{display:flex;flex-direction:column}.fee-editor{padding:0 14px}.fee-grid{gap:8px}.setting-line>span,textarea{width:100%}}
</style>
