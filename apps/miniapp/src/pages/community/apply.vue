<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload, onPullDownRefresh } from '@dcloudio/uni-app'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import { api, errorMessage } from '@/services/api'
import type { ApplicationOrganizationDetail, MembershipApplicationRecord, MembershipApplicationState } from '@/services/api/types'
import { loginPage, navigate, routes } from '@/services/navigation'
import { bootstrapIdentity } from '@/services/wechat'
import {
  chooseMembershipVoucher,
  clearMembershipVoucher,
  downloadOrganizationPaymentQr,
  readMembershipVoucher,
  stageMembershipVoucher,
  type MembershipVoucherDraft,
} from '@/services/wechat/organization-qr'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const communityId = ref('')
const detail = ref<ApplicationOrganizationDetail | null>(null)
const application = ref<MembershipApplicationRecord | null>(null)
const rejection = ref<MembershipApplicationState['rejection']>()
const loading = ref(false), error = ref('')
const qrPath = ref(''), qrLoading = ref(false), qrError = ref('')
const voucher = ref<MembershipVoucherDraft | null>(null)
const pickingVoucher = ref(false), voucherError = ref('')
const submitting = ref(false), submitError = ref('')
let generation = 0, qrGeneration = 0, voucherGeneration = 0, submitGeneration = 0
let visible = false, disposed = false, previewing = false, skipNextShowReload = false

const amountLabel = computed(() => {
  const cents = detail.value?.fee?.amountCents ?? 0
  return `¥${(cents / 100).toFixed(2)}`
})

const currentApplication = computed(() => (
  application.value && application.value.communityId === communityId.value ? application.value : null
))

const currentDetail = computed(() => (
  detail.value && detail.value.communityId === communityId.value ? detail.value : null
))

const displayCommunityName = computed(() => (
  currentApplication.value?.communityName || currentDetail.value?.communityName || ''
))

const showFreeSubmission = computed(() => (
  !currentApplication.value && currentDetail.value?.fee?.mode === 'free'
))

const showPaidSubmission = computed(() => (
  !currentApplication.value && currentDetail.value?.fee?.mode === 'paid'
))

const showSubmissionFooter = computed(() => (
  showFreeSubmission.value || showPaidSubmission.value
))

const profileReady = computed(() => !!session.member?.profileComplete)
function completeProfile() {
  loginPage(routes.membershipApply + '?communityId=' + encodeURIComponent(communityId.value))
}
const canSubmit = computed(() => (
  profileReady.value && !submitting.value && (
    showFreeSubmission.value || (showPaidSubmission.value && !!voucher.value && !pickingVoucher.value)
  )
))

const pendingStatusTag = computed(() => (
  currentApplication.value?.mode === 'free' ? '待审核' : '待核对'
))

const pendingStatusCopy = computed(() => {
  const record = currentApplication.value
  if (record?.mode === 'free') return '申请已提交，等待管理员审核。'
  const due = record?.amountCents == null ? '' : '提交时应缴 ¥' + (record.amountCents / 100).toFixed(2) + '。'
  return due + '缴费凭证已提交，等待组织管理员核对。如有差额，请与组织线下核实并补齐。'
})

function ownerKey() {
  const owner = session.member?.id || session.token || ''
  // 不复用上次被退回的凭证。新选择的凭证只属于本轮重提。
  return owner && rejection.value ? owner + ':' + rejection.value.id : owner
}

function clearQr() {
  qrGeneration++
  qrPath.value = ''
  qrLoading.value = false
  qrError.value = ''
}

function clearVoucherState(clearDraft = false) {
  voucherGeneration++
  pickingVoucher.value = false
  voucherError.value = ''
  submitGeneration++
  submitting.value = false
  submitError.value = ''
  voucher.value = null
  if (clearDraft) clearMembershipVoucher(communityId.value || undefined)
}

function clearAll(clearDraft = false) {
  generation++
  detail.value = null
  application.value = null
  rejection.value = undefined
  loading.value = false
  error.value = ''
  clearQr()
  clearVoucherState(clearDraft)
}

async function loadQr(url: string, targetCommunityId: string) {
  const currentQr = ++qrGeneration
  const token = session.token, epoch = session.epoch
  qrPath.value = ''
  qrError.value = ''
  qrLoading.value = true
  try {
    const file = await downloadOrganizationPaymentQr(url, targetCommunityId)
    if (!visible || currentQr !== qrGeneration || communityId.value !== targetCommunityId || detail.value?.communityId !== targetCommunityId || token !== session.token || epoch !== session.epoch) return
    qrPath.value = file
  } catch (e) {
    if (visible && currentQr === qrGeneration && communityId.value === targetCommunityId && detail.value?.communityId === targetCommunityId) {
      qrError.value = errorMessage(e)
    }
  } finally {
    if (currentQr === qrGeneration) qrLoading.value = false
  }
}

function retryQr() {
  const org = currentDetail.value
  const url = org?.fee?.paymentQrUrl
  if (!org || org.fee?.mode !== 'paid' || !url || qrLoading.value) return
  void loadQr(url, org.communityId)
}

function previewQr() {
  if (previewing || !qrPath.value || qrLoading.value || qrError.value || !currentDetail.value) return
  const current = qrPath.value
  previewing = true
  skipNextShowReload = true
  uni.previewImage({
    current,
    urls: [current],
    showmenu: true,
    fail: () => { skipNextShowReload = false; uni.showToast({ title: '暂时无法放大二维码，请稍后重试', icon: 'none' }) },
    complete: () => { previewing = false },
  })
}

async function selectVoucher() {
  if (!profileReady.value || !showPaidSubmission.value || pickingVoucher.value || submitting.value) return
  const targetCommunityId = communityId.value
  const currentPick = ++voucherGeneration
  const token = session.token, epoch = session.epoch
  pickingVoucher.value = true
  skipNextShowReload = true
  voucherError.value = ''
  submitError.value = ''
  try {
    const picked = await chooseMembershipVoucher()
    if (disposed || currentPick !== voucherGeneration || communityId.value !== targetCommunityId || token !== session.token || epoch !== session.epoch || !showPaidSubmission.value) return
    if (!picked) return
    voucher.value = picked
    stageMembershipVoucher(ownerKey(), session.epoch, targetCommunityId, picked)
  } catch (e) {
    if (!disposed && currentPick === voucherGeneration && communityId.value === targetCommunityId && token === session.token && epoch === session.epoch) {
      voucherError.value = errorMessage(e)
    }
  } finally {
    if (currentPick === voucherGeneration) pickingVoucher.value = false
  }
}

function previewVoucher() {
  if (previewing || !voucher.value?.previewPath || !showPaidSubmission.value) return
  const current = voucher.value.previewPath
  previewing = true
  skipNextShowReload = true
  uni.previewImage({
    current,
    urls: [current],
    fail: () => { skipNextShowReload = false; uni.showToast({ title: '暂时无法预览凭证图片，请稍后重试', icon: 'none' }) },
    complete: () => { previewing = false },
  })
}

async function submitApplication() {
  if (!canSubmit.value) return
  if (showPaidSubmission.value && !voucher.value) return
  const targetCommunityId = communityId.value
  const currentSubmit = ++submitGeneration
  const token = session.token, epoch = session.epoch
  const payload = showPaidSubmission.value && voucher.value
    ? { mimeType: voucher.value.mimeType, base64: voucher.value.base64 }
    : {}
  submitting.value = true
  submitError.value = ''
  voucherError.value = ''
  try {
    const result = await api.submitMembershipApplication(targetCommunityId,
      rejection.value ? { ...payload, reapplyAfterId: rejection.value.id } : payload)
    if (!visible || currentSubmit !== submitGeneration || communityId.value !== targetCommunityId || token !== session.token || epoch !== session.epoch) return
    if (!result?.application || result.application.communityId !== targetCommunityId ||
      !['approved', 'pending_review'].includes(result.application.status)) {
      throw new Error('提交结果异常，请稍后重试')
    }
    application.value = result.application
    rejection.value = undefined
    voucher.value = null
    clearMembershipVoucher(targetCommunityId)
    clearQr()
  } catch (e) {
    if (visible && currentSubmit === submitGeneration && communityId.value === targetCommunityId && token === session.token && epoch === session.epoch) {
      submitError.value = errorMessage(e)
    }
  } finally {
    if (currentSubmit === submitGeneration) submitting.value = false
  }
}

async function load() {
  const targetCommunityId = communityId.value
  clearAll()
  if (!targetCommunityId) {
    error.value = '缺少目标组织，请先选择组织'
    uni.stopPullDownRefresh()
    return
  }
  const current = generation
  loading.value = true
  let token = session.token, epoch = session.epoch
  const isCurrent = () => visible && current === generation && communityId.value === targetCommunityId && token === session.token && epoch === session.epoch
  try {
    await bootstrapIdentity()
    if (!visible || current !== generation || communityId.value !== targetCommunityId) return
    token = session.token
    epoch = session.epoch

    const statusResult = await api.membershipApplication(targetCommunityId)
    if (!isCurrent()) return
    const existing = statusResult.application
    if (existing === undefined) throw new Error('返回的申请状态不完整，请重试')
    if (statusResult.rejection) {
      const previous = statusResult.rejection
      if (existing !== null || previous.communityId !== targetCommunityId || !previous.id || !previous.reason?.trim()) {
        throw new Error('返回的申请状态不匹配，请重试')
      }
      rejection.value = previous
    }
    if (existing) {
      if (existing.communityId !== targetCommunityId || !['approved', 'pending_review'].includes(existing.status)) {
        throw new Error('返回的申请状态不匹配，请重试')
      }
      application.value = existing
      clearMembershipVoucher(targetCommunityId)
      return
    }

    const result = await api.applicationOrganization(targetCommunityId)
    if (!isCurrent()) return
    if (result.communityId !== targetCommunityId) throw new Error('返回的组织信息不匹配，请重试')
    detail.value = result
    if (result.fee?.mode === 'paid') {
      voucher.value = readMembershipVoucher(ownerKey(), session.epoch, targetCommunityId)
      if (result.fee.paymentQrUrl) void loadQr(result.fee.paymentQrUrl, result.communityId)
    } else {
      clearMembershipVoucher(targetCommunityId)
    }
  } catch (e) {
    if (visible && current === generation && communityId.value === targetCommunityId) {
      detail.value = null
      application.value = null
      clearQr()
      error.value = errorMessage(e)
    }
  } finally {
    if (current === generation) loading.value = false
    uni.stopPullDownRefresh()
  }
}

function openOrganizationList() {
  navigate(routes.membershipOrganizations, true)
}

onLoad(options => {
  const nextId = typeof options?.communityId === 'string' ? options.communityId.trim() : ''
  if (nextId !== communityId.value) {
    skipNextShowReload = false
    clearAll()
  }
  communityId.value = nextId
})

watch(() => [session.token, session.epoch], () => {
  skipNextShowReload = false
  clearMembershipVoucher()
  clearAll(true)
  if (visible) void load()
}, { flush: 'sync' })

onShow(() => {
  disposed = false
  visible = true
  if (pickingVoucher.value || previewing || skipNextShowReload) {
    skipNextShowReload = false
    return
  }
  void load()
})
onHide(() => {
  visible = false
  if (pickingVoucher.value || previewing || skipNextShowReload) return
  generation++
  loading.value = false
  clearQr()
})
onUnload(() => {
  disposed = true
  visible = false
  skipNextShowReload = false
  clearAll()
})
function refreshInstructions() {
  if (loading.value || submitting.value || pickingVoucher.value) {
    uni.stopPullDownRefresh()
    return
  }
  void load()
}
onPullDownRefresh(refreshInstructions)
</script>

<template>
  <view
    class="page-pad apply-page"
    :class="{ 'with-footer': showSubmissionFooter }"
  >
    <PageReturn />
    <view
      v-if="!communityId && !loading"
      class="empty"
    >
      <view class="error">{{ error || '缺少目标组织，请先选择组织' }}</view>
      <button
        class="text-button"
        @click="openOrganizationList"
      >
        去选择组织
      </button>
    </view>
    <RequestState
      v-else
      :loading="loading"
      :error="error"
      @retry="load"
    />

    <template v-if="currentApplication && !loading && !error">
      <view class="card org-card">
        <view class="org-label">申请组织</view>
        <view class="org-name">{{ displayCommunityName }}</view>
        <text
          v-if="currentApplication.status === 'pending_review'"
          class="tag paid status-tag"
        >
          {{ pendingStatusTag }}
        </text>
        <text
          v-else
          class="tag org-tag status-tag"
        >
          已通过
        </text>
        <view
          v-if="currentApplication.status === 'pending_review'"
          class="status-copy"
        >
          {{ pendingStatusCopy }}
        </view>
        <view
          v-else
          class="status-copy"
        >
          已成为该组织的在册会员
        </view>
      </view>
    </template>

    <template v-else-if="currentDetail && !loading && !error">
      <view class="card org-card">
        <view class="org-label">申请组织</view>
        <view class="org-name">{{ currentDetail.communityName }}</view>
        <view v-if="rejection" class="rejection">
          <view class="rejection-title">上次在册申请未通过</view>
          <view>{{ rejection.reason }}</view>
          <view v-if="currentDetail.fee?.mode === 'paid'">请核对原因后重新选择缴费凭证。如已缴费，请先联系组织核实，避免重复缴费。</view>
        </view>
        <text
          v-if="currentDetail.fee?.mode === 'free'"
          class="tag org-tag"
        >
          无需缴纳会费
        </text>
        <view
          v-else-if="currentDetail.fee?.mode === 'paid'"
          class="org-amount"
        >
          应缴会费 {{ amountLabel }}
        </view>
        <view
          v-else
          class="org-unconfigured"
        >
          <view class="unconfigured-text">该组织尚未设置入会方式，暂时无法申请在册会员。请联系社群管理员确认。</view>
          <button
            class="text-button retry-inline"
            @click="load"
          >
            重新加载说明
          </button>
        </view>
      </view>

      <view
        v-if="currentDetail.fee?.mode === 'paid'"
        class="card qr-card"
      >
        <view class="card-heading">{{ currentDetail.fee.paymentQrUrl ? '组织收款二维码' : '缴费说明' }}</view>
        <view
          v-if="currentDetail.fee.paymentQrUrl"
          class="qr-box"
        >
          <text
            v-if="qrLoading"
            class="qr-status"
          >
            正在加载收款码…
          </text>
          <view
            v-else-if="qrError || !qrPath"
            class="qr-failed"
          >
            <text class="qr-error-text">{{ qrError || '收款二维码未能加载' }}</text>
            <button
              class="secondary qr-retry"
              @click="retryQr"
            >
              重试加载二维码
            </button>
          </view>
          <image
            v-else
            class="qr-image"
            :src="qrPath"
            mode="aspectFit"
            :show-menu-by-longpress="true"
            :aria-label="currentDetail.communityName + '收款二维码'"
            @click="previewQr"
            @error="qrPath = ''; qrError = '收款二维码显示失败，请重试'"
          />
        </view>
        <view
          v-else
          class="offline-copy"
        >
          {{ currentDetail.fee.offlineInstructions
            ? '社群暂未提供收款码，请按以下说明缴费。如有疑问，请联系社群管理员。'
            : '社群暂未提供收款码，请先联系社群管理员确认缴费方式。' }}
        </view>
        <button
          v-if="qrPath && !qrLoading && !qrError"
          class="text-button qr-preview-button"
          @click="previewQr"
        >
          点击放大收款二维码
        </button>
        <view
          v-if="currentDetail.fee.offlineInstructions"
          class="offline-copy"
        >
          {{ currentDetail.fee.offlineInstructions }}
        </view>
        <view
          v-else-if="currentDetail.fee.paymentQrUrl"
          class="offline-copy"
        >
          请按该组织线下方式完成缴费后，上传支付成功的截图凭证。
        </view>
        <view class="offline-copy">如会费或收款码有变，请先联系组织核对，差额由双方线下结清。</view>
        <button
          v-if="!currentDetail.fee.paymentQrUrl"
          class="text-button retry-inline"
          :disabled="submitting || pickingVoucher"
          @click="refreshInstructions"
        >
          刷新缴费说明
        </button>
      </view>

      <view
        v-if="showPaidSubmission && profileReady"
        class="card voucher-card"
      >
        <view class="card-heading">上传缴费凭证（必填）</view>
        <view class="voucher-hint">请上传 1 张 PNG 或 JPG 格式的支付成功截图，大小不超过 2 MB。</view>

        <view
          v-if="voucher"
          class="voucher-selected row"
        >
          <image
            class="voucher-thumb"
            :src="voucher.previewPath"
            mode="aspectFill"
            aria-label="已选缴费凭证"
            @click="previewVoucher"
          />
          <view class="grow">
            <view class="voucher-state">已选择缴费凭证</view>
            <view class="voucher-actions row">
              <button
                class="text-button voucher-action-btn"
                :disabled="submitting || pickingVoucher"
                @click="previewVoucher"
              >
                预览
              </button>
              <button
                class="text-button voucher-action-btn"
                :disabled="submitting || pickingVoucher"
                @click="selectVoucher"
              >
                更换
              </button>
            </view>
          </view>
        </view>

        <button
          v-else
          class="voucher-upload"
          :disabled="pickingVoucher || submitting"
          @click="selectVoucher"
        >
          {{ pickingVoucher ? '正在读取凭证…' : '＋ 上传缴费凭证' }}
        </button>

        <view
          v-if="voucherError"
          class="error voucher-error"
        >
          {{ voucherError }}
        </view>
      </view>
    </template>

    <view
      v-if="showSubmissionFooter"
      class="fixed-footer apply-footer"
    >
      <view
        v-if="submitError"
        class="error submit-error"
      >
        {{ submitError }}
      </view>
      <button v-if="!profileReady" class="primary submit-button" @click="completeProfile">完善资料后申请</button>
      <button
        v-else
        class="primary submit-button"
        :disabled="!canSubmit"
        :loading="submitting"
        @click="submitApplication"
      >
        {{ submitting ? '正在提交…' : rejection ? '重新提交申请' : '提交申请' }}
      </button>
      <view
        v-if="profileReady && showPaidSubmission && !voucher && !submitting"
        class="footer-hint"
      >
        上传缴费凭证后可提交申请
      </view>
    </view>
  </view>
</template>

<style scoped>
.apply-page { min-height: 100vh; padding-bottom: calc(48rpx + env(safe-area-inset-bottom)); }
.apply-page.with-footer { padding-bottom: calc(220rpx + env(safe-area-inset-bottom)); }
.org-card, .qr-card, .voucher-card { padding: 34rpx; border: 1rpx solid #e1ebe5; border-radius: 32rpx; background: #fff; margin-bottom: 24rpx; }
.org-label { font-size: 28rpx; line-height: 1.5; color: #52665d; }
.org-name { margin: 8rpx 0 20rpx; font-size: 46rpx; font-weight: 700; line-height: 1.35; color: #103f31; overflow-wrap: anywhere; }
.org-tag { padding: 8rpx 18rpx; border-radius: 12rpx; background: #e3f3e9; color: #146341; font-size: 26rpx; font-weight: 500; }
.status-tag { padding: 8rpx 18rpx; border-radius: 12rpx; font-size: 26rpx; font-weight: 500; }
.status-copy { margin-top: 22rpx; font-size: 27rpx; line-height: 1.65; color: #52665d; }
.rejection { margin: 22rpx 0; padding: 22rpx; border-radius: 18rpx; background: #fff1ec; color: #b14e32; font-size: 26rpx; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.rejection-title { margin-bottom: 6rpx; font-weight: 600; }
.org-amount { font-size: 38rpx; font-weight: 700; line-height: 1.4; color: #103f31; font-variant-numeric: tabular-nums; }
.org-unconfigured { padding-top: 4rpx; }
.unconfigured-text { font-size: 27rpx; line-height: 1.65; color: #52665d; }
.retry-inline { min-height: 88rpx; margin-top: 8rpx; padding: 0; font-size: 26rpx; line-height: 88rpx; text-align: left; }
.card-heading { font-size: 32rpx; font-weight: 600; line-height: 1.45; color: #172832; margin-bottom: 12rpx; }
.qr-box { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 320rpx; max-width: 100%; min-height: 320rpx; margin: 20rpx auto; padding: 20rpx; border: 2rpx dashed #aebfb4; border-radius: 18rpx; background: #f8faf8; text-align: center; }
.qr-image { display: block; width: 280rpx; height: 280rpx; }
.qr-status { font-size: 26rpx; line-height: 1.6; color: #40584a; }
.qr-failed { display: flex; flex-direction: column; align-items: center; gap: 20rpx; }
.qr-error-text { font-size: 25rpx; line-height: 1.6; color: #b14e32; overflow-wrap: anywhere; }
.qr-retry { min-height: 88rpx; padding: 0 28rpx; border-radius: 20rpx; font-size: 26rpx; font-weight: 600; line-height: 88rpx; }
.qr-preview-button { display: block; min-height: 76rpx; margin: 0 auto 10rpx; padding: 0 20rpx; font-size: 26rpx; line-height: 76rpx; text-align: center; }
.offline-copy { margin-top: 8rpx; font-size: 26rpx; line-height: 1.65; color: #52665d; white-space: pre-wrap; overflow-wrap: anywhere; }
.voucher-hint { font-size: 25rpx; line-height: 1.6; color: #52665d; margin-bottom: 22rpx; }
.voucher-upload { width: 100%; min-height: 96rpx; border: 2rpx dashed #9bbbaa; border-radius: 24rpx; background: #f2f8f4; color: #154e3d; font-size: 29rpx; font-weight: 500; line-height: 96rpx; text-align: center; }
.voucher-selected { gap: 24rpx; align-items: center; }
.voucher-thumb { width: 112rpx; height: 112rpx; flex-shrink: 0; border-radius: 16rpx; background: #edf3ee; border: 1rpx solid #dbe7e0; }
.voucher-state { font-size: 29rpx; font-weight: 600; color: #103f31; line-height: 1.4; }
.voucher-actions { gap: 28rpx; margin-top: 8rpx; }
.voucher-action-btn { min-height: 72rpx; padding: 0 8rpx; font-size: 27rpx; line-height: 72rpx; color: #17543d; }
.voucher-error { margin-top: 18rpx; font-size: 25rpx; }
.apply-footer { flex-direction: column; align-items: stretch; gap: 12rpx; border-top: 1rpx solid #e1ebe5; }
.submit-error { font-size: 25rpx; padding: 14rpx 18rpx; }
.submit-button { width: 100%; min-height: 88rpx; border-radius: 24rpx; font-size: 30rpx; font-weight: 600; }
.footer-hint { text-align: center; font-size: 24rpx; color: #52665d; line-height: 1.4; }
</style>
