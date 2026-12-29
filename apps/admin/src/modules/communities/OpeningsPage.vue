<script setup lang="ts">
import DeskIcon from './DeskIcon.vue'
import CommunityShell from './CommunityShell.vue'
import PlanSettings from './PlanSettings.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import AssistedTransfer from './AssistedTransfer.vue'
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { openingsApi, openingPageSize, type OpeningFilters, type Opening, type Pilot } from '../../services/community-openings'
import { adminApi, AdminRequestError, adminRoleLabels, errorMessage, session, isSuperAdmin } from '../../services/admin'

defineProps<{
  brand:{visible:boolean;displayName:string;logoUrl:string|null}
  loggingOut:boolean
}>()
const emit = defineEmits<{ accountAction:[key:string] }>()
const billing = ref<Opening>(), detail = ref<Opening>()
const blocked=ref(false), checking=ref(false)
const canReview = computed(() => !blocked.value && (isSuperAdmin.value || (session.account?.role==='operator' && session.account.openingAccess==='review')))
const plans = ref<InstanceType<typeof PlanSettings>>(), handover = ref<InstanceType<typeof AssistedTransfer>>()
const settings = ref(false), trial = ref<boolean>(), planError = ref(''), updated = ref('')
type Tab = 'all'|'pending'|'payment'|'refund'|'billing'
// The payment and refund filters are shared by both navigation entries.
const billingSection = ref(false)
const tabs = computed<{key:Tab;label:string}[]>(() => [
  ...(billingSection.value && isSuperAdmin.value
    ? [{key:'billing',label:'全部待办'}] as const
    : [{key:'all',label:'全部记录'},{key:'pending',label:'待审核'}] as const),
  ...(isSuperAdmin.value ? [{key:'payment',label:'待核款'}, {key:'refund',label:'退款与恢复'}] as const : []),
])
const tab = ref<Tab>('all')
const name = ref(''), channel = ref<Opening['channel']>()
const applied = ref<OpeningFilters>({})
const labels = { active: '已开通', pending: '待审核', rejected: '已驳回', awaiting_payment: '待付费' }
const data = ref<Awaited<ReturnType<typeof openingsApi.list>>>()
const state = ref<Opening['state']>(), offset = ref(0), loading = ref(false), busy = ref(false)
const error = ref(''), formError = ref(''), show = ref(false), reviewing = ref<Opening>(), reason = ref('')
const empty = (): Pilot => ({ id: globalThis.crypto.randomUUID(), version: 0, name: '', memberNumber: '', contact: '', prefix: '' })
const form = ref<Pilot>()
const epoch = session.epoch, account = session.account?.id
let revision = 0, active = true, pendingQuery = ''
const sameAccount = () => active && epoch === session.epoch && session.account?.id === account
const current = () => sameAccount() && !blocked.value
onScopeDispose(() => { active = false })
const draftKey = () => 'huiju:openings:' + globalThis.location.origin + ':' + account + ':' + (reviewing.value?.id ?? 'pilot')
watch([form, reason], () => {
  if (!show.value || !current() || !account) return
  try { globalThis.localStorage.setItem(draftKey(), JSON.stringify(reviewing.value ? { reason: reason.value } : form.value)) }
  catch { formError.value = '草稿无法保存，请勿离开本页' }
}, { deep: true, flush: 'sync' })

const failedPage=ref<number>()
const formatTime=(time:string)=>new Date(Date.parse(time)+28800000).toISOString().slice(0,16).replace('T',' ')
let planRevision=0
async function checkAccess() {
  if (checking.value || !sameAccount()) return
  blocked.value=true
  checking.value=true
  revision++
  planRevision++
  pendingQuery=''
  show.value=settings.value=loading.value=false
  data.value=reviewing.value=billing.value=detail.value=form.value=trial.value=undefined
  name.value=reason.value=updated.value=formError.value=planError.value=''
  applied.value={}
  channel.value=state.value=undefined
  tab.value='all'
  billingSection.value=false
  offset.value=0
  try {
    await adminApi.refreshOpeningAccess()
    if (!sameAccount() || !session.account?.openingAccess || session.account.openingAccess==='none') return
    blocked.value=false
    failedPage.value=0
    error.value='操作未获授权，已清除原记录。请重新查询。'
  } catch(e) {
    if(sameAccount()) error.value=errorMessage(e)
  } finally { checking.value=false }
}
async function loadPlans() {
  if(!isSuperAdmin.value) return
  const key=++planRevision
  planError.value=''
  try {
    const catalog=await openingsApi.plans()
    if(current() && key===planRevision) trial.value=catalog.trial && catalog.self
  } catch(e) {
    if(!current() || key!==planRevision) return
    if(e instanceof AdminRequestError && e.status===403) return checkAccess()
    trial.value=undefined;planError.value=errorMessage(e)
  }
}
async function load(next=0) {
  const query=JSON.stringify([next,applied.value])
  if (!current() || pendingQuery===query) return
  pendingQuery=query
  const key=++revision
  loading.value=true; error.value=''; failedPage.value=undefined
  try {
    const result=await openingsApi.list(next,applied.value)
    if (!current() || key!==revision) return
    if (next && !result.items.length) return await load(next-openingPageSize)
    data.value=result
    offset.value=next
    updated.value=formatTime(new Date().toISOString()).slice(11)
  } catch(e) {
    if(!current() || key!==revision) return
    if(e instanceof AdminRequestError && e.status===403) return checkAccess()
    failedPage.value=next; error.value=errorMessage(e)
  } finally {
    if (key===revision) { pendingQuery=''; loading.value=false }
  }
}
function refresh() {
  void loadPlans()
  void load(data.value ? offset.value : 0)
}
onMounted(refresh)
function filter(target:Tab=tab.value) {
  if (busy.value || (target!=='all' && target!=='pending' && !isSuperAdmin.value)) return
  if (target==='billing' || target==='all' || target==='pending') billingSection.value=target==='billing'
  tab.value=target
  applied.value={
    q:name.value.trim() || undefined,
    state:target==='pending'?'pending':state.value || undefined,
    channel:channel.value || undefined,
    billing:target==='billing'?'pending':target==='payment'||target==='refund'?target:undefined,
  }
  data.value=undefined
  updated.value=''
  void load()
}
function reset(target:Tab='all') {
  name.value=''
  state.value=target==='pending'?'pending':undefined
  channel.value=undefined
  filter(target)
}
function actionLabel(row:Opening) {
  if (canReview.value && row.state==='pending') return '审核申请'
  if (isSuperAdmin.value) {
    if (row.billingAction) return {payment:'核对收款',refund:'审核退款',recovery:'审核恢复'}[row.billingAction]
    if (row.state==='awaiting_payment') return '办理订阅'
    if (row.state==='active' && row.subscriptionStatus!=='免费试点') return '管理订阅'
  }
  return '查看详情'
}
function execute(row:Opening) {
  if (loading.value || busy.value) return
  if (canReview.value && row.state==='pending') return void start(row)
  if (isSuperAdmin.value && actionLabel(row)!=='查看详情') billing.value=row
  else detail.value=row
}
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
    ElMessage.success(message); await load(offset.value)
  } catch (e) {
    if (!current() || e === 'cancel' || e === 'close') return
    if (e instanceof AdminRequestError && e.status===403) return await checkAccess()
    if (show.value) formError.value = errorMessage(e)
    else error.value = errorMessage(e)
  } finally { busy.value = false }
}
function toggle() {
  const gate = data.value
  if (!gate || !isSuperAdmin.value) return
  void act(async () => {
    await ElMessageBox.confirm(gate.enabled ? '将停止接收新申请，已提交的申请仍可处理。' : '已完善资料的会员可以在小程序提交开户申请。', gate.enabled ? '关闭自主开户' : '开启自主开户',{ confirmButtonText:'确认', cancelButtonText:'取消' })
    if (current()) await openingsApi.toggle(!gate.enabled, gate.version)
  }, '自主开户设置已更新')
}
async function start(row?: Opening) {
  if (busy.value || (row ? !canReview.value : !isSuperAdmin.value)) return
  busy.value=true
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
  finally { busy.value=false }
  if (current()) show.value = true
}
function pilot() {
  const item = form.value
  if (!item || !isSuperAdmin.value) return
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
  if (!row || !canReview.value) return
  if (!approve && !reason.value.trim()) { formError.value = '驳回时请填写原因'; return }
  void act(async () => {
    await ElMessageBox.confirm(approve ? '通过后将等待付费，当前不会开通社群。' : '申请人将收到驳回原因。', row.name)
    if (current()) await openingsApi.decide(row, approve, approve ? undefined : reason.value.trim())
  }, approve ? '已通过，等待付费' : '已驳回')
}
</script>
<template>
  <section v-if="blocked" class="startup">
    <p v-if="checking" role="status">正在重新核对开户权限…</p>
    <template v-else>
      <p role="alert">{{error || '当前没有社群开户权限。'}}</p>
      <el-button @click="checkAccess">重新核对权限</el-button>
      <router-link :to="session.account?.role==='basic'?'/activities':'/analytics'">返回平台管理</router-link>
    </template>
  </section>
  <CommunityShell v-else-if="session.account" platform :brand="brand" :name="session.account.displayName" :role="'平台'+adminRoleLabels[session.account.role]">
    <template #context>
      <router-link class="platform-link" :to="session.account.role==='basic'?'/activities':'/analytics'">平台管理</router-link>
      <DeskIcon name="right" /><strong>社群管理</strong>
    </template>
    <template #account>
      <el-dropdown-item @click="emit('accountAction','office')">社群管理</el-dropdown-item>
      <el-dropdown-item @click="emit('accountAction','bind')">绑定个人微信</el-dropdown-item>
      <el-dropdown-item @click="emit('accountAction','password')">修改密码</el-dropdown-item>
      <el-dropdown-item divided :disabled="loggingOut" @click="emit('accountAction','logout')">退出登录</el-dropdown-item>
    </template>
    <template #navigation>
      <div class="desk-group">
        <span>社群管理</span>
        <button class="desk-nav" :class="{active:!billingSection}" :disabled="busy" @click="reset()"><DeskIcon name="office" />社群与开户</button>
        <template v-if="isSuperAdmin">
          <button class="desk-nav" @click="plans?.edit()"><DeskIcon name="service" />套餐与试用</button>
          <button class="desk-nav" :class="{active:billingSection}" :disabled="busy" @click="reset('billing')"><DeskIcon name="fees" />收款与退款</button>
          <button class="desk-nav" @click="handover?.show()"><DeskIcon name="exchange" />协助交接</button>
        </template>
      </div>
      <div v-if="isSuperAdmin" class="desk-group">
        <span>平台设置</span>
        <button class="desk-nav" @click="settings=true"><DeskIcon name="settings" />开户设置</button>
        <router-link class="desk-nav" to="/accounts"><DeskIcon name="admins" />平台管理员</router-link>
      </div>
    </template>
    <div class="opening-title">
      <h1>{{billingSection?'收款与退款':'社群与开户'}}</h1>
      <button v-if="isSuperAdmin" class="action create" :disabled="busy" @click="start()"><DeskIcon name="plus" />代开社群</button>
    </div>
    <div v-if="isSuperAdmin" class="gate">
      <DeskIcon name="info" />
      <b>{{data?'自主开户已'+(data.enabled?'开启':'关闭'):'自主开户状态待获取'}}</b>
      <b>{{trial===undefined?'自主试用状态待获取':'自主试用已'+(trial?'开启':'关闭')}}</b>
      <span>{{data?.enabled?'会员可在小程序提交开户申请。':'已提交的申请仍可继续处理。'}}</span>
      <button class="desk-link" @click="settings=true">查看入口设置<DeskIcon name="right" /></button>
    </div>
    <el-alert v-if="planError" type="warning" :closable="false" :title="'未能读取试用设置。'+planError">
      <el-button link type="primary" @click="loadPlans">重试</el-button>
    </el-alert>
    <section class="desk-card opening-list">
      <div class="desk-tabs">
        <button v-for="t in tabs" :key="t.key" :class="{chosen:tab===t.key}" :disabled="busy"
          @click="reset(t.key)">{{t.label}}</button>
        <span v-if="updated" :title="'北京时间 '+updated">更新于 {{updated}}</span>
      </div>
      <form class="query" @submit.prevent="filter()">
        <label class="search"><DeskIcon name="search" /><input v-model="name" aria-label="搜索社群名称" placeholder="搜索社群名称" maxlength="64"></label>
        <select v-model="state" aria-label="开户状态" :disabled="tab==='pending'">
          <option :value="undefined">全部开户状态</option>
          <option v-for="(label,key) in labels" :key="key" :value="key">{{label}}</option>
        </select>
        <select v-model="channel" aria-label="开通方式">
          <option :value="undefined">全部开通方式</option>
          <option value="self">自主申请</option>
          <option value="pilot">平台代开</option>
        </select>
        <button type="submit" class="action" :disabled="loading || busy">查询</button>
        <button type="button" :disabled="busy" @click="reset(tab)">重置</button>
        <button type="button" class="refresh" :disabled="loading || busy" @click="refresh"><DeskIcon name="refresh" />刷新</button>
      </form>
      <el-alert v-if="error" type="error" :title="error" :closable="false">
        <el-button v-if="failedPage!==undefined" link type="primary" :disabled="loading" @click="load(failedPage)">重试</el-button>
      </el-alert>
      <div class="table-scroll" :aria-busy="loading">
        <table>
          <thead><tr>
            <th>社群名称</th><th v-if="canReview">负责人 / 拟任人</th><th>开通方式</th><th>开户状态</th>
            <th v-if="isSuperAdmin">订阅服务</th><th>更新时间</th><th>操作</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in data?.items" :key="row.id">
              <td><button class="record-name" :title="row.name" :disabled="busy || loading" @click="detail=row">{{row.name}}</button></td>
              <td v-if="canReview">{{row.applicant || '—'}}</td>
              <td>{{row.channel==='pilot'?'平台代开':'自主申请'}}</td>
              <td><span class="status" :class="row.state">{{labels[row.state]}}</span></td>
              <td v-if="isSuperAdmin">{{row.subscriptionStatus ?? '—'}}</td>
              <td><time :datetime="row.updatedAt" title="北京时间">{{formatTime(row.updatedAt)}}</time></td>
              <td><button class="desk-link" :disabled="busy || loading" @click="execute(row)">{{actionLabel(row)}}</button></td>
            </tr>
          </tbody>
        </table>
        <p v-if="loading" role="status">正在加载开户记录…</p>
        <p v-else-if="data && !data.items.length">暂无符合条件的记录</p>
      </div>
      <footer v-if="data">
        <span>第 {{offset/openingPageSize+1}} 页<small v-if="updated">更新于 {{updated}}</small></span>
        <button :disabled="!offset || loading || busy" @click="load(offset-openingPageSize)">上一页</button>
        <button :disabled="!data.hasMore || loading || busy" @click="load(offset+openingPageSize)">下一页</button>
      </footer>
    </section>
    <PlanSettings v-if="isSuperAdmin" ref="plans" @changed="loadPlans" />
    <AssistedTransfer v-if="isSuperAdmin" ref="handover" />
    <el-dialog v-if="isSuperAdmin" v-model="settings" title="开户设置" width="490px" :show-close="!busy" :close-on-click-modal="!busy">
      <p>平台可代开免费试点。自主申请审核通过后，需完成付费才能启用。</p>
      <p v-if="data">允许会员自主申请&emsp;<el-switch aria-label="允许会员自主申请" :model-value="data.enabled" :disabled="busy || loading" @change="toggle" /></p>
      <p v-else>暂未获取开户状态，请刷新开户列表。</p>
      <p>会长自主试用&emsp;{{trial===undefined?'未获取':trial?'已开启':'已关闭'}}&emsp;<el-button link type="primary" @click="settings=false;plans?.edit()">套餐与试用设置</el-button></p>
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
    </el-dialog>
    <el-dialog :model-value="!!detail" width="490px" title="开户详情" @close="detail=undefined">
      <div v-if="detail" class="detail">
        <h2>{{detail.name}}</h2><p>{{labels[detail.state]}} · {{detail.channel==='pilot'?'平台代开':'自主申请'}}</p>
        <template v-if="canReview">
          <p v-if="detail.communityId">社群编号&emsp;{{detail.communityId}}</p>
          <p>{{detail.state==='active'?'当前负责人':'拟任负责人'}}&emsp;{{detail.applicant}} · {{detail.memberNumber}}</p>
          <p>原开户申请联系电话&emsp;{{detail.contact}}</p>
          <p v-if="detail.reason">驳回原因&emsp;{{detail.reason}}</p>
        </template>
        <p v-if="isSuperAdmin">订阅服务&emsp;{{detail.subscriptionStatus ?? '—'}}</p>
        <p>更新时间&emsp;{{formatTime(detail.updatedAt)}}（北京）</p>
        <el-button v-if="canReview && detail.state==='pending'" type="primary" @click="start(detail);detail=undefined">审核申请</el-button>
        <el-button v-if="isSuperAdmin && (detail.state==='active' || detail.state==='awaiting_payment')" type="primary" @click="billing=detail;detail=undefined">办理订阅</el-button>
      </div>
    </el-dialog>
    <el-drawer :model-value="!!billing" title="平台办理订阅" size="min(780px,96vw)" destroy-on-close @close="billing=undefined">
      <SubscriptionPanel v-if="billing && isSuperAdmin" :key="billing.id" :opening="billing" @changed="load(applied.billing?0:offset)" />
    </el-drawer>
    <el-dialog v-model="show" :title="reviewing ? '审核开户申请' : '代开社群 · 免费试点'" width="490px" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy">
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
  </CommunityShell>
</template>
<style scoped src="./openings.css"></style>
