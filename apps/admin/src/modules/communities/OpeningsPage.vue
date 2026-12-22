<script setup lang="ts">
import PlanSettings from './PlanSettings.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import AssistedTransfer from './AssistedTransfer.vue'
import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { openingsApi, type Opening, type Pilot } from '../../services/community-openings'
import { errorMessage, session, isSuperAdmin } from '../../services/admin'

const billing=ref<Opening>(),pendingBilling=ref(false)
const canReview = session.account?.openingAccess === 'review'
const labels = { active: '已开通', pending: '待审核', rejected: '已驳回', awaiting_payment: '待付费' }
const data = ref<Awaited<ReturnType<typeof openingsApi.list>>>()
const state = ref<Opening['state']>(), offset = ref(0), loading = ref(false), busy = ref(false)
const error = ref(''), formError = ref(''), show = ref(false), reviewing = ref<Opening>(), reason = ref('')
const empty = (): Pilot => ({ id: globalThis.crypto.randomUUID(), version: 0, name: '', memberNumber: '', contact: '', prefix: '' })
const form = ref<Pilot>()
const epoch = session.epoch, account = session.account?.id
let revision = 0, active = true
const current = () => active && epoch === session.epoch
onScopeDispose(() => { active = false })
const draftKey = () => 'huiju:openings:' + globalThis.location.origin + ':' + account + ':' + (reviewing.value?.id ?? 'pilot')
watch([form, reason], () => {
  if (!show.value || !current() || !account) return
  try { globalThis.localStorage.setItem(draftKey(), JSON.stringify(reviewing.value ? { reason: reason.value } : form.value)) }
  catch { formError.value = '草稿无法保存，请勿离开本页' }
}, { deep: true })

async function load(next = 0) {
  const key = ++revision
  loading.value = true; error.value = ''
  try {
    const result = await openingsApi.list(next, state.value,pendingBilling.value)
    if (current() && key === revision) { data.value = result; offset.value = next }
  } catch (e) { if (current() && key === revision) { data.value = undefined; error.value = errorMessage(e) } }
  finally { if (key === revision) loading.value = false }
}
onMounted(() => load())
function filter() { data.value = undefined; offset.value = 0; void load() }
async function act(task: () => Promise<unknown>, message: string) {
  if (busy.value || !current()) return
  busy.value = true; formError.value = ''; error.value = ''
  try {
    await task()
    if (!current()) return
    if (show.value) {
      try { globalThis.localStorage.removeItem(draftKey()) } catch { /* 已完成 */ }
      show.value = false
    }
    ElMessage.success(message); await load()
  } catch (e) {
    if (!current() || e === 'cancel' || e === 'close') return
    if (show.value) formError.value = errorMessage(e)
    else error.value = errorMessage(e)
  } finally { busy.value = false }
}
function toggle() {
  const gate = data.value
  if (!gate) return
  void act(async () => {
    await ElMessageBox.confirm(gate.enabled ? '将停止接收新申请，已提交的申请仍可处理。' : '已完善资料的会员可以在小程序提交开户申请。', gate.enabled ? '关闭自主开户' : '开启自主开户',{ confirmButtonText:'确认', cancelButtonText:'取消' })
    if (current()) await openingsApi.toggle(!gate.enabled, gate.version)
  }, '自主开户设置已更新')
}
async function start(row?: Opening) {
  reviewing.value = row; reason.value = ''; form.value = empty(); formError.value = ''
  try {
    const key = draftKey(), saved = account && globalThis.localStorage.getItem(key)
    if (saved) {
      const restore = await ElMessageBox.confirm('有未提交的内容，是否恢复？', '发现草稿', { confirmButtonText: '恢复', cancelButtonText: '放弃', showClose: false, closeOnClickModal: false, closeOnPressEscape: false }).then(() => true, () => false)
      if (!current()) return
      if (!restore) globalThis.localStorage.removeItem(key)
      else if (row) reason.value = JSON.parse(saved).reason || ''
      else form.value = JSON.parse(saved)
    }
  } catch { formError.value = '草稿读取失败，请检查填写内容' }
  if (current()) show.value = true
}
function pilot() {
  const item = form.value
  if (!item) return
  if (item.name.length < 2 || !/^[A-Z]{2}$/.test(item.prefix) || !item.memberNumber || !/^\+?\d[0-9 -]{5,29}\d$/.test(item.contact)) {
    formError.value = '请填写社群全称、两位大写字母前缀、会员编号和有效联系电话'; return
  }
  void act(async () => {
    const owner = await openingsApi.owner(item.memberNumber)
    if (!owner) throw new Error('找不到该编号的完整会员，请在会员查询中核对')
    if (!current()) return
    await ElMessageBox.confirm('将为「' + item.name + '」开通免费私域试点，负责人为 ' + owner.displayName + '（' + owner.memberNumber + '）。确认资料无误？', '核对负责人',{ confirmButtonText:'确认', cancelButtonText:'取消' })
    if (current()) await openingsApi.pilot(item)
  }, '已开通独立私域社群')
}
function decide(approve: boolean) {
  const row = reviewing.value
  if (!row) return
  if (!approve && !reason.value.trim()) { formError.value = '驳回时请填写原因'; return }
  void act(async () => {
    await ElMessageBox.confirm(approve ? '通过后将等待付费，当前不会开通社群。' : '申请人将收到驳回原因。', row.name)
    if (current()) await openingsApi.decide(row, approve, approve ? undefined : reason.value.trim())
  }, approve ? '已通过，等待付费' : '已驳回')
}
</script>
<template>
  <section class="openings">
    <el-card v-if="isSuperAdmin" shadow="never">
      <div class="bar">
        <div><h2>社群开户</h2><p>平台可直接开通免费试点。自主申请审核通过后，需完成付费才能启用。</p></div>
        <PlanSettings />
        <AssistedTransfer />
        <el-button type="primary" :disabled="busy" @click="start()">代开试点社群</el-button>
      </div>
      <div v-if="data" class="gate">允许会员自主申请 <el-switch :model-value="data.enabled" :disabled="busy || loading" @change="toggle" />
        <span>{{ data.enabled ? '小程序已开放入口' : '已关闭，不影响已提交的申请' }}</span></div>
    </el-card>
    <el-card shadow="never">
      <div class="bar"><h3>开户记录</h3><div><el-checkbox v-if="isSuperAdmin" v-model="pendingBilling" :disabled="busy || loading" @change="state=undefined;filter()">只看待核款、退款与恢复</el-checkbox> <el-select v-model="state" clearable placeholder="全部状态" style="width:155px" :disabled="busy" @change="filter">
        <el-option v-for="(label, key) in labels" :key="key" :value="key" :label="label" /></el-select>
        <el-button :loading="loading" :disabled="busy" @click="load(offset)">刷新</el-button></div></div>
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <el-table v-loading="loading" :data="data?.items ?? []" empty-text="暂无开户记录">
        <el-table-column label="社群全称" min-width="175"><template #default="{row}">{{ row.name }}<p>{{ row.communityId }}</p></template></el-table-column>
        <el-table-column v-if="canReview" label="拟任负责人" min-width="150"><template #default="{row}">{{ row.applicant }}<p>{{ row.memberNumber }}</p></template></el-table-column>
        <el-table-column v-if="canReview" label="联系电话" prop="contact" min-width="130" />
        <el-table-column label="方式"><template #default="{row}">{{ row.channel === 'pilot' ? '平台试点' : '自主申请' }}</template></el-table-column>
        <el-table-column label="状态" min-width="120"><template #default="{row}">{{ labels[row.state as Opening['state']] }}<p>{{ row.reason }}</p></template></el-table-column>
        <el-table-column label="更新时间" width="165"><template #default="{row}">{{ new Date(row.updatedAt).toLocaleString() }}</template></el-table-column>
        <el-table-column v-if="isSuperAdmin" width="116" label="订阅服务">
          <template #default="{row}"><el-button v-if="row.state==='active' || row.state==='awaiting_payment'" link type="primary" @click="billing=row">办理订阅</el-button></template>
        </el-table-column>
        <el-table-column v-if="canReview" width="80"><template #default="{row}"><el-button v-if="row.state === 'pending'" link type="primary" :disabled="busy" @click="start(row)">审核</el-button></template></el-table-column>
      </el-table>
      <footer><el-button :disabled="!offset || loading || busy" @click="load(offset-15)">上一页</el-button>第 {{ offset/15+1 }} 页<el-button :disabled="!data?.hasMore || loading || busy" @click="load(offset+15)">下一页</el-button></footer>
    </el-card>
    <el-drawer :model-value="!!billing" title="平台办理订阅" size="min(780px,96vw)" destroy-on-close @close="billing=undefined">
      <SubscriptionPanel v-if="billing" :key="billing.id" :opening="billing" @changed="load(pendingBilling?0:offset)" />
    </el-drawer>
    <el-dialog v-model="show" :title="reviewing ? '审核开户申请' : '代开试点社群'" width="490px" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy">
      <template v-if="reviewing"><h3>{{ reviewing.name }}</h3><p>{{ reviewing.applicant }} · {{ reviewing.memberNumber }} · {{ reviewing.contact }}</p>
        <el-input v-model="reason" type="textarea" maxlength="300" placeholder="驳回时必填，申请人将看到原因" :disabled="busy" /></template>
      <el-form v-else-if="form" label-position="top" :disabled="busy">
        <el-form-item label="社群全称"><el-input v-model.trim="form.name" maxlength="64" /></el-form-item>
        <el-form-item label="社群编号前缀（名称前两个字的拼音首字母）"><el-input v-model.trim="form.prefix" maxlength="2" placeholder="例如 SH" /></el-form-item>
        <el-form-item label="负责人会员编号"><el-input v-model.trim="form.memberNumber" maxlength="32" placeholder="从会员查询复制，提交前核对本人" /></el-form-item>
        <el-form-item label="联系电话"><el-input v-model.trim="form.contact" maxlength="32" /></el-form-item>
      </el-form>
      <el-alert v-if="formError" :title="formError" type="warning" :closable="false" />
      <template #footer><el-button :disabled="busy" @click="show=false">取消</el-button>
        <template v-if="reviewing"><el-button :disabled="busy" @click="decide(false)">驳回</el-button><el-button type="primary" :loading="busy" @click="decide(true)">通过</el-button></template>
        <el-button v-else type="primary" :loading="busy" @click="pilot">核对并开通</el-button></template>
    </el-dialog>
  </section>
</template>
<style scoped>
.openings{display:grid;gap:18px}.bar,.gate,footer{display:flex;align-items:center;gap:14px;flex-wrap:wrap}.bar{justify-content:space-between;margin-bottom:16px}.bar button{margin-left:12px}.gate{border-top:1px solid #e5ece8;padding-top:12px}.gate span,p{color:#64746c;font-size:13px;line-height:1.6;margin:5px 0;overflow-wrap:anywhere}h2,h3{margin:0;font-size:18px}footer{justify-content:flex-end;margin-top:18px}
</style>
