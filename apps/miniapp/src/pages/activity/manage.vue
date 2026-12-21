<script setup lang="ts">
import PageReturn from '@/components/base/PageReturn.vue'
import { usePageShare } from '@/services/wechat/page-share'
import { computed, ref, watch } from 'vue'
import { onShareAppMessage, onLoad, onShow, onHide, onUnload, onReachBottom, onPullDownRefresh } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { ManagedActivity, OrganizerRegistration, ReadingStats } from '@/services/api/types'
import { dateTime, fee, feeDisclaimer } from '@/services/presentation'
import { mediaUrl } from '@/services/api/environment'
import { navigate, routes, loginPage } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const session = useSessionStore()
const id = ref(''), activity = ref<ManagedActivity | null>(null), roster = ref<OrganizerRegistration[]>([])
const loading = ref(false), error = ref(''), actionError = ref(''), busy = ref(false), cancelling = ref(false), reason = ref(''), filter = ref('active'), expanded = ref('')
const attendanceBusy = ref('')
const rosterOnly = ref(false)
const targetRegistration = ref('')
const rosterLoading = ref(false), rosterError = ref(''), rosterHasMore = ref(false), rosterMoreError = ref('')
const attendanceCount = ref(0), activeCount = ref(0)
let rosterOffset = 0, rosterGeneration = 0
let generation = 0
let shown = false
const readingStats = ref<ReadingStats | null>(null), statsError = ref('')
function currentRequest() {
  const current = generation, token = session.token, epoch = session.epoch
  return () => current === generation && !!token && token === session.token && epoch === session.epoch
}
function clear() {
  generation++
  activity.value = null; roster.value = []; readingStats.value = null
  error.value = ''; actionError.value = ''; statsError.value = ''; reason.value = ''
  loading.value = false; busy.value = false; cancelling.value = false; expanded.value = ''
  attendanceBusy.value = ''
  rosterGeneration++; rosterOffset = 0; rosterLoading.value = false; rosterError.value = ''; rosterMoreError.value = ''; rosterHasMore.value = false
  attendanceCount.value = 0; activeCount.value = 0
}
async function loadStats() {
  if (!activity.value || !session.token) return
  const active = currentRequest(), activityId = id.value
  readingStats.value = null; statsError.value = ''
  try { const result = await api.activityViewStats(activityId); if (active()) readingStats.value = result }
  catch (e) { if (active()) statsError.value = errorMessage(e) }
}
const visible = computed(() => roster.value)
const attendanceAllowed = computed(() => activity.value?.lifecycle === 'published' && activity.value.moderation === 'normal')
const editable = computed(() => activity.value && activity.value.moderation === 'normal' && (activity.value.lifecycle === 'draft' || (activity.value.lifecycle === 'published' && Date.parse(activity.value.endsAt) > Date.now())))
const cancellable = computed(() => activity.value?.lifecycle === 'published' && Date.parse(activity.value.startsAt) > Date.now())
const state = computed(() => {
  if (!activity.value) return ''
  if (activity.value.moderation === 'removed') return '已下架'
  if (activity.value.lifecycle === 'draft') return '草稿 · 尚未公开'
  if (activity.value.lifecycle === 'cancelled') return '已取消'
  return Date.parse(activity.value.endsAt) <= Date.now() ? '已结束' : '已发布'
})
async function load(background = false) {
  const retain = background === true && !!activity.value, targetCount = retain ? rosterOffset : 0
  if (retain) { generation++; rosterGeneration++; error.value = ''; rosterError.value = ''; rosterMoreError.value = '' } else clear()
  busy.value = false; cancelling.value = false; attendanceBusy.value = ''
  const active = currentRequest(), activityId = id.value
  if (!id.value) { error.value = '活动链接不完整'; uni.stopPullDownRefresh(); return }
  if (!session.token) { loading.value = false; rosterLoading.value = false; uni.stopPullDownRefresh(); return }
  loading.value = !retain; rosterLoading.value = retain
  try {
    const [detail, firstPage] = await Promise.all([api.managedActivity(activityId), api.organizerRoster(activityId, { offset: 0, status: filter.value, ...(targetRegistration.value ? { registrationId: targetRegistration.value } : {}) })])
    let registrations = firstPage
    const nextItems = [...registrations.items]
    while (active() && registrations.hasMore && registrations.items.length && nextItems.length < targetCount) {
      registrations = await api.organizerRoster(activityId, { offset: nextItems.length, status: filter.value, ...(targetRegistration.value ? { registrationId: targetRegistration.value } : {}) })
      nextItems.push(...registrations.items)
    }
    if (active()) {
      activity.value = detail; roster.value = nextItems; rosterOffset = nextItems.length
      rosterHasMore.value = registrations.hasMore; attendanceCount.value = registrations.attendedCount; activeCount.value = registrations.activeCount
      if (targetRegistration.value) expanded.value = targetRegistration.value
      if (!rosterOnly.value) void loadStats()
    }
  } catch (e) { if (active()) error.value = errorMessage(e) }
  finally { if (active()) { loading.value = false; rosterLoading.value = false; uni.stopPullDownRefresh() } }
}
async function loadRoster(more = false) {
  if (!activity.value || !session.token || loading.value || busy.value) return
  if (more && (rosterLoading.value || !rosterHasMore.value || rosterMoreError.value || rosterError.value)) return
  if (!more) { rosterGeneration++; rosterOffset = 0; roster.value = []; rosterHasMore.value = false; rosterError.value = ''; rosterMoreError.value = ''; expanded.value = '' }
  const active = currentRequest(), request = rosterGeneration, activityId = id.value
  const current = () => active() && request === rosterGeneration
  rosterLoading.value = true
  try {
    const result = await api.organizerRoster(activityId, { offset: rosterOffset, status: filter.value, ...(targetRegistration.value ? { registrationId: targetRegistration.value } : {}) })
    if (!current()) return
    rosterOffset += result.items.length
    const known = new Set(roster.value.map(item => item.id))
    roster.value.push(...result.items.filter(item => !known.has(item.id)))
    rosterHasMore.value = result.hasMore; attendanceCount.value = result.attendedCount; activeCount.value = result.activeCount
  } catch (e) { if (current()) { if (more) rosterMoreError.value = errorMessage(e); else rosterError.value = errorMessage(e) } }
  finally { if (current()) rosterLoading.value = false }
}
function selectFilter(value: string) {
  if (filter.value !== value && !busy.value && !loading.value) { generation++; filter.value = value; void loadRoster() }
}
function retryRosterMore() { rosterMoreError.value = ''; void loadRoster(true) }
function showAllRegistrations() { if (busy.value || loading.value) return; generation++; targetRegistration.value = ''; filter.value = 'all'; void loadRoster() }
async function publish() {
  if (busy.value || !session.token || activity.value?.lifecycle !== 'draft') return
  const active = currentRequest(), activityId = id.value
  busy.value = true; actionError.value = ''
  try {
    const withImages = !!activity.value.coverUrl || !!activity.value.imageUrls?.length
    const result = await uni.showModal({ title: '确认发布', content: withImages ? '图片通过审核后，会员即可浏览和报名。' : '发布后会员即可浏览和报名，请确认活动信息准确。', confirmText: '发布' })
    if (!active() || !result.confirm) return
    if (withImages) {
      const review = await api.publishActivityForReview(activityId)
      if (!active()) return
      if (review) { navigate(routes.publicationReview + '?id=' + encodeURIComponent(review.id)); return }
    }
    await api.publishActivity(activityId)
    if (active()) await load(true)
  } catch (e) { if (active()) { actionError.value = errorMessage(e); if (e instanceof ApiError && e.code === 'PROFILE_INCOMPLETE') loginPage(routes.manage+'?id='+activityId) } }
  finally { if (active()) busy.value = false }
}
async function cancel() {
  if (busy.value || !session.token || !cancellable.value) return
  if (!reason.value.trim()) { actionError.value = '请填写取消原因'; return }
  const active = currentRequest(), activityId = id.value, cancellationReason = reason.value.trim()
  busy.value = true; actionError.value = ''
  try {
    const result = await uni.showModal({ title: '取消整场活动', content: '取消后不能恢复，报名记录会保留，并向当前已报名会员发送站内通知。'+(activity.value?.feeType === 'paid' ? feeDisclaimer : ''), confirmText: '确认取消', confirmColor: '#a74b33' })
    if (!active() || !result.confirm) return
    await api.cancelActivity(activityId, cancellationReason)
    if (active()) await load(true)
  } catch (e) { if (active()) actionError.value = errorMessage(e) }
  finally { if (active()) busy.value = false }
}
async function markAttendance(item: OrganizerRegistration) {
  if (busy.value || loading.value || !session.token || !attendanceAllowed.value || !roster.value.includes(item) || item.status !== 'active' || item.attended) return
  const active = currentRequest(), activityId = id.value, registrationId = item.id
  busy.value = true; attendanceBusy.value = registrationId; actionError.value = ''
  try {
    const result = await uni.showModal({ title: '标记到场', content: '确认这位报名者已到场？标记后将计入活动到场人数。', confirmText: '确认到场' })
    if (!active() || !result.confirm) return
    await api.markAttendance(activityId, registrationId)
    if (active()) await load(true)
  } catch (e) { if (active()) { actionError.value = errorMessage(e); if (e instanceof ApiError && e.code === 'PROFILE_INCOMPLETE') loginPage(routes.manage+'?id='+activityId) } }
  finally { if (active()) { busy.value = false; attendanceBusy.value = '' } }
}
function answer(item: OrganizerRegistration, questionId: string) {
  const value = item.answers.find(a => a.questionId === questionId)?.value
  return Array.isArray(value) ? value.join('、') : value || '未填写'
}
const stop = watch(() => [session.token, session.epoch], () => { clear(); if (shown) void load() }, { flush: 'sync' })
onLoad(options => {
  id.value = String(options?.id || '')
  targetRegistration.value = String(options?.registrationId || '')
  rosterOnly.value = options?.section === 'roster'
  if (targetRegistration.value) filter.value = 'all'
  if (rosterOnly.value) uni.setNavigationBarTitle({ title: '报名名单' })
})
onShow(() => { shown = true; void load(true) })
onHide(() => { shown = false; generation++; rosterGeneration++; loading.value = false; rosterLoading.value = false; busy.value = false; attendanceBusy.value = ''; cancelling.value = false })
onUnload(() => { shown = false; clear(); stop() })
onReachBottom(() => loadRoster(true))
onPullDownRefresh(() => { if (busy.value) uni.stopPullDownRefresh(); else void load() })
const { shareReady, shareError, shareBusy, retryShare, shareMessage } = usePageShare(() => activity.value && activity.value.lifecycle !== 'draft' && activity.value.moderation !== 'removed' ? {path: routes.detail, id: id.value, title: activity.value.title} : null, false)
onShareAppMessage(shareMessage)
</script>
<template>
  <view class="page-pad manage-page">
    <PageReturn />
    <view
      v-if="shareError && !rosterOnly"
      class="error"
      role="alert"
    >
      <text>{{ shareError }}</text>
      <button
        class="text-button"
        :disabled="shareBusy"
        @click="retryShare"
      >
        {{ shareBusy ? '正在识别…' : '重试分享' }}
      </button>
    </view>
    <view
      v-if="!session.token"
      class="empty"
    >
      登录后管理自己的活动<button
        class="text-button"
        @click="loginPage(routes.manage+'?id='+id+(rosterOnly?'&section=roster':''))"
      >
        去登录
      </button>
    </view>
    <template v-else>
      <RequestState
        :loading="loading"
        :error="error"
        @retry="load"
      />
      <view
        v-if="actionError"
        class="error"
      >
        {{ actionError }}
      </view>
      <template v-if="activity && !loading">
        <view v-if="!rosterOnly" class="card">
          <view class="row between"><text class="tag">{{ state }}</text><text class="tag fee-tag">{{ fee(activity) }}</text></view>
          <view class="title">{{ activity.title }}</view>
          <view class="meta">{{ dateTime(activity.startsAt) }} — {{ dateTime(activity.endsAt) }}</view>
          <view class="meta">{{ activity.location }}</view>
          <view
            v-if="activity.lifecycle==='cancelled'"
            class="notice"
          >
            取消原因：{{ activity.cancellationReason }}<br>取消前已有 {{ activity.cancellationRegistrationCount }} 人报名。
          </view>
          <view
            v-if="activity.hasRegistrationEver"
            class="muted small lock-note"
          >
            已有报名记录，可新增私密填写项及调整顺序；已有填写项内容和费用已锁定。
          </view>
          <view class="actions">
            <button
              class="secondary"
              :disabled="busy"
              @click="navigate(routes.specialInvites+'?id='+id)"
            >
              免费特邀码
            </button>
            <button
              v-if="editable"
              class="secondary"
              :disabled="busy"
              @click="navigate(routes.editor+'?id='+id)"
            >
              编辑活动
            </button>
            <button
              v-if="activity.lifecycle==='draft' && activity.moderation==='normal'"
              class="primary"
              :disabled="busy"
              :loading="busy"
              @click="publish"
            >
              发布活动
            </button>
            <button
              v-if="activity.lifecycle!=='draft'"
              class="secondary"
              @click="navigate(routes.detail+'?id='+id)"
            >
              查看活动
            </button>
            <button
              v-if="activity.lifecycle==='published' && activity.moderation==='normal'"
              class="primary share-action"
              :disabled="!shareReady"
              @click="navigate(routes.activityShare+'?id='+encodeURIComponent(id))"
            >
              分享活动
            </button>
          </view>
        </view>
        <view v-if="!rosterOnly" class="card">
          <view class="section-title">浏览统计</view>
          <view
            v-if="readingStats"
            class="reading-stats"
          >
            <view><text>{{ readingStats.views }}</text><view class="muted small">浏览次数</view></view>
            <view><text>{{ readingStats.visitors }}</text><view class="muted small">浏览人数</view></view>
            <view><text>{{ readingStats.conversionRate === null ? '—' : readingStats.conversionRate.toFixed(1)+'%' }}</text><view class="muted small">{{ readingStats.conversionRate === null ? '暂无浏览' : '报名转化率' }}</view></view>
          </view>
          <view
            v-else-if="statsError"
            class="muted small"
          >
            {{ statsError }}<button
              class="text-button"
              @click="loadStats"
            >
              重试
            </button>
          </view>
          <view
            v-else
            class="muted small"
          >
            正在加载浏览统计…
          </view>
        </view>
        <view class="card">
          <view class="row between">
            <view class="section-title">{{ rosterOnly ? activity.title : targetRegistration ? '特邀报名记录' : '报名名单' }}</view><text
              v-if="!targetRegistration"
              class="muted small"
            >
              {{ activity.lifecycle==='cancelled'?'取消前报名':'当前有效' }} {{ activity.lifecycle==='cancelled' ? activity.cancellationRegistrationCount : activeCount }} 人
            </text>
          </view>
          <view
            v-if="!targetRegistration"
            class="muted small"
          >
            已到场 {{ attendanceCount }} 人
          </view>
          <button
            v-if="targetRegistration"
            class="secondary"
            :disabled="busy || loading"
            @click="showAllRegistrations"
          >
            返回全部报名
          </button>
          <view class="notice">联系手机号和回答仅用于本次活动组织，请妥善保管。</view>
          <view
            v-if="!targetRegistration"
            class="filters"
          >
            <button
              v-for="option in [{value:'active',label:'有效报名'},{value:'cancelled',label:'已取消报名'},{value:'all',label:'全部'}]"
              :key="option.value"
              :class="filter===option.value?'primary':'secondary'"
              :disabled="busy || loading"
              @click="selectFilter(option.value)"
            >
              {{ option.label }}
            </button>
          </view>
          <RequestState
            :loading="rosterLoading && !roster.length"
            :error="rosterError"
            @retry="loadRoster()"
          />
          <view
            v-if="!rosterLoading && !rosterError && !visible.length"
            class="empty"
          >
            暂无对应报名记录
          </view>
          <view
            v-for="item in visible"
            :key="item.id"
            class="registrant"
          >
            <view class="row">
              <view class="avatar" @click.stop="openAvatar(item.member)">
                <image
                  v-if="item.member.avatarUrl"
                  :src="mediaUrl(item.member.avatarUrl)"
                  mode="aspectFill"
                /><uni-icons
                  v-else
                  type="person"
                  size="38rpx"
                />
              </view>
              <view class="grow">
                <view>
                  {{ item.member.displayName || '会员' }} <text v-if="item.member.identityLabel" class="muted small">{{ item.member.identityLabel }}</text> <text
                    v-if="item.feeQualification==='invited_free'"
                    class="tag"
                  >
                    特邀免费
                  </text>
                </view><view class="muted small">{{ item.status==='active'?'已报名':'已取消报名' }} · {{ dateTime(item.currentRegisteredAt) }}</view>
              </view>
            </view>
            <view class="phone">联系手机号：<text user-select>{{ item.contactPhone }}</text></view>
            <view
              v-if="item.status==='active'"
              class="attendance-row"
            >
              <text :class="['attendance-status', { attended: item.attended }]">{{ item.attended?'已到场':'未到场' }}</text>
              <button
                v-if="attendanceAllowed && !item.attended"
                class="secondary attendance-button"
                :disabled="busy"
                :loading="attendanceBusy===item.id"
                @click="markAttendance(item)"
              >
                标记到场
              </button>
            </view>
            <button
              class="text-button"
              @click="expanded=expanded===item.id?'':item.id"
            >
              {{ expanded===item.id?'收起回答':'查看报名回答' }}
            </button>
            <view v-if="expanded===item.id">
              <view
                v-for="question in activity.questions"
                :key="question.id"
                class="answer"
              >
                <view class="muted small">{{ question.prompt }}</view><view>{{ answer(item,question.id) }}</view>
              </view>
              <view
                v-if="!activity.questions.length"
                class="muted small"
              >
                本活动没有自定义问题。
              </view>
            </view>
          </view>
          <ListMore
            v-if="!rosterError"
            :loading="rosterLoading && !!roster.length"
            :error="rosterMoreError"
            :has-more="rosterHasMore"
            :has-items="!!roster.length"
            @retry="retryRosterMore"
          />
        </view>
        <view
          v-if="cancellable && !rosterOnly"
          class="card"
        >
          <button
            class="text-button danger"
            :disabled="busy"
            @click="cancelling=!cancelling"
          >
            {{ cancelling?'暂不取消':'取消整场活动' }}
          </button>
          <view v-if="cancelling">
            <textarea
              v-model="reason"
              class="input"
              placeholder="请说明取消原因，已报名会员会收到站内通知"
              :maxlength="1000"
              :disabled="busy"
              :cursor-spacing="100"
            />
            <button
              class="secondary cancel-submit"
              :disabled="busy"
              :loading="busy"
              @click="cancel"
            >
              确认取消活动
            </button>
          </view>
        </view>
      </template>
    </template>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style scoped>
.manage-page{background:#f4f8f7;min-height:100vh;padding:20rpx 26rpx calc(32rpx + env(safe-area-inset-bottom));color:#14212f}
.card{padding:24rpx;margin-bottom:16rpx;border-radius:18rpx}
.title{font-size:36rpx;font-weight:600;line-height:1.5;margin-top:16rpx;overflow-wrap:anywhere}
.tag{font-size:26rpx;padding:7rpx 14rpx;border-radius:9rpx}
.fee-tag{background:#f0f7f4;color:#1b674f}
.meta{font-size:28rpx;line-height:1.6;margin-top:8rpx}
.muted.small{font-size:25rpx;line-height:1.6}
.section-title{font-size:32rpx;margin-bottom:16rpx}
.actions{display:flex;flex-wrap:wrap;gap:12rpx;margin-top:20rpx}
.actions button{flex:1;min-width:40%;font-size:28rpx;border-radius:12rpx;min-height:72rpx;padding:16rpx 12rpx}
.actions .share-action{flex-basis:100%;background:linear-gradient(105deg,#17664e,#32856a)}
.reading-stats{display:flex;justify-content:space-between;gap:12rpx;text-align:center;padding:12rpx 0 4rpx}
.reading-stats>view{flex:1;min-width:0;border-right:1rpx solid #e8eeeb}
.reading-stats>view:last-child{border:0}
.reading-stats text{font-size:40rpx;font-weight:600;color:#1d654e;line-height:1.5}
.filters{display:flex;gap:0;margin:20rpx 0 8rpx;background:#f1f5f4;border-radius:44rpx}
.filters button{flex:1;padding:16rpx 4rpx;font-size:27rpx;background:transparent;color:#75808a;min-height:68rpx}
.filters button.primary{background:linear-gradient(105deg,#17664e,#32856a);color:white}
.registrant{border-bottom:1rpx solid #e8eeea;padding:22rpx 0}
.registrant:last-child{border:0;padding-bottom:0}
.avatar{width:76rpx;height:76rpx}
.grow>view:first-child{font-size:29rpx;font-weight:600;line-height:1.5;overflow-wrap:anywhere}
.phone{font-size:26rpx;margin-top:12rpx;line-height:1.6}
.attendance-row{display:flex;align-items:center;justify-content:space-between;gap:16rpx;margin-top:12rpx;min-height:68rpx}
.attendance-status{font-size:26rpx;color:#75808a}
.attendance-status.attended{color:#17664e}
.attendance-button{margin:0;padding:14rpx 24rpx;min-height:68rpx;font-size:26rpx;border-radius:12rpx}
.registrant .text-button{font-size:26rpx;text-align:right;min-height:64rpx}
.answer{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7;margin-top:18rpx}
.danger{color:#a74b33;font-size:28rpx;min-height:64rpx;width:100%}
.cancel-submit{margin-top:20rpx}
.lock-note{margin-top:14rpx}
.notice{margin-top:14rpx;font-size:25rpx;padding:14rpx 16rpx}
</style>
