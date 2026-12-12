<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { AdminRequestError, canReviewMembershipApplications, errorMessage, formatDate, refreshMembershipReviewAccess } from '../../services/admin'
import { membershipApplicationPageSize as pageSize, membershipApplicationsApi as api, type MembershipApplicationMode } from '../../services/membership-applications'
import { useRequestScope } from '../../services/request-scope'

type Organization = Awaited<ReturnType<typeof api.organizations>>['items'][number]
type Application = Awaited<ReturnType<typeof api.pending>>['items'][number]
const mode = ref<MembershipApplicationMode>('paid')
const isPaid = computed(() => mode.value === 'paid')
const organizations = ref<Organization[]>([])
const organization = ref<Organization | null>(null)
const organizationHasMore = ref(false)
const organizationLoading = ref(false)
const organizationError = ref('')
let organizationOffset = 0
const items = ref<Application[]>([])
const offset = ref(0)
const hasMore = ref(false)
const loading = ref(false)
const listError = ref('')
let requestedOffset = 0

const selectedApplication = ref<Application | null>(null)
const dialogOpen = ref(false)
const proofUrl = ref('')
const proofLoading = ref(false)
const proofReady = ref(false)
const proofError = ref('')
const approving = ref(false)
const approveError = ref('')
const beginOrganizations = useRequestScope(), beginList = useRequestScope()
const beginProof = useRequestScope(), beginApproval = useRequestScope()
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
const showPages = computed(() => offset.value > 0 || hasMore.value)

function reviewError(error: unknown) {
  if (error instanceof AdminRequestError && error.status === 403) void refreshMembershipReviewAccess()
  return errorMessage(error)
}

async function loadOrganizations(reset = false) {
  if (!canReviewMembershipApplications.value || (organizationLoading.value && !reset)) return
  const current = beginOrganizations()
  const target = reset ? 0 : organizationOffset
  organizationLoading.value = true
  organizationError.value = ''
  try {
    const result = await api.organizations(target, mode.value)
    if (!current()) return
    organizations.value = reset ? result.items : [...organizations.value, ...result.items]
    organizationHasMore.value = result.hasMore
    organizationOffset = target + result.items.length
  } catch (error) {
    if (current()) organizationError.value = reviewError(error)
  } finally {
    if (current()) organizationLoading.value = false
  }
}

async function loadPending(target: number) {
  const communityId = organization.value?.id
  if (!communityId || !canReviewMembershipApplications.value) return
  const activeMode = mode.value
  const current = beginList()
  const isCurrent = () => current() && organization.value?.id === communityId && mode.value === activeMode
  requestedOffset = target
  loading.value = true
  listError.value = ''
  try {
    const result = await api.pending(communityId, target, activeMode)
    if (!isCurrent()) return
    if (!result.items.length && target > 0) {
      await loadPending(Math.max(0, target - pageSize))
      return
    }
    items.value = result.items
    offset.value = target
    hasMore.value = result.hasMore
  } catch (error) {
    if (isCurrent()) listError.value = reviewError(error)
  } finally {
    if (isCurrent()) loading.value = false
  }
}

function selectOrganization(id: string | undefined) {
  if (approving.value || id === organization.value?.id) return
  closeProof()
  organization.value = organizations.value.find(item => item.id === id) ?? null
  offset.value = 0
  hasMore.value = false
  items.value = []
  if (organization.value) void loadPending(0)
  else {
    beginList()
    loading.value = false
    listError.value = ''
  }
}

function selectMode(next: string | number | boolean | undefined) {
  if ((next !== 'paid' && next !== 'free') || next === mode.value || approving.value || dialogOpen.value) return
  mode.value = next
  selectOrganization(undefined)
  organizations.value = []
  organizationOffset = 0
  organizationHasMore.value = false
  void loadOrganizations(true)
}

function releaseProofUrl() {
  if (proofUrl.value) globalThis.URL.revokeObjectURL(proofUrl.value)
  proofUrl.value = ''
  proofReady.value = false
}

function closeProof() {
  beginProof()
  releaseProofUrl()
  selectedApplication.value = null
  dialogOpen.value = false
  proofLoading.value = false
  proofError.value = ''
  approveError.value = ''
}

async function loadProof() {
  const communityId = organization.value?.id
  const application = selectedApplication.value
  if (!isPaid.value || !communityId || !application || !canReviewMembershipApplications.value || proofLoading.value || approving.value) return
  const current = beginProof()
  releaseProofUrl()
  proofLoading.value = true
  proofError.value = ''
  try {
    const image = await api.proof(communityId, application.id)
    if (!current()) return
    if (!['image/png', 'image/jpeg'].includes(image.type)) throw new Error('凭证图片格式无法预览。')
    proofUrl.value = globalThis.URL.createObjectURL(image)
  } catch (error) {
    if (current()) proofError.value = reviewError(error)
  } finally {
    if (current()) proofLoading.value = false
  }
}

function preview(application: Application) {
  if (loading.value || dialogOpen.value || !canReviewMembershipApplications.value) return
  selectedApplication.value = application
  dialogOpen.value = true
  if (isPaid.value) void loadProof()
}

function proofFailed() {
  releaseProofUrl()
  proofError.value = '凭证图片无法预览，请重试。'
}

async function approve() {
  const application = selectedApplication.value
  const target = organization.value
  if (!application || !target || !canReviewMembershipApplications.value || approving.value || (isPaid.value && !proofReady.value)) return
  const current = beginApproval()
  approving.value = true
  approveError.value = ''
  try {
    await ElMessageBox.confirm('确认后，「' + application.displayName + '」将成为「' + target.name + '」的在册会员。',
      isPaid.value ? '确认收费入会' : '确认免费入会', { confirmButtonText: '确认通过', cancelButtonText: '取消', type: 'warning' })
    if (!current() || !canReviewMembershipApplications.value) return
    await api.approve(target.id, application.id)
    if (!current()) return
    closeProof()
    items.value = items.value.filter(item => item.id !== application.id)
    ElMessage.success(isPaid.value ? '已核对通过' : '已审核通过')
    await loadPending(offset.value)
    if (current() && !listError.value && !items.value.length) {
      organization.value = null
      organizations.value = organizations.value.filter(item => item.id !== target.id)
      organizationOffset = 0
      await loadOrganizations(true)
    }
  } catch (error) {
    if (current() && error !== 'cancel' && error !== 'close') approveError.value = reviewError(error)
  } finally {
    if (current()) approving.value = false
  }
}

onMounted(() => loadOrganizations())
onScopeDispose(releaseProofUrl)
</script>

<template>
  <section v-if="canReviewMembershipApplications">
    <h1>{{ isPaid ? '收费入会核对' : '免费入会审核' }}</h1>
    <section class="panel">
      <el-form label-position="top" @submit.prevent>
        <el-form-item label="申请类型">
          <el-radio-group :model-value="mode" :disabled="approving || dialogOpen" @change="selectMode">
            <el-radio-button value="paid">收费入会</el-radio-button>
            <el-radio-button value="free">免费入会</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="申请组织">
          <div class="organization-picker">
            <el-select
              :model-value="organization?.id"
              placeholder="请选择申请组织"
              clearable
              :disabled="approving || dialogOpen"
              :loading="organizationLoading"
              @change="selectOrganization"
            >
              <el-option v-for="item in organizations" :key="item.id" :label="item.name" :value="item.id" />
            </el-select>
            <el-button v-if="organizationHasMore && !organizationError" :loading="organizationLoading" @click="loadOrganizations()">
              加载更多组织
            </el-button>
          </div>
        </el-form-item>
      </el-form>
      <div v-if="organizationError" class="error-block">
        <el-alert :title="organizationError" type="error" :closable="false" />
        <el-button @click="loadOrganizations(organizationOffset === 0)">重试读取组织</el-button>
      </div>
      <p v-if="!organizationLoading && !organizationError && !organizations.length">{{ isPaid ? '暂无可核对的组织。' : '暂无可审核的组织。' }}</p>
      <template v-if="organization">
        <div class="pending-heading">
          <h2>{{ isPaid ? '待核对申请' : '待审核申请' }} · {{ organization.name }}</h2>
          <el-button v-if="!listError" :disabled="loading || approving" @click="loadPending(0)">刷新列表</el-button>
        </div>
        <div v-if="listError" class="error-block">
          <el-alert :title="listError" type="error" :closable="false" />
          <el-button :disabled="approving" @click="loadPending(requestedOffset)">重试读取申请</el-button>
        </div>
        <el-table v-loading="loading" :data="items" row-key="id" :empty-text="listError || (isPaid ? '暂无待核对申请' : '暂无待审核申请')">
          <el-table-column prop="displayName" label="申请人" min-width="130" />
          <el-table-column v-if="isPaid" label="提交时应缴" min-width="120">
            <template #default="{ row }">{{ currency.format(row.amountCents / 100) }}</template>
          </el-table-column>
          <el-table-column label="申请时间" min-width="160">
            <template #default="{ row }">{{ formatDate(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="126">
            <template #default="{ row }">
              <el-button link type="primary" :disabled="loading || approving" @click="preview(row)">{{ isPaid ? '查看凭证' : '查看申请' }}</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="showPages" class="pages">
          <el-button :disabled="loading || approving || !offset" @click="loadPending(offset - pageSize)">上一页</el-button>
          <span>第 {{ Math.floor(offset / pageSize) + 1 }} 页</span>
          <el-button :disabled="loading || approving || !hasMore" @click="loadPending(offset + pageSize)">下一页</el-button>
        </div>
      </template>
    </section>
    <el-dialog
      v-model="dialogOpen"
      :title="isPaid ? '核对支付凭证' : '审核免费入会'"
      width="min(600px, calc(100vw - 32px))"
      :show-close="!approving"
      :close-on-click-modal="false"
      :close-on-press-escape="!approving"
      destroy-on-close
      @close="closeProof"
    >
      <template v-if="selectedApplication">
        <dl class="proof-details">
          <div><dt>申请组织</dt><dd>{{ organization?.name }}</dd></div>
          <div><dt>申请人</dt><dd>{{ selectedApplication.displayName }}</dd></div>
          <div v-if="isPaid"><dt>提交时应缴</dt><dd>{{ currency.format(selectedApplication.amountCents / 100) }}</dd></div>
        </dl>
        <p v-if="isPaid">请核对收款方和实际到账金额。如有差额，请在线下收齐后再核对通过。</p>
        <p v-if="isPaid && (proofLoading || (proofUrl && !proofReady))" role="status">正在读取凭证…</p>
        <div v-if="isPaid && proofError" class="error-block">
          <el-alert :title="proofError" type="error" :closable="false" />
          <el-button @click="loadProof">重试读取凭证</el-button>
        </div>
        <img v-if="isPaid && proofUrl" :src="proofUrl" alt="申请人上传的支付凭证" class="proof-image" @load="proofReady = true" @error="proofFailed">
        <el-alert v-if="approveError" :title="approveError" type="error" :closable="false" />
      </template>
      <template #footer>
        <el-button :disabled="approving" @click="closeProof">关闭</el-button>
        <el-button type="primary" :disabled="isPaid && !proofReady" :loading="approving" @click="approve">{{ isPaid ? '核对通过' : '审核通过' }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.organization-picker, .pending-heading, .pages { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.organization-picker .el-select { width: 240px; max-width: 100%; }
.pending-heading { justify-content: space-between; margin-bottom: 12px; }
.pending-heading h2 { margin: 0; overflow-wrap: anywhere; }
.pages { justify-content: flex-end; margin-top: 16px; }
.error-block { display: grid; justify-items: start; gap: 8px; margin-bottom: 12px; }
.proof-details { display: grid; gap: 8px; margin: 0 0 16px; }
.proof-details div { display: flex; gap: 12px; }
.proof-details dt { flex: 0 0 5em; color: var(--el-text-color-secondary); }
.proof-details dd { margin: 0; overflow-wrap: anywhere; }
.proof-image { display: block; max-width: 100%; margin: 0 auto 12px; }
</style>
