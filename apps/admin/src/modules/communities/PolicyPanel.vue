<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { officeApi, OfficeError, officeError } from '../../services/office'
import DeskIcon from './DeskIcon.vue'
import PolicyEditor from './PolicyEditor.vue'
import type { Policy, PolicyScope } from './policy-rules'

const props=defineProps<PolicyScope>()
const emit=defineEmits<{saved:[value:Policy];loaded:[value:Policy];denied:[status:number]}>()
const base=ref<Policy>(), error=ref(''), loading=ref(false), saving=ref(false)
let generation=0
onScopeDispose(()=>{generation++})

function denied(status:number) {
  base.value=undefined
  error.value='当前没有权限修改社群设置，请刷新后重试。'
  emit('denied',status)
}
async function load(newScope=false) {
  if (!newScope && (loading.value || saving.value)) return
  const id=++generation
  base.value=undefined
  saving.value=false
  loading.value=true
  error.value=''
  try {
    const result=await officeApi(props.token).policy(props.group)
    if (generation!==id) return
    base.value=result
    emit('loaded',result)
  } catch(e) {
    if (generation!==id) return
    if (e instanceof OfficeError && (e.status===401 || e.status===403)) denied(e.status)
    else error.value=officeError(e)
  } finally {
    if (generation===id) loading.value=false
  }
}
watch(()=>[props.actor,props.group,props.token],()=>load(true),{immediate:true})
function saved(result:Policy) {
  base.value=result
  saving.value=false
  emit('saved',result)
  ElMessage.success('社群设置已生效')
}
</script>

<template>
  <section class="policy-panel">
    <header>
      <h1>社群设置</h1>
      <span>仅负责人可修改</span>
      <button class="refresh" type="button" :disabled="loading || saving" @click="load()">
        <DeskIcon name="refresh" />刷新
      </button>
    </header>
    <div v-if="loading" class="desk-card" role="status">正在载入社群设置…</div>
    <div v-else-if="error" class="desk-card failure" role="alert">
      {{ error }}<button type="button" class="desk-link" @click="load()">重新加载</button>
    </div>
    <PolicyEditor v-else-if="base" :key="base.version" v-bind="props" :base="base"
      @busy="saving=$event" @refresh="load()" @saved="saved" @denied="denied" />
  </section>
</template>

<style scoped>
.policy-panel>header,.refresh,.failure {display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.policy-panel>header {margin-bottom:26px}
header span {font-size:14px;color:var(--secondary);background:#ebf0f0;border-radius:5px;padding:4px 10px}
.refresh {margin-left:auto;gap:8px;height:42px;padding:0 18px;background:white;border:1px solid #cdded8;color:var(--pine);border-radius:7px;font:inherit}
.refresh:hover:enabled {background:var(--mint)}
.refresh:disabled {opacity:.6}
.failure {color:#92412b}
@media(max-width:700px) {
  .policy-panel>header {gap:8px;margin-bottom:14px}
  .refresh {height:36px;padding-inline:10px}
  header span {font-size:12px;padding:4px 7px}
}
</style>
