<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { client, options, session, unwrap, errorMessage } from '../../services/admin'
import type { OfficeTypes } from '../../services/office'
type Item = OfficeTypes['HandoverDto']
const states = { invited:'待接收', review:'待平台审核', accepted:'交接完成', rejected:'未通过或已拒绝', withdrawn:'已撤回', expired:'已过期', invalid:'已失效' }
const open = ref(false), rows = ref<Item[]>([]), more = ref(false), offset = ref(0), busy = ref(false), error = ref('')
const empty = () => ({ communityId:'', number:'', evidence:'', contact:'', reason:'' })
const form = ref(empty()), reviewing = ref<Item>(), checked = ref(false), editing = ref(false)
const key = () => 'office:assist:' + session.account?.id + ':' + (reviewing.value?.id || 'intake')
let alive = true
onUnmounted(() => { alive = false })
watch(form, () => {
  if (editing.value && alive) {
    try { globalThis.localStorage.setItem(key(), JSON.stringify(form.value)) }
    catch { error.value = '无法保存草稿，请勿关闭窗口' }
  }
}, { deep:true })
async function start(item?: Item) {
  editing.value = checked.value = false
  reviewing.value = item
  let draft
  try { draft = globalThis.localStorage.getItem(key()) } catch { draft = null }
  form.value = empty()
  if (draft && await ElMessageBox.confirm('恢复上次未提交的登记信息？','发现草稿').then(()=>true,()=>false)) {
    try { form.value = { ...empty(), ...JSON.parse(draft) } } catch { form.value = empty() }
  }
  editing.value = true
}
async function list(next = 0) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const data = await unwrap(client.GET('/api/v1/admin/handovers',{ ...options(), params:{ query:{ offset:next, limit:10 } } }))
    rows.value = data.items
    more.value = data.hasMore
    offset.value = next
  } catch (e) { if (alive) error.value = errorMessage(e) }
  finally { busy.value = false }
}
async function send(approve: boolean) {
  if (busy.value) return
  const item = reviewing.value
  if (!await ElMessageBox.confirm(item ? (approve ? '立即变更负责人并使其他待处理邀请失效？' : '驳回申请并保留原负责人？') : '已核对接收人编号，发送确认邀请？','人工交接').then(()=>true,()=>false) || !alive) return
  busy.value = true
  const params = { header:{ 'X-CSRF-Token':session.csrfToken } }
  const { communityId, number, evidence, contact, reason } = form.value
  try {
    if (item) await unwrap(client.POST('/api/v1/admin/handovers/review',{ ...options(), params, body:{ communityId:item.communityId, id:item.id, approve, contact, reason, verified:checked.value } }))
    else await unwrap(client.POST('/api/v1/admin/handovers',{ ...options(), params, body:{ communityId:communityId.trim(), number:number.trim(), evidence, authorizedApplicant:checked.value } }))
    if (!alive) return
    editing.value = false
    try { globalThis.localStorage.removeItem(key()) } catch { /* 已提交 */ }
    ElMessage.success(item ? '已处理' : '已通知接收人确认')
  } catch (e) { if (alive) error.value = errorMessage(e); return }
  finally { busy.value = false }
  await list()
}
</script>
<template>
  <el-button @click="open=true; editing=false; list()">人工交接</el-button>
  <el-dialog v-model="open" title="负责人异常交接" width="min(750px,96vw)" :close-on-click-modal="false" :show-close="!busy">
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template v-if="editing">
      <el-form label-position="top">
        <template v-if="!reviewing">
          <el-form-item label="社群编号"><el-input v-model="form.communityId" maxlength="32" /></el-form-item>
          <el-form-item label="拟接收会长管理员的个人用户编号"><el-input v-model="form.number" maxlength="32" /></el-form-item>
          <el-form-item label="申请人身份、无法交接原因、组织归属及授权证明存档编号（不填证件和联系方式）"><el-input v-model="form.evidence" type="textarea" maxlength="500" /></el-form-item>
          <el-checkbox v-model="checked">已核对申请人是本社群其他会长管理员或组织授权代表</el-checkbox>
        </template>
        <template v-else>
          <p>{{ reviewing.community }} · {{ reviewing.previous }} → {{ reviewing.next }}</p>
          <p>{{ reviewing.evidence }}</p>
          <el-form-item label="联系原负责人的结果（仅平台留档）"><el-input v-model="form.contact" maxlength="300" /></el-form-item>
          <el-form-item label="处理理由（双方可见）"><el-input v-model="form.reason" maxlength="300" /></el-form-item>
          <el-checkbox v-model="checked">已核对原登记、组织归属、授权证明及接收人，无争议</el-checkbox>
          <p>付款凭证仅作辅助。证明不足或有争议请驳回。</p>
        </template>
      </el-form>
      <el-button :disabled="busy" @click="editing=false">返回</el-button>
      <el-button v-if="reviewing" :disabled="busy" @click="send(false)">驳回</el-button>
      <el-button type="primary" :disabled="busy || !checked" @click="send(true)">{{ reviewing ? '审核通过' : '请接收人确认' }}</el-button>
    </template>
    <template v-else>
      <el-button type="primary" :disabled="busy" @click="start()">登记线下申请</el-button>
      <el-button :disabled="busy" @click="list(offset)">刷新</el-button>
      <p v-if="busy">加载中…</p>
      <p v-else-if="!rows.length && !error">暂无申请</p>
      <p v-for="row in rows" :key="row.id">{{ row.community }} · {{ row.previous }} → {{ row.next }} · {{ states[row.state] }}
        <el-button v-if="row.state === 'review'" :disabled="busy" @click="start(row)">核验</el-button>
      </p>
      <el-button :disabled="busy || offset===0" @click="list(offset-10)">上一页</el-button>
      <el-button :disabled="busy || !more" @click="list(offset+10)">下一页</el-button>
    </template>
  </el-dialog>
</template>
