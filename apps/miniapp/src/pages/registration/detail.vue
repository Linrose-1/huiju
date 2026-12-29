<script setup lang="ts">
import PageReturn from '@/components/base/PageReturn.vue'
import { usePageShare } from '@/services/wechat/page-share'
import { computed, ref, watch } from 'vue'
import { onShareAppMessage, onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { Activity, Registration } from '@/services/api/types'
import { mediaUrl } from '@/services/api/environment'
import { canEdit, canCancel, dateTime, fee, feeDisclaimer, registrationStatus, activityTimeRangeWeekday } from '@/services/presentation'
import { navigate, routes, loginPage } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import RequestState from '@/components/base/RequestState.vue'
import { addActivityCalendar, openActivityLocation, calendarReminders, defaultReminderIndex } from '@/services/wechat/activity-tools'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const id = ref(''), activity = ref<Activity | null>(null), registration = ref<Registration | null>(null), loading = ref(true), error = ref(''), busy = ref(false), actionError = ref('')
const editable = computed(() => !!activity.value && !!registration.value && canEdit(activity.value, registration.value))
const cancellable = computed(() => !!activity.value && !!registration.value && canCancel(activity.value, registration.value))
const session = useSessionStore()
const status = computed(() => activity.value && registration.value ? registrationStatus(activity.value, registration.value) : null)
let generation = 0, visible = false
const calendarOpen = ref(false), reminderIndex = ref(defaultReminderIndex), calendarBusy = ref(false), locationBusy = ref(false), toolsError = ref('')
function clear() { generation++; activity.value = null; registration.value = null; error.value = ''; actionError.value = ''; busy.value = false; loading.value = false; calendarOpen.value = false; calendarBusy.value = false; locationBusy.value = false; toolsError.value = '' }
function showCalendar() {
    if (!activity.value || calendarBusy.value) return
    reminderIndex.value = defaultReminderIndex; toolsError.value = ''; calendarOpen.value = true
}
function changeReminder(event: { detail: { value: string | number } }) { reminderIndex.value = Number(event.detail.value) }
async function saveCalendar() {
    if (!activity.value || !calendarOpen.value || calendarBusy.value) return
    const current = generation
    calendarBusy.value = true; toolsError.value = ''
    try {
        const added = await addActivityCalendar(activity.value, reminderIndex.value)
        if (current !== generation) return
        if (added) { calendarOpen.value = false; uni.showToast({ title: '已添加到系统日历', icon: 'success' }) }
    } catch (e) { if (current === generation) toolsError.value = errorMessage(e) }
    finally { if (current === generation) calendarBusy.value = false }
}
async function openMap() {
    if (!activity.value || locationBusy.value) return
    const current = generation
    locationBusy.value = true; toolsError.value = ''
    try { await openActivityLocation(activity.value) }
    catch (e) { if (current === generation) toolsError.value = errorMessage(e) }
    finally { if (current === generation) locationBusy.value = false }
}
async function load(background = false) {
    const current = ++generation, retain = background === true && !!activity.value && !!registration.value
    if (!retain) { activity.value = null; registration.value = null }; loading.value = false; error.value = ''
    if (!id.value) { error.value = '报名链接不完整'; return }
    if (!session.token) { error.value = '请登录后查看本人的报名'; return }
    loading.value = !retain
    try {
        const [nextActivity, nextRegistration] = await Promise.all([api.activity(id.value), api.myRegistration(id.value)])
        if (current !== generation) return
        activity.value = nextActivity; registration.value = nextRegistration
    } catch (e) { if (current === generation) error.value = errorMessage(e) }
    finally { if (current === generation) loading.value = false }
}
function edit() { if (editable.value && !busy.value) navigate(routes.form + '?id=' + id.value + '&edit=1') }
function answer(questionId: string) { const value = registration.value?.answers.find(item => item.questionId === questionId)?.value; return Array.isArray(value) ? value.join('、') : value || '未填写' }
function organizer() {
    openAvatar(activity.value?.organizer)
}
function viewRoster() { if (activity.value) navigate(routes.activityPeople + '?id=' + encodeURIComponent(id.value) + '&kind=roster') }
async function cancel() {
    if (busy.value || !cancellable.value) return
    const current = generation, token = session.token, epoch = session.epoch, activityId = id.value
    const active = () => current === generation && token === session.token && epoch === session.epoch
    busy.value = true; actionError.value = ''
    try {
        const result = await uni.showModal({ title: '取消报名', content: '取消后将释放名额，再次报名需要重新竞争名额。' + (activity.value?.feeType === 'paid' ? feeDisclaimer + '。' : ''), cancelText: '保留报名', confirmText: '确认取消', confirmColor: '#9a4d33' })
        if (!result.confirm || !active() || !cancellable.value) return
        await api.cancel(activityId)
        if (active()) { busy.value = false; await load() }
    } catch (e) {
        if (!active()) return
        actionError.value = errorMessage(e)
        if (e instanceof ApiError && e.status === 401) loginPage(routes.result + '?id=' + activityId)
    } finally { if (active()) busy.value = false }
}
function copyContact() { if (activity.value?.consultationContact) uni.setClipboardData({ data: activity.value.consultationContact }) }
const stop = watch(() => [session.token, session.epoch], () => { clear(); if (visible) void load() }, { flush: 'sync' })
onLoad(options => { id.value = String(options?.id || '') })
onShow(() => { visible = true; void load(true) })
onHide(() => { visible = false; generation++; loading.value = false; busy.value = false; calendarOpen.value = false; calendarBusy.value = false; locationBusy.value = false })
onUnload(() => { visible = false; clear(); stop() })
const { shareError, shareBusy, retryShare, shareMessage } = usePageShare(() => activity.value && activity.value.registrationState !== 'removed' ? {path: routes.detail, id: id.value, title: activity.value.title} : null, false)
onShareAppMessage(shareMessage)
</script>
<template>
  <view class="registration-detail">
    <PageReturn />
    <view
      v-if="shareError"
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
    <RequestState
      :loading="loading"
      :error="error"
      @retry="load"
    />
    <button
      v-if="!session.token"
      class="primary"
      @click="loginPage(routes.result+'?id='+id)"
    >
      微信登录
    </button>
    <template v-if="activity && registration && !loading">
      <view class="detail-card summary">
        <image
          v-if="activity.coverUrl"
          :src="mediaUrl(activity.coverUrl)"
          class="cover"
          mode="aspectFill"
        />
        <view
          v-else
          class="cover no-cover"
        >
          暂无封面
        </view>
        <view class="summary-content">
          <text
            class="summary-title"
            user-select
          >
            {{ activity.title }}
          </text>
          <view class="tags">
            <text class="fee-tag">{{ registration.feeQualification==='invited_free' ? (registration.status==='active'?'特邀免费':'原报名：特邀免费') : activity.feeType==='paid' ? '收费活动 '+fee(activity) : '免费活动' }}</text><text
              class="registration-tag"
              :class="{inactive:registration.status==='cancelled'}"
            >
              {{ registration.status==='active'?'已报名':'已取消' }}
            </text>
          </view>
          <view
            class="meta"
            @click="showCalendar"
          >
            <view class="clock-icon" /><text user-select>{{ activityTimeRangeWeekday(activity.startsAt, activity.endsAt) }}</text>
          </view>
          <view
            class="meta"
            @click="openMap"
          >
            <uni-icons
              type="location"
              size="32rpx"
              color="#173c3b"
            /><text user-select>{{ activity.location }}</text>
          </view>
        </view>
        <view class="summary-footer">
          <button
            v-if="activity.organizer"
            class="organizer-link"
            @click="organizer"
          >
            <image
              v-if="activity.organizer.avatarUrl"
              :src="mediaUrl(activity.organizer.avatarUrl)"
              class="organizer-avatar"
              mode="aspectFill"
            />
            <view
              v-else
              class="organizer-avatar organizer-placeholder"
            >
              <uni-icons
                type="person-filled"
                size="30rpx"
                color="#69887b"
              />
            </view>
            <text class="organizer-label">发起人</text>
            <text class="organizer-username">{{ activity.organizer.displayName }}{{ activity.organizer.identityLabel?' '+activity.organizer.identityLabel:'' }}</text>
          </button>
          <button
            class="text-button detail-link"
            @click="navigate(routes.detail+'?id='+encodeURIComponent(id))"
          >
            查看详情
          </button>
        </view>
      </view>
      <view
        v-if="toolsError && !calendarOpen"
        class="error"
      >
        {{ toolsError }}
      </view>
      <view
        v-if="registration.feeQualification==='invited_free'"
        class="notice"
      >
        {{ registration.status==='active'?'特邀免费 · 本次活动免费参加资格':'原报名资格：特邀免费。取消后原码不恢复，再次报名需重新确认资格。' }}
      </view>
      <view class="detail-card">
        <view class="section-top">
          <view class="heading">报名状态</view>
          <button
            class="text-button"
            @click="viewRoster"
          >
            查看报名名单
          </button>
        </view>
        <view
          v-if="status"
          class="status"
          :class="status.tone"
        >
          <view class="status-icon">
            <uni-icons
              :type="status.icon"
              size="54rpx"
              :color="status.color"
            />
          </view><view class="status-copy"><view class="status-title">{{ status.title }}</view><view class="muted">{{ status.description }}</view></view>
        </view>
        <view class="registered-at">
          <view class="clock-icon" /><text user-select>报名时间 {{ dateTime(registration.currentRegisteredAt) }}</text>
        </view>
      </view>
      <view class="detail-card">
        <view class="section-top">
          <view class="heading">我的报名信息</view><button
            v-if="editable"
            class="text-button"
            :disabled="busy"
            @click="edit"
          >
            编辑 / 修改 <uni-icons
              type="arrow-right"
              size="26rpx"
              color="#17815d"
            />
          </button>
        </view>
        <view class="answer-row">
          <uni-icons
            type="person"
            size="32rpx"
            color="#173c3b"
          /><text class="answer-label">用户名称</text><text user-select>{{ session.member?.displayName || '有聚点会员' }}</text>
        </view>
        <view class="answer-row">
          <uni-icons
            type="phone"
            size="32rpx"
            color="#173c3b"
          /><text class="answer-label">手机号</text><text user-select>{{ registration.contactPhone }}</text>
        </view>
        <view
          v-for="question in activity.questions"
          :key="question.id"
          class="answer-row"
        >
          <uni-icons
            type="compose"
            size="32rpx"
            color="#173c3b"
          /><text
            class="answer-label"
            user-select
          >
            {{ question.prompt }}
          </text><text
            class="answer-value"
            user-select
          >
            {{ answer(question.id) }}
          </text>
        </view>
      </view>
      <view class="detail-card">
        <view class="heading">活动咨询方式</view><view class="muted consultation-hint">如有任何问题，请联系活动发起人</view>
        <view class="consultation">
          <view
            class="contact-person"
          >
            <image
              v-if="activity.organizer?.avatarUrl"
              :src="mediaUrl(activity.organizer.avatarUrl)"
              class="avatar"
              mode="aspectFill"
            /><view
              v-else
              class="avatar avatar-placeholder"
            >
              <uni-icons
                type="person-filled"
                size="44rpx"
                color="#69887b"
              />
            </view><view>
              <view
                class="organizer-name"
                @click="organizer"
              >
                {{ activity.organizer?.displayName || '活动发起人' }} {{ activity.organizer?.identityLabel }} <text class="organizer-tag">发起人</text>
              </view><text
                class="contact"
                user-select
              >
                {{ activity.consultationContact || '暂时无法取得咨询方式，请重试' }}
              </text>
            </view>
          </view>
          <button
            v-if="activity.consultationContact"
            class="copy-button"
            @click="copyContact"
          >
            <view class="copy-icon">
              <uni-icons
                type="chat"
                size="42rpx"
                color="#129361"
              />
            </view><text>复制咨询方式</text>
          </button>
        </view>
      </view>
      <view class="detail-card">
        <view class="heading">操作说明</view><view class="notice-box">
          <uni-icons
            type="info-filled"
            size="38rpx"
            color="#fa780e"
          /><view>1. 报名截止前可修改答案，活动取消或下架时不可修改。<br>2. 活动开始前可取消报名，取消后释放名额。<br>3. {{ feeDisclaimer }}。</view>
        </view>
      </view>
      <view
        v-if="actionError"
        class="error"
      >
        {{ actionError }}
      </view>
      <view
        v-if="calendarOpen"
        class="calendar-mask"
        @click="!calendarBusy && (calendarOpen=false)"
      >
        <view
          class="calendar-dialog"
          @click.stop
        >
          <view class="heading">加入系统日历</view>
          <text user-select>{{ activity.title }}</text>
          <view class="muted">{{ activityTimeRangeWeekday(activity.startsAt, activity.endsAt) }}</view>
          <picker
            :value="reminderIndex"
            :range="calendarReminders"
            range-key="label"
            :disabled="calendarBusy"
            @change="changeReminder"
          >
            <view class="reminder-picker">提醒时间：{{ calendarReminders[reminderIndex].label }} <text>修改 ›</text></view>
          </picker>
          <view class="muted">活动变更或取消后，请自行更新手机日历。</view>
          <view
            v-if="toolsError"
            class="error"
          >
            {{ toolsError }}
          </view>
          <view class="calendar-actions">
            <button
              class="secondary"
              :disabled="calendarBusy"
              @click="calendarOpen=false"
            >
              取消
            </button>
            <button
              class="primary"
              :disabled="calendarBusy"
              :loading="calendarBusy"
              @click="saveCalendar"
            >
              确认添加
            </button>
          </view>
        </view>
      </view>
      <view class="fixed-footer">
        <button
          v-if="registration.status==='active'"
          class="secondary"
          :disabled="busy || !cancellable"
          :loading="busy"
          @click="cancel"
        >
          {{ cancellable ? '取消报名' : '不可取消报名' }}
        </button>
        <button
          v-if="registration.status==='active'"
          class="primary"
          :disabled="busy || !editable"
          @click="edit"
        >
          {{ editable?'修改报名信息':'答案已锁定' }}
        </button>
        <button
          v-else
          class="primary"
          @click="navigate(routes.detail+'?id='+id)"
        >
          返回活动详情
        </button>
      </view>
    </template>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style scoped>
.summary-title,.contact{display:block}.detail-link{text-align:left}.meta{min-height:48rpx}.consultation{flex-wrap:wrap}.consultation .contact-person{flex:0 0 100%}.copy-button{width:100%;min-height:76rpx;display:flex;align-items:center;justify-content:center;gap:12rpx;white-space:normal;overflow:visible}.copy-button .copy-icon{width:52rpx;height:52rpx;margin:0}.copy-button text{flex-shrink:0}.calendar-mask{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;padding:32rpx}.calendar-dialog{width:100%;max-height:80vh;overflow-y:auto;background:#fff;border-radius:24rpx;padding:32rpx}.reminder-picker{padding:28rpx 0;display:flex;justify-content:space-between;color:#17815d}.calendar-actions{display:flex;gap:16rpx;margin-top:24rpx}.calendar-actions button{flex:1}
.registration-detail{min-height:100vh;background:#f1f8f5;padding:24rpx 24rpx calc(156rpx + env(safe-area-inset-bottom));color:#16333c;font-size:28rpx}.detail-card{background:#fff;border-radius:20rpx;padding:22rpx;margin-bottom:16rpx}.summary{display:grid;grid-template-columns:208rpx minmax(0,1fr);align-items:start;gap:16rpx 20rpx;padding:16rpx}.cover{width:208rpx;min-height:210rpx;height:240rpx;flex-shrink:0;border-radius:10rpx}.no-cover{display:flex;align-items:center;justify-content:center;background:#e7f0eb;color:#78918a;font-size:26rpx}.summary-content{flex:1;min-width:0}.summary-title{font-size:29rpx;font-weight:600;line-height:1.5;overflow-wrap:anywhere;margin-bottom:10rpx}.tags{display:flex;flex-wrap:wrap;gap:10rpx;margin-bottom:10rpx}.fee-tag,.registration-tag{padding:5rpx 12rpx;border-radius:8rpx;font-size:25rpx;background:#fff1e6;color:#f77624}.registration-tag{background:#e0f8ea;color:#06a862}.registration-tag.inactive{background:#edf0ee;color:#7c8b85}.meta,.organizer-link{display:flex;align-items:flex-start;gap:10rpx;line-height:1.6;font-size:26rpx;margin-top:8rpx}.meta text{flex:1;min-width:0;overflow-wrap:anywhere}.organizer-link{background:transparent;padding:0;text-align:left;color:#16333c;border-radius:0;min-height:44rpx}.organizer-link:after,.contact-person:after,.copy-button:after{border:0}.heading{font-size:32rpx;font-weight:600;line-height:1.5;margin-bottom:18rpx}.status{display:flex;align-items:center;gap:20rpx}.status-icon{width:70rpx;height:70rpx;flex-shrink:0;background:#cef6e1;border-radius:50%;display:flex;align-items:center;justify-content:center}.status-title{font-size:36rpx;font-weight:600;color:#128358;margin-bottom:5rpx}.muted{font-size:26rpx;color:#718b94;line-height:1.6}.status.warning .status-icon{background:#fff3dc}.status.warning .status-title{color:#b77925}.status.muted .status-icon{background:#eef1ef}.status.muted .status-title{color:#74817c}.registered-at{border-top:1rpx solid #dce7e4;margin-top:20rpx;padding-top:15rpx;display:flex;align-items:center;gap:12rpx;font-size:27rpx;line-height:1.6}.section-top{display:flex;justify-content:space-between;align-items:center;gap:12rpx;margin-bottom:16rpx}.section-top .heading{margin:0}.text-button{font-size:26rpx;padding:8rpx 0;color:#159764;flex-shrink:0}.answer-row{display:grid;grid-template-columns:32rpx 180rpx minmax(0,1fr);gap:12rpx;font-size:28rpx;line-height:1.65;margin:12rpx 0;overflow-wrap:anywhere}.answer-label{color:#6c8793}.answer-value{white-space:pre-wrap}.consultation-hint{margin-top:-10rpx;margin-bottom:20rpx}.consultation{display:flex;align-items:center;gap:12rpx}.contact-person{flex:1;min-width:0;display:flex;align-items:center;gap:14rpx;background:transparent;padding:0;text-align:left;line-height:1.6;color:inherit}.contact-person>view{min-width:0}.avatar{width:74rpx;height:74rpx;border-radius:50%;flex-shrink:0}.avatar-placeholder{display:flex;align-items:center;justify-content:center;background:#e8f2ed}.organizer-name{font-size:29rpx;font-weight:600;overflow-wrap:anywhere}.organizer-tag{font-size:23rpx;color:#149966;background:#e7f8ef;border-radius:5rpx;padding:3rpx 7rpx;white-space:nowrap;font-weight:400}.contact{font-size:25rpx;color:#6d8791;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:7rpx}.copy-button{flex-shrink:0;padding:0;background:transparent;font-size:24rpx;color:#6d8791;line-height:1.6}.copy-icon{width:68rpx;height:68rpx;border-radius:50%;background:#eaf8f1;display:flex;align-items:center;justify-content:center;margin:0 auto 8rpx}.notice-box{display:flex;align-items:flex-start;gap:12rpx;background:#fff5e9;border-radius:12rpx;padding:18rpx;color:#e76d19;font-size:26rpx;line-height:1.75}.notice-box>view{flex:1;min-width:0}
.fixed-footer {
  gap: 18rpx;
  padding: 16rpx 24rpx calc(16rpx + env(safe-area-inset-bottom));
  border-top: 1rpx solid #dce7e1;
}
.fixed-footer button {
  flex: 1;
  min-width: 0;
  min-height: 88rpx;
  margin: 0;
  padding: 14rpx 12rpx;
  border-radius: 20rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 29rpx;
  line-height: 1.4;
  font-weight: 600;
}
.fixed-footer button::after { border: 0; }
.fixed-footer .secondary { background: #fff; color: #904934; border: 2rpx solid #c88f7d; }
.fixed-footer .primary { background: #14684e; color: #fff; }
.fixed-footer .secondary[disabled] { background: #faf3ef; color: #7a665e; border: 2rpx solid #e4d7d1; }
.fixed-footer .primary[disabled] { background: #e6efea; color: #536c60; border: 2rpx solid #d5e3da; }
.clock-icon{position:relative;width:28rpx;height:28rpx;box-sizing:border-box;border:3rpx solid #173c3b;border-radius:50%;flex-shrink:0;margin:5rpx 2rpx}.clock-icon::before{content:"";position:absolute;left:10rpx;top:4rpx;width:3rpx;height:9rpx;background:#173c3b;border-radius:2rpx}.clock-icon::after{content:"";position:absolute;left:10rpx;top:10rpx;width:8rpx;height:3rpx;background:#173c3b;border-radius:2rpx;transform:rotate(25deg);transform-origin:left center}
.summary-footer{grid-column:1 / -1;display:flex;align-items:center;justify-content:space-between;gap:20rpx}.summary-footer .organizer-link{flex:1;min-width:0;align-items:center;margin:0;gap:10rpx;min-height:64rpx}.organizer-avatar{width:48rpx;height:48rpx;border-radius:50%;flex-shrink:0}.organizer-placeholder{display:flex;align-items:center;justify-content:center;background:#e8f2ed}.organizer-label{color:#718b94;flex-shrink:0}.organizer-username{min-width:0;overflow-wrap:anywhere}.summary-footer .detail-link{margin-left:auto;flex-shrink:0;text-align:right;min-height:64rpx;display:flex;align-items:center}
</style>
