<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, ApiError, errorMessage } from '@/services/api'
import { API_BASE_URL } from '@/services/api/environment'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{readOnly?:boolean;
  group: string; name: string; permissions: string[]; bottom: number; section: string; target: string
}>()
const emit = defineEmits<{ detail: [id: string] }>()
const session = useSessionStore()
const epoch = session.epoch
const owner = session.member?.id
const join = computed(() => props.section === 'members.join')
const paid = computed(() => props.section === 'fees.review')
const permitted = computed(() => !!props.group && session.epoch === epoch && session.member?.id === owner &&
  (join.value || paid.value || props.section === 'members.free') && props.permissions.includes(props.section))
const guidance = computed(() => join.value ? '通过后成为普通成员，不获得在册资格。' :
  paid.value ? '核对实际到账后再通过，凭证本身不代表收款。' : '通过后成为正式在册会员，无需缴费。')

type Application = {
  id: string; name: string; number: string; time: string; summary: string; extra: string
}
const items = ref<Application[]>([])
const current = computed(() => props.target ? items.value.find(item => item.id === props.target) : undefined)
const busy = ref(false), more = ref(false), total = ref<number>(), error = ref(''), denied = ref(false)
const saving = ref(false), done = ref(''), actionError = ref(''), rejecting = ref(false), reason = ref('')
const unavailable = ref('')
const proof = ref(''), proofReady = ref(false), proofError = ref(''), proofTurn = ref(0)
const canDecide = computed(() => !props.readOnly && permitted.value && !!current.value && !busy.value && !error.value &&
  !done.value && (!paid.value || (!!proof.value && proofReady.value)))
const draftWarning = ref('')
let generation = 0, offset = 0, fetchingProof = false

function reset() {
  generation++
  offset = 0
  items.value = []
  total.value = undefined
  busy.value = more.value = denied.value = saving.value = rejecting.value = proofReady.value = false
  done.value = reason.value = error.value = actionError.value = draftWarning.value = unavailable.value = ''
  proofTurn.value++
  fetchingProof = false
  proof.value = proofError.value = ''
}
function accessLost(e: unknown) {
  if (!(e instanceof ApiError) || ![401,403].includes(e.status)) return false
  reset()
  denied.value = true
  error.value = errorMessage(e)
  return true
}
function applicationUnavailable(e: unknown) {
  if (!(e instanceof ApiError) || e.status !== 404 || e.code !== 'MEMBERSHIP_APPLICATION_NOT_FOUND') return false
  // Another reviewer can finish between opening this application and fetching its proof.
  reset()
  unavailable.value = '申请可能已处理或凭证已失效，请返回列表核对最新状态。'
  return true
}
function returnToQueue() {
  uni.navigateBack({ delta: 1 })
}

// Only the unsent reason is retained. Credentials, applicant details and the proof never enter storage.
const draftKey = computed(() => !join.value && permitted.value && API_BASE_URL && owner && props.target
  ? ['huiju:review', API_BASE_URL, owner, props.group, props.section, props.target].join(':') : '')
function storeReason(value: string) {
  reason.value = value
  actionError.value = draftWarning.value = ''
  try {
    if (!draftKey.value) {
      if (value) draftWarning.value = '本次输入未保存到本机，请勿离开页面'
      return
    }
    if (value) uni.setStorageSync(draftKey.value, value)
    else uni.removeStorageSync(draftKey.value)
  } catch {
    draftWarning.value = value ? '本机无法保存草稿，请勿离开页面' : '本机草稿未清除'
  }
}
async function restoreReason(turn: number) {
  if (!draftKey.value || !current.value) return
  try {
    const draft = uni.getStorageSync(draftKey.value)
    if (typeof draft !== 'string' || !draft) return
    const result = await uni.showModal({
      title: '恢复未提交的原因？', content: '这份申请还有未提交的不通过原因。恢复后仍需确认才会提交。',
      confirmText: '恢复', cancelText: '放弃',
    })
    if (turn !== generation) return
    if (result.confirm) { reason.value = draft; rejecting.value = true }
    else if (result.cancel) storeReason('')
  } catch { if (turn === generation) draftWarning.value = '本机草稿暂时无法恢复' }
}
function displayTime(value: string) {
  const parts = /^(\d{4})-(\d\d)-(\d\d) (\d\d:\d\d)/.exec(value)
  if (!parts) return value
  const year = new Date(Date.now() + 8 * 3600000).getUTCFullYear()
  return (Number(parts[1]) === year ? '' : parts[1] + ' 年 ') + parts[2] + ' 月 ' + parts[3] + ' 日 ' + parts[4]
}
async function requestPage() {
  const target = props.target || undefined
  if (join.value) {
    const page = await api.joinQueue(props.group, offset, target)
    return {
      total: page.total, hasMore: page.hasMore,
      items: page.items.map(row => ({
        id: row.id, name: row.name, number: row.number, summary: '申请加入社群',
        extra: row.invited ? '受邀申请' : '自主申请',
        time: displayTime(new Date(Date.parse(row.createdAt) + 8 * 3600000).toISOString().replace('T', ' ')),
      })),
    }
  }
  const charge = paid.value
  const page = await api.officeWork(props.group, {
    section: charge ? 'fees.review' : 'members.free', target, offset, limit: 20,
  })
  return {
    total: page.total, hasMore: page.hasMore,
    items: page.items.map(row => {
      const [number, name, time, , amount] = row.cells
      if (row.action !== (charge ? 'paid' : 'free') || !amount || !number) throw new Error('申请已变更，请重新加载')
      return {
        id: row.id, name: name || '会员', number, time: displayTime(time),
        summary: charge ? '提交时应缴 ¥' + amount : '普通成员申请在册', extra: charge ? '' : '应缴 ¥' + amount,
      }
    }),
  }
}
async function load(append = false) {
  if (!permitted.value || busy.value || saving.value || (append && (!more.value || !!props.target))) return
  if (!append) reset()
  const turn = generation
  busy.value = true
  error.value = ''
  try {
    const page = await requestPage()
    if (turn !== generation) return
    const merged = new Map(items.value.map(row => [row.id, row]))
    for (const row of page.items) {
      if (!props.target || row.id === props.target) merged.set(row.id, row)
    }
    items.value = [...merged.values()]
    total.value = page.total
    offset += page.items.length
    more.value = page.hasMore && page.items.length > 0
    if (current.value) {
      if (paid.value) void loadProof()
      if (!props.readOnly) await restoreReason(turn)
    }
  } catch (e) {
    if (turn === generation && !accessLost(e)) error.value = errorMessage(e)
  } finally { if (turn === generation) busy.value = false }
}
async function loadProof() {
  const row = current.value
  if (!paid.value || !row || !permitted.value || saving.value || fetchingProof) return
  const turn = ++proofTurn.value
  fetchingProof = true
  proofReady.value = false
  proofError.value = proof.value = ''
  try {
    const result = await api.officeProof(props.group, { target: row.id })
    if (turn !== proofTurn.value) return
    if (!result.image) throw new Error('缴费凭证未加载，请重试')
    proof.value = result.image
  } catch (e) {
    if (turn !== proofTurn.value || accessLost(e) || applicationUnavailable(e)) return
    proofError.value = errorMessage(e)
  } finally { if (turn === proofTurn.value) fetchingProof = false }
}
function onProof(event: { currentTarget: unknown }, success: boolean) {
  const el = event.currentTarget as { dataset?: { turn?: number | string } } | null
  if (Number(el?.dataset?.turn) !== proofTurn.value || !proof.value) return
  proofReady.value = success
  if (!success) { proof.value = ''; proofError.value = '缴费凭证无法显示，请重新加载' }
}
function decline() {
  if (saving.value || !canDecide.value) return
  if (join.value) { void decide(false); return }
  if (rejecting.value) storeReason('')
  rejecting.value = !rejecting.value
  actionError.value = ''
}
function reasonChanged(event: unknown) {
  inputReason((event as {detail:{value:string}}).detail.value)
}
function inputReason(value: string) {
  if (rejecting.value && canDecide.value && !saving.value) storeReason(value)
}
async function decide(approve: boolean) {
  const row = current.value
  if (!row || !canDecide.value || saving.value) return
  if (!join.value && (approve ? rejecting.value : !rejecting.value)) return
  const detail = approve || join.value ? '' : reason.value.trim()
  if (!approve && !join.value && (!detail || Array.from(detail).length > 500)) {
    actionError.value = '请填写 1 至 500 字的不通过原因'
    return
  }
  const turn = generation, group = props.group
  const result = approve ? (join.value ? '通过后成为普通成员。' : '通过后成为正式在册会员。') :
    (join.value ? '本次申请将不通过。' : '申请人将看到以下原因\n' + detail + (paid.value ? '\n此操作不会退款。' : ''))
  saving.value = true
  actionError.value = ''
  try {
    const answer = await uni.showModal({
      title: !approve ? '确认不通过申请？' : paid.value ? '已核实到账并通过？' : '确认通过申请？',
      content: props.name + '\n' + row.name + ' · ' + row.number + '\n' +
        (paid.value ? row.summary + '\n' : '') + result,
      confirmText: '确认', cancelText: '取消',
    })
    if (turn !== generation || !answer.confirm || !canDecide.value) return
    if (join.value) await api.decideJoin(group, row.id, approve)
    else await api.officeAct(group, {
      target: row.id, reason: detail,
      action: paid.value ? (approve ? 'paid' : 'rejectPaid') : (approve ? 'free' : 'rejectFree'),
    })
    if (turn !== generation) return
    if (!join.value) storeReason('')
    done.value = approve ? '已通过申请' : '已标记为不通过'
    uni.showToast({ title: done.value, icon: 'none' })
    returnToQueue()
  } catch (e) {
    if (turn !== generation || accessLost(e) || applicationUnavailable(e)) return
    if (e instanceof ApiError && (!e.status || e.status === 409 || e.status >= 500)) {
      // A lost response may already have taken effect. Require a fresh server read before retrying.
      reset()
      error.value = e.status === 409 ? errorMessage(e) : '提交结果暂未确认，请重新加载申请核对状态'
    } else actionError.value = errorMessage(e)
  } finally { if (turn === generation) saving.value = false }
}
watch([() => props.group, () => props.section, () => props.target, () => props.permissions.join(','),
  () => session.epoch, () => session.member?.id], () => {
  reset()
  if (permitted.value) void load()
}, { immediate: true, flush: 'sync' })
watch(() => props.bottom, () => { if (!error.value && more.value) void load(true) })
onUnmounted(reset)
</script>
<template>
  <view class="review-page">
    <view v-if="!permitted || denied" class="review-note">{{ error || '暂无此项审核权限' }}</view>
    <view v-else-if="done" class="review-note">{{ done }}</view>
    <view v-else-if="busy && !items.length" class="review-note">正在加载申请…</view>
    <view v-else-if="error && !items.length" class="review-note review-error">
      {{ error }}
      <button class="review-btn review-retry" @click="load()">重新加载申请</button>
    </view>
    <template v-else-if="!target">
      <view class="review-title">待处理{{ total === undefined ? '' : '（' + total + '）' }}</view>
      <view class="review-help">{{ guidance }}</view>
      <view v-if="items.length" class="review-box review-list">
        <button v-for="row in items" :key="row.id" class="review-row" @click="emit('detail', row.id)">
          <view class="review-person">
            <view class="review-name">{{ row.name }}</view>
            <view class="review-desc">{{ row.summary }}</view>
          </view>
          <image class="review-arrow" src="/static/self-ui/right.png" />
        </button>
      </view>
      <view v-if="busy" class="review-note">正在加载更多申请…</view>
      <view v-else-if="error" class="review-note review-error">
        {{ error }}
        <button class="review-btn review-retry" @click="load(true)">重新加载本页</button>
      </view>
      <view v-else class="review-note">{{ !items.length ? '暂无待处理申请' : more ? '上滑加载更多' : '已显示全部申请' }}</view>
    </template>
    <view v-else-if="!current" class="review-note">
      {{ unavailable || '申请已处理或已失效，请返回查看最新名单' }}
      <button class="review-btn review-retry" @click="returnToQueue">返回申请列表</button>
    </view>
    <view v-else class="review-detail">
      <view class="review-box review-summary">
        <view class="review-line">
          <view class="review-title review-person">{{ current.name }}</view>
          <text class="review-state">待处理</text>
        </view>
        <view class="review-desc">用户编号 {{ current.number }}</view>
        <view class="review-line review-about">
          <text>{{ current.summary }}</text>
          <text v-if="current.extra" class="review-extra">{{ current.extra }}</text>
        </view>
        <view class="review-desc">提交于 {{ current.time }}</view>
      </view>
      <template v-if="paid">
        <view class="review-title proof-label">缴费凭证</view>
        <view class="proof-box">
          <image v-if="proof" :key="proofTurn" class="proof-image" mode="widthFix" :src="proof"
            :data-turn="proofTurn" @load="onProof($event, true)" @error="onProof($event, false)" />
          <view v-if="proofError" class="review-note review-error">
            {{ proofError }}
            <button class="review-btn review-retry" @click="loadProof">重新加载凭证</button>
          </view>
          <view v-else-if="!proofReady" class="review-note">正在加载缴费凭证…</view>
        </view>
        <view v-if="proofReady" class="review-help">请核对实际到账金额</view>
      </template>
      <view v-if="rejecting && canDecide" class="reason-area">
        <view class="review-title">不通过原因</view>
        <view class="review-help">申请人可以查看原因并重新申请。{{ paid ? '此操作不会退款。' : '' }}</view>
        <textarea class="review-reason" :value="reason" :disabled="saving" :maxlength="500" :cursor-spacing="120"
          placeholder="请说明需补充或修改的内容（1 至 500 字）" @input="reasonChanged" />
      </view>
      <view v-if="draftWarning" class="review-help review-error">{{ draftWarning }}</view>
      <view v-if="canDecide || saving" class="review-footer">
        <view class="review-guidance" :class="{'review-error': !!actionError}">{{ actionError || guidance }}</view>
        <view class="review-actions">
          <button class="review-btn review-secondary" :disabled="saving" @click="decline">{{ rejecting ? '取消' : '不通过' }}</button>
          <button class="review-btn review-primary" :disabled="saving" @click="decide(!rejecting)">
            {{ saving ? '处理中…' : rejecting ? '确认不通过' : paid ? '核对并通过' : '通过申请' }}
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.review-page {
  padding: 30rpx 30rpx calc(40rpx + env(safe-area-inset-bottom));
  color: #172832;
  font-size: 28rpx;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.review-title { font-size: 33rpx; font-weight: 650 }
.review-help, .review-desc, .review-extra, .review-note { color: #616d7d; font-size: 25rpx }
.review-help { margin-top: 12rpx }
.review-desc { margin-top: 6rpx }
.review-note { margin: 44rpx 0; text-align: center }
.review-error { color: #b14e32 }
.review-box { border: 1rpx solid #ecefeb; border-radius: 18rpx; background: #fff }
.review-list { padding: 0 28rpx; margin-top: 26rpx }
.review-btn, .review-row {
  padding: 0;
  margin: 0;
  line-height: 1.45;
  font-size: 28rpx;
  color: #15533f;
  background: transparent;
}
.review-btn::after, .review-row::after { border: 0 }
.review-row, .review-line { display: flex; align-items: center; justify-content: space-between; gap: 18rpx }
.review-row { min-height: 146rpx; padding: 22rpx 0; box-sizing: border-box; text-align: left; color: #172832; border-radius: 0 }
.review-row + .review-row { border-top: 1rpx solid #edf0ee }
.review-person { flex: 1; min-width: 0; overflow-wrap: anywhere }
.review-name { font-size: 30rpx; font-weight: 650 }
.review-arrow { width: 24rpx; height: 24rpx; flex-shrink: 0 }
.review-detail { padding-bottom: 238rpx }
.review-summary { padding: 26rpx 28rpx }
.review-state { background: #edf5f1; color: #15533f; font-size: 24rpx; padding: 5rpx 14rpx; border-radius: 10rpx }
.review-about { flex-wrap: wrap; margin: 24rpx 0 14rpx; font-size: 28rpx }
.proof-label, .reason-area { margin: 42rpx 0 18rpx }
.proof-box { display: flex; flex-direction: column; justify-content: center; min-height: 296rpx; background: #edf5f1; border-radius: 18rpx; overflow: hidden }
.proof-image { display: block; width: 100% }
.review-reason {
  margin-top: 18rpx;
  background: #fff;
  border: 1rpx solid #d9e0dd;
  width: 100%;
  height: 212rpx;
  box-sizing: border-box;
  font-size: 27rpx;
  line-height: 1.5;
  padding: 18rpx;
  border-radius: 16rpx;
}
.review-footer { position: fixed; left: 0; right: 0; bottom: 0; z-index: 1; background: #fdfdfc; padding-bottom: env(safe-area-inset-bottom) }
.review-guidance { padding: 20rpx 30rpx 28rpx; font-size: 25rpx; color: #616d7d }
.review-guidance.review-error { color: #b14e32 }
.review-actions { display: flex; gap: 22rpx; padding: 24rpx 30rpx; border-top: 1rpx solid #edf0ee; background: #fff }
.review-btn { min-height: 88rpx; display: flex; align-items: center; justify-content: center; border-radius: 16rpx; font-weight: 600 }
.review-retry { padding: 0 20rpx; margin: 12rpx auto 0; font-size: 26rpx }
.review-secondary { flex: 1; border: 1rpx solid #d9e0dd }
.review-primary { flex: 1.55; color: #fff; background: #15533f }
</style>
