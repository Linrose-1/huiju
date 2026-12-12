<script setup lang="ts">
/* global Event, HTMLInputElement, FileReader, URL, window, Image */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { client, options, session, unwrap } from '../../services/admin'

type FeeConfig = { communityId: string; communityName: string; mode: 'free' | 'paid' | null; amountCents: number | null; offlineInstructions: string | null; paymentQrUrl: string | null }
type Manager = { id: string; displayName: string }
const managerPermissions = {
  canManageMembership: '会费管理',
  canReviewMembershipApplications: '入会审核',
} as const
type ManagerPermission = keyof typeof managerPermissions
type ManagerGrant = Manager & Record<ManagerPermission, boolean>
type FeeSnapshot = Pick<FeeConfig, 'mode' | 'amountCents' | 'offlineInstructions'>
const configs = ref<FeeConfig[]>([])
const savedFees = ref<Partial<Record<string, FeeSnapshot>>>({})
const operators = ref<Manager[]>([])
const loadingOperators = ref(false)
const operatorError = ref('')
const moreOperators = ref(true)
let operatorOffset = 0
async function loadOperators() {
  if (!isSuper.value || loadingOperators.value || !moreOperators.value) return
  const epoch = session.epoch
  loadingOperators.value = true
  operatorError.value = ''
  try {
    const accounts = await unwrap(client.GET('/api/v1/admin/accounts', { ...options(), params: { query: { offset: operatorOffset, limit: 100 } } }))
    if (session.epoch !== epoch || !isSuper.value) return
    const known = new Set(operators.value.map(user => user.id))
    for (const account of accounts.items) {
      if (account.role !== 'operator' || known.has(account.id)) continue
      operators.value.push({ id: account.id, displayName: account.displayName })
      known.add(account.id)
    }
    operatorOffset += accounts.items.length
    moreOperators.value = accounts.hasMore
  } catch {
    if (session.epoch === epoch) operatorError.value = '管理员加载失败'
  } finally { loadingOperators.value = false }
}
const grants = ref<Record<string, ManagerGrant[]>>({})
const selectedOperator = ref<Record<string, string>>({})
const savingGrant = ref<Partial<Record<string, boolean>>>({})
const amountYuan = ref<Record<string, number | undefined>>({})
const busy = ref(false)
const uploadingId = ref<string>()
const previews = ref<Partial<Record<string, string>>>({})
const previewUnavailable = ref<Partial<Record<string, boolean>>>({})
const isSuper = computed(() => session.account?.role === 'super_admin')
function feeDraft(item: FeeConfig): FeeSnapshot {
  const amount = amountYuan.value[item.communityId]
  return {
    mode: item.mode,
    amountCents: item.mode === 'paid' && amount != null ? Math.round(amount * 100) : null,
    offlineInstructions: item.mode === 'paid' ? item.offlineInstructions?.trim() || null : null,
  }
}
function canSave(item: FeeConfig) {
  const saved = savedFees.value[item.communityId]
  const draft = feeDraft(item)
  if (!saved || !draft.mode || busy.value) return false
  if (draft.mode === 'paid' && (!draft.amountCents || !Number.isInteger(draft.amountCents)
    || draft.amountCents < 1 || draft.amountCents > 2147483647)) return false
  return draft.mode !== saved.mode || draft.amountCents !== saved.amountCents || draft.offlineInstructions !== saved.offlineInstructions
}
async function load() {
  const directory = await unwrap(client.GET('/api/v1/admin/membership-fees/organizations', options()))
  if (!directory) throw new Error('无法读取组织列表')
  configs.value = directory.items.map(item => ({ communityId: item.id, communityName: item.name, mode: null, amountCents: null, offlineInstructions: null, paymentQrUrl: null }))
  if (isSuper.value) await loadOperators()
  await Promise.all(configs.value.map(async item => {
    const saved = await unwrap(client.GET('/api/v1/admin/communities/{communityId}/membership', { ...options(), params: { path: { communityId: item.communityId } } }))
    if (!saved) return
    const mode = saved.mode === 'free' || saved.mode === 'paid' ? saved.mode : null
    const offlineInstructions = saved.offlineInstructions?.trim() || null
    Object.assign(item, { mode, amountCents: saved.amountCents ?? null, offlineInstructions, paymentQrUrl: saved.paymentQrUrl ?? null })
    amountYuan.value[item.communityId] = saved.amountCents == null ? undefined : saved.amountCents / 100
    savedFees.value[item.communityId] = feeDraft(item)
    previews.value[item.communityId] = item.paymentQrUrl ?? undefined
    previewUnavailable.value[item.communityId] = false
  }))
  if (isSuper.value) await Promise.all(configs.value.map(item => loadManagers(item.communityId)))
}
async function loadManagers(communityId: string) {
  const result = await unwrap(client.GET('/api/v1/admin/communities/{communityId}/membership/managers', {
    ...options(), params: { path: { communityId }, query: { includeReview: true } },
  }))
  if (result) grants.value[communityId] = result.items
}
async function save(item: FeeConfig) {
  if (!canSave(item)) return
  const draft = feeDraft(item)
  if (!draft.mode) return
  busy.value = true
  try {
    await unwrap(client.PUT('/api/v1/admin/communities/{communityId}/membership', { ...options(),
      params: { path: { communityId: item.communityId }, header: { 'X-CSRF-Token': session.csrfToken } },
      body: { mode: draft.mode, amountCents: draft.amountCents ?? undefined, offlineInstructions: draft.offlineInstructions ?? undefined },
    }))
    savedFees.value[item.communityId] = draft
    ElMessage.success('会费配置已保存')
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '保存失败') }
  finally { busy.value = false }
}
async function setManager(item: FeeConfig, adminId: string, permission: ManagerPermission, allowed: boolean) {
  const communityId = item.communityId
  if (!isSuper.value || !adminId || savingGrant.value[communityId]) return
  const epoch = session.epoch
  const label = managerPermissions[permission]
  savingGrant.value[communityId] = true
  try {
    if (!allowed) await ElMessageBox.confirm(`撤销该管理员在「${item.communityName}」的${label}权限？`, `撤销${label}权限`, { type: 'warning' })
    if (session.epoch !== epoch || !isSuper.value) return
    const body = permission === 'canManageMembership'
      ? { canManageMembership: allowed }
      : { canReviewMembershipApplications: allowed }
    await unwrap(client.PUT('/api/v1/admin/communities/{communityId}/membership/managers/{adminId}', { ...options(),
      params: { path: { communityId, adminId }, header: { 'X-CSRF-Token': session.csrfToken } }, body,
    }))
    if (session.epoch !== epoch || !isSuper.value) return
    await loadManagers(communityId)
    if (session.epoch !== epoch) return
    if (allowed && selectedOperator.value[communityId] === adminId) selectedOperator.value[communityId] = ''
    ElMessage.success(`${allowed ? '已授予' : '已撤销'}${label}权限`)
  } catch (error) {
    if (session.epoch === epoch && error !== 'cancel' && error !== 'close') ElMessage.error(error instanceof Error ? error.message : '授权操作失败')
  } finally { savingGrant.value[communityId] = false }
}
async function upload(item: FeeConfig, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const id = item.communityId
  if (!file || busy.value || savedFees.value[id]?.mode !== 'paid') return
  const mimeType = file.type
  if (mimeType !== 'image/png' && mimeType !== 'image/jpeg') {
    ElMessage.error('请选择 PNG 或 JPG 图片')
    return
  }
  busy.value = true
  uploadingId.value = id
  try {
    const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] ?? ''); reader.onerror = reject; reader.readAsDataURL(file) })
    const result = await unwrap(client.POST('/api/v1/admin/communities/{communityId}/membership/payment-qr', { ...options(),
      params: { path: { communityId: id }, header: { 'X-CSRF-Token': session.csrfToken } }, body: { base64, mimeType },
    }))
    if (!result?.paymentQrUrl) throw new Error('二维码上传未完成')
    item.paymentQrUrl = result.paymentQrUrl
    const url = new URL(result.paymentQrUrl, window.location.origin)
    url.searchParams.set('preview', String(Date.now()))
    const image = new Image()
    image.src = url.href
    try {
      await image.decode()
      previews.value[id] = url.href
      previewUnavailable.value[id] = false
      ElMessage.success('组织收款码已上传')
    } catch {
      previewUnavailable.value[id] = true
      ElMessage.warning('收款码已上传，暂时无法预览')
    }
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : '二维码上传失败') }
  finally { busy.value = false; uploadingId.value = undefined }
}
onMounted(() => { void load().catch(error => ElMessage.error(error instanceof Error ? error.message : '组织信息加载失败')) })
</script>

<template>
  <section class="membership-page">
    <h1>组织会费</h1>
    <p class="page-description">按组织维护入会方式、应缴金额和线下缴费信息。</p>
    <el-card v-for="item in configs" :key="item.communityId" class="organization-card">
      <template #header><div class="org-heading"><div><h2>{{ item.communityName }}</h2><small>组织编号：{{ item.communityId }}</small></div>
        <el-tag v-if="!savedFees[item.communityId]?.mode" type="info">未配置</el-tag>
        <el-tag v-else :type="savedFees[item.communityId]?.mode === 'free' ? 'success' : 'warning'">{{ savedFees[item.communityId]?.mode === 'free' ? '免费' : '收费' }}</el-tag>
      </div></template>
      <el-form label-position="top">
        <section class="membership-fee-section">
          <h3>会费设置</h3>
          <el-form-item label="入会方式"><el-radio-group v-model="item.mode"><el-radio value="free">免费入会</el-radio><el-radio value="paid">收费入会</el-radio></el-radio-group></el-form-item>
          <el-form-item v-if="item.mode === 'paid'" label="应缴金额（人民币元）"><el-input-number v-model="amountYuan[item.communityId]" :min="0.01" :precision="2" :step="1" :value-on-clear="null" placeholder="请输入金额" /></el-form-item>
          <el-form-item v-if="item.mode === 'paid'" label="线下缴费说明"><el-input v-model="item.offlineInstructions" type="textarea" :rows="3" maxlength="1000" show-word-limit /></el-form-item>
          <div v-if="item.mode === 'paid'" class="qr-panel">
            <div>
              <h4>组织收款码</h4>
              <p v-if="savedFees[item.communityId]?.mode !== 'paid'">保存收费设置后可上传</p>
              <p v-else-if="uploadingId === item.communityId">正在处理二维码…</p>
              <p v-else-if="!item.paymentQrUrl">尚未上传</p>
              <p v-else-if="previewUnavailable[item.communityId]">{{ previews[item.communityId] ? '新图无法预览，当前显示上一张' : '已上传，暂时无法预览' }}</p>
              <p v-else>已上传</p>
            </div>
            <img v-if="savedFees[item.communityId]?.mode === 'paid' && previews[item.communityId]" :src="previews[item.communityId]"
              alt="组织收款码预览" @error="previews[item.communityId] = undefined; previewUnavailable[item.communityId] = true">
            <label class="upload-button" :class="{ 'is-disabled': busy || savedFees[item.communityId]?.mode !== 'paid' }">
              <input type="file" accept="image/png,image/jpeg" :disabled="busy || savedFees[item.communityId]?.mode !== 'paid'" @change="upload(item, $event)">
              {{ item.paymentQrUrl && savedFees[item.communityId]?.mode === 'paid' ? '更换二维码' : '上传二维码' }}
            </label>
          </div>
          <el-button type="primary" :loading="busy" :disabled="!canSave(item)" @click="save(item)">保存会费设置</el-button>
        </section>
        <section v-if="isSuper" class="membership-manager-section">
          <h3>管理员授权 · {{ item.communityName }}</h3>
          <div v-if="grants[item.communityId]?.length" class="manager-list">
            <div v-for="manager in grants[item.communityId]" :key="manager.id" class="manager-row">
              <span>{{ manager.displayName }}</span>
              <div class="manager-permissions">
                <el-switch
                  v-for="(label, permission) in managerPermissions"
                  :key="permission"
                  :model-value="manager[permission]"
                  :aria-label="manager.displayName + '的' + label + '权限'"
                  :active-text="label"
                  :disabled="savingGrant[item.communityId]"
                  @change="setManager(item, manager.id, permission, $event === true)"
                />
              </div>
            </div>
          </div>
          <p v-else class="manager-empty">该组织尚未授权普通管理员</p>
          <div class="grant-action"><el-select v-model="selectedOperator[item.communityId]" placeholder="选择普通管理员" :disabled="savingGrant[item.communityId]">
            <el-option v-for="user in operators.filter(user => !grants[item.communityId]?.some(manager => manager.id === user.id))" :key="user.id" :label="user.displayName" :value="user.id" />
          </el-select>
            <el-button v-if="moreOperators" link :loading="loadingOperators" @click="loadOperators">
              {{ loadingOperators ? '加载中' : operatorError ? '管理员加载失败，重试' : '加载更多管理员' }}
            </el-button>
            <span v-else class="manager-empty">{{ operators.length ? '没有更多管理员' : '暂无普通管理员' }}</span>
            <el-button
              v-for="(label, permission) in managerPermissions"
              :key="permission"
              :disabled="!selectedOperator[item.communityId] || savingGrant[item.communityId]"
              @click="setManager(item, selectedOperator[item.communityId]!, permission, true)"
            >授予{{ label }}</el-button>
          </div>
        </section>
      </el-form>
    </el-card>
  </section>
</template>

<style scoped>
.membership-page { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.organization-card { max-width: 820px; min-width: 0; }
.org-heading, .manager-row, .grant-action { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.org-heading > div, .manager-row > span { min-width: 0; overflow-wrap: anywhere; }
.org-heading .el-tag, .manager-row .el-button { flex-shrink: 0; }
h2, h3, h4 { margin: 0 0 8px; }
.org-heading small, .qr-panel p, .manager-empty { color: var(--el-text-color-secondary); }
.membership-fee-section h3, .membership-manager-section h3 { margin-bottom: 16px; overflow-wrap: anywhere; }
.membership-manager-section { margin-top: 24px; padding-top: 24px; border-top: 1px solid var(--el-border-color-lighter); }
.qr-panel { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 16px; margin-bottom: 20px; background: var(--el-fill-color-lighter); border-radius: 8px; }
.qr-panel > div { flex: 1 1 230px; min-width: 0; }
.qr-panel p { margin: 0; }
.qr-panel img { max-width: min(150px, 100%); max-height: 150px; object-fit: contain; }
.upload-button { color: var(--el-color-primary); cursor: pointer; }
.upload-button.is-disabled { color: var(--el-text-color-placeholder); cursor: not-allowed; opacity: .55; }
.upload-button input { display: none; }
.manager-list { display: grid; gap: 8px; }
.manager-row, .manager-permissions { flex-wrap: wrap; }
.manager-permissions { display: flex; gap: 4px 16px; }
.manager-empty { margin: 0; font-size: 14px; }
.grant-action { flex-wrap: wrap; justify-content: flex-start; gap: 8px 12px; margin-top: 12px; }
.grant-action .el-select { flex: 0 1 240px; min-width: 0; max-width: 100%; }
.grant-action .el-button + .el-button { margin-left: 0; }
</style>
