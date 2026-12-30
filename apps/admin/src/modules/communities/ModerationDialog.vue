<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { officeApi, officeError, OfficeError } from '../../services/office'
import { accessError, type DailyScope, type Moderation } from './daily-work'
import { useOfficeDraft } from './office-draft'

const props=defineProps<{scope:DailyScope; target:Moderation}>()
const emit=defineEmits<{close:[];denied:[status:number];done:[message:string];refresh:[]}>()
const copy={
  unpublish:['下架活动','只改变展示状态，不取消活动。已报名成员将收到变更通知。'],
  restore:['恢复活动','按原有范围和时间重新展示，不延长报名期限。'],
  removePost:['下架帖子','成员将无法查看此帖，之后可从「违规处置」恢复。'],
  restorePost:['恢复帖子','帖子将按原有可见范围重新展示。'],
  hideComment:['隐藏评论','评论将不再展示。社群后台不提供恢复操作。'],
  hideReview:['隐藏点评','点评将不再展示。社群后台不提供恢复操作。'],
} as const
const {title,id,action,excerpt}=props.target
const [verb,impact]=copy[action]
const reason=ref(''), check=ref(false), busy=ref(false), error=ref(''), uncertain=ref(false)
const draft=useOfficeDraft(props.scope,'moderate:'+action+':'+id,reason,'在「'+props.scope.name+'」尚有「'+verb+'」的处理原因')
const allowed=computed(()=>!props.scope.readOnly && draft.ready.value && typeof reason.value==='string' && !!reason.value.trim() && Array.from(reason.value).length<=500)
let active=true
onScopeDispose(()=>{active=false})
function close() {
  if (busy.value) return
  if (uncertain.value) emit('refresh')
  else emit('close')
}
async function next() {
  if (busy.value || !allowed.value || uncertain.value) return
  if (!check.value) {check.value=true;return}
  busy.value=true;error.value=''
  try {
    await officeApi(props.scope.token).officeAct(props.scope.group,{action,target:id,reason:reason.value.trim()})
    if (!active) return
    draft.clear()
    emit('done',verb+'成功')
  } catch(e) {
    if (!active || accessError(e,s=>emit('denied',s))) return
    uncertain.value=!(e instanceof OfficeError) || e.status>=500 || [404,409].includes(e.status)
    error.value=uncertain.value?'处理结果需要重新核对，请刷新后查看当前状态。':officeError(e)
  } finally { busy.value=false }
}
</script>
<template>
  <el-dialog v-if="draft.ready.value" :model-value="true" :title="(check?'确认':'')+verb" align-center width="min(530px,94vw)"
    :show-close="!busy" :close-on-press-escape="!busy" :close-on-click-modal="false" @update:model-value="close">
    <div class="daily-dialog">
      <dl><dt>社群</dt><dd>{{scope.name}}</dd><dt>对象</dt><dd>{{title}}</dd>
        <template v-if="excerpt"><dt>原文</dt><dd>{{excerpt}}</dd></template>
        <dt>影响</dt><dd>{{impact}}</dd>
        <template v-if="check"><dt>处理原因</dt><dd>{{reason.trim()}}</dd></template>
      </dl>
      <template v-if="!check">
        <label for="moderation-reason">处理原因（必填）</label>
        <el-input id="moderation-reason" v-model="reason" type="textarea" :rows="4" maxlength="500" show-word-limit
          placeholder="请具体说明本次处理原因"/>
      </template>
      <p v-else>操作和原因将记入本社群的处理记录。</p>
      <el-alert v-if="draft.warning.value" :title="draft.warning.value" type="warning" :closable="false"/>
      <el-alert v-if="error" :title="error" type="error" :closable="false"/>
    </div>
    <template #footer>
      <el-button v-if="uncertain" type="primary" @click="close">刷新核对</el-button>
      <template v-else>
        <el-button :disabled="busy" @click="check ? (check=false,error='') : close()">{{check?'返回修改':'取消'}}</el-button>
        <el-button :type="!check || action.startsWith('restore')?'primary':'danger'" :loading="busy" :disabled="!allowed" @click="next">
          {{check?'确认'+verb:'下一步'}}
        </el-button>
      </template>
    </template>
  </el-dialog>
</template>
