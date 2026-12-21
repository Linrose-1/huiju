<script setup lang="ts">
import { resolvePosterEntry, releasePosterEntry } from '@/services/wechat/poster-entry'
import PageReturn from '@/components/base/PageReturn.vue'
import { usePageShare } from '@/services/wechat/page-share'
import { computed, ref, watch } from 'vue'
import { onShareAppMessage, onShareTimeline, onLoad, onShow, onHide, onUnload, onPullDownRefresh } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { Activity, PublicMember, Registration, ReadingList } from '@/services/api/types'
import { mediaUrl } from '@/services/api/environment'
import { dateTime, fee, stateText, feeNotice, feeDisclaimer, activityTimeRangeWeekday, audienceText, registrationScopeText } from '@/services/presentation'
import { navigate, routes, requireProfile } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import { createReadingVisit } from '@/services/reading'
import { activityRichTextNodes } from '@/services/activity-rich-text'
import ActivityImageGallery from '@/components/business/ActivityImageGallery.vue'
import { activityImages } from '@/services/activity-images'
import RequestState from '@/components/base/RequestState.vue'

import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const id = ref(''), activity = ref<Activity | null>(null), roster = ref<PublicMember[]>([]), registration = ref<Registration | null>(null), loading = ref(true), busy = ref(false), error = ref(''), rosterError = ref(''), expanded = ref(false)
const audience = computed(() => audienceText(activity.value?.audienceTypes, activity.value?.audienceOther))
const rosterLoading = ref(false), rosterHasMore = ref(false), rosterMoreError = ref('')
const registrationLoading = ref(false), registrationError = ref(''), registrationKnown = ref(false)
const searchId = ref(''), recommendationToken = ref('')
let incomingScene: unknown = undefined
async function loadScene() {
    loading.value = true; error.value = ''
    try { const destination = await resolvePosterEntry(incomingScene); if (!alive || !shown) return; id.value = destination.activityId; await load() }
    catch (e) { if (alive && shown) { error.value = errorMessage(e); loading.value = false } }
}
let rosterOffset = 0, readersOffset = 0, registrationGeneration = 0
const session = useSessionStore()
const outsideRegistrationScope = computed(() => session.member?.profileComplete && activity.value?.registrationScopeEligible === false)
let generation = 0
let alive = true, shown = true

let visit: ReturnType<typeof createReadingVisit> | null = null
const readers = ref<ReadingList>({ items: [], total: 0, hasMore: false })
const readersLoading = ref(false), readersError = ref('')
function currentRequest() {
    const current = generation, token = session.token, epoch = session.epoch
    return () => alive && shown && current === generation && token === session.token && epoch === session.epoch
}
async function loadReaders(more = false) {
    const isCurrent = currentRequest()
    if (!activity.value || readersLoading.value || (more && (!readers.value.hasMore || readersError.value))) return
    if (!more) readersOffset = 0
    readersLoading.value = true; readersError.value = ''
    try {
        if (!more && activity.value.registrationState !== 'removed') {
            visit ??= createReadingVisit()
            await visit.record(id.value, isCurrent)
        }
        if (!isCurrent()) return
        const result = await api.activityReaders(id.value, readersOffset)
        if (isCurrent()) {
            readersOffset += result.items.length
            const known = new Set((more ? readers.value.items : []).map(item => item.memberId))
            readers.value = { ...result, items: [...(more ? readers.value.items : []), ...result.items.filter(item => !known.has(item.memberId))] }
        }
    } catch (e) { if (isCurrent()) readersError.value = errorMessage(e) }
    finally { if (isCurrent()) readersLoading.value = false }
}
function retryReaders() { const more = readersOffset > 0; readersError.value = ''; void loadReaders(more) }
async function loadRoster(more = false, retain = false) {
    if (!activity.value || rosterLoading.value || (more && (!rosterHasMore.value || rosterMoreError.value || rosterError.value))) return
    const isCurrent = currentRequest()
    if (!more) { rosterOffset = 0; rosterError.value = ''; rosterMoreError.value = ''; if (!retain) roster.value = [] }
    rosterLoading.value = true
    try {
        const result = await api.roster(id.value, { offset: rosterOffset })
        if (!isCurrent()) return
        rosterOffset += result.items.length
        if (!more) roster.value = []
        const known = new Set(roster.value.map(item => item.memberId))
        roster.value.push(...result.items.filter(item => !known.has(item.memberId)))
        rosterHasMore.value = result.hasMore
    } catch (e) { if (isCurrent()) { if (more) rosterMoreError.value = errorMessage(e); else rosterError.value = errorMessage(e) } }
    finally { if (isCurrent()) rosterLoading.value = false }
}
async function loadRegistration(isCurrent = currentRequest()) {
    if (registrationLoading.value) return
    if (!session.token) { registrationKnown.value = true; return }
    const request = ++registrationGeneration
    const current = () => isCurrent() && request === registrationGeneration
    registrationLoading.value = true; registrationError.value = ''; registrationKnown.value = false
    try {
        const result = await api.myRegistration(id.value)
        if (current()) { registration.value = result; registrationKnown.value = true }
    } catch (e) {
        if (current()) {
            if (e instanceof ApiError && e.status === 404) { registration.value = null; registrationKnown.value = true }
            else registrationError.value = errorMessage(e)
        }
    } finally { if (current()) registrationLoading.value = false }
}
async function load(background = false) { if (!id.value) { if (incomingScene !== undefined) return loadScene(); return }
    const current = ++generation, token = session.token, epoch = session.epoch
    const isCurrent = () => current === generation && token === session.token && epoch === session.epoch
    const retain = background === true && !!activity.value
    loading.value = !retain; error.value = ''; if (!retain) activity.value = null; registration.value = null
    registrationGeneration++; registrationLoading.value = false; registrationError.value = ''; registrationKnown.value = !token
    if (!retain) { roster.value = []; rosterHasMore.value = false; readers.value = { items: [], total: 0, hasMore: false } }
    rosterOffset = 0; rosterError.value = ''; rosterMoreError.value = ''; rosterLoading.value = false; readersOffset = 0
    readersError.value = ''; readersLoading.value = false
    void loadRegistration(isCurrent)
    try {
    const result = await api.activity(id.value)
    if (!isCurrent())
        return
    activity.value = result
    if (searchId.value && session.token && !recommendationToken.value && result.registrationState !== 'removed') {
        try { const source = await api.searchView(searchId.value, id.value); if (isCurrent()) recommendationToken.value = source.sourceToken || '' }
        catch { /* Attribution failure does not prevent browsing or registration. */ }
        if (!isCurrent()) return
    }
    void loadReaders()
    await loadRoster(false, retain)
}
catch (e) {
    if (isCurrent())
        error.value = errorMessage(e)
}
finally {
    if (isCurrent())
        {
            loading.value = false; uni.stopPullDownRefresh()
        }
} }
const stopWatchingSession = watch(() => [session.token, session.epoch], () => { searchId.value = ''; recommendationToken.value = ''; if (shown) void load() })
onUnload(() => { alive = false; generation += 1; releasePosterEntry(incomingScene); stopWatchingSession() })
async function register() { if (busy.value || registrationLoading.value || (session.token && !registrationKnown.value))
    return; busy.value = true; try {
    if (registration.value?.status === 'active') {
        navigate(routes.result + '?id=' + id.value)
        return
    }
    if (activity.value?.registrationState !== 'open' || outsideRegistrationScope.value) return
    const target = routes.form + '?id=' + id.value + (recommendationToken.value ? '&recommendationToken=' + encodeURIComponent(recommendationToken.value) : '')
    if (await requireProfile(target))
        navigate(target)
}
catch (e) {
    error.value = errorMessage(e)
}
finally {
    busy.value = false
} }
onLoad(options => { incomingScene = options?.scene; id.value = incomingScene === undefined ? String(options?.id || '') : ''; searchId.value = String(options?.searchId || ''); if (incomingScene === undefined) session.captureInvite(options?.inviteCode); if (!id.value && incomingScene === undefined) {
    loading.value = false
    error.value = '活动链接不完整，请从活动列表重新进入'
} })
onShow(() => { shown = true; visit = null; void load(true) })
onHide(() => { shown = false; generation++; registrationGeneration++; registration.value = null; registrationKnown.value = false; registrationError.value = ''; registrationLoading.value = false; loading.value = false })
onPullDownRefresh(load)
function openPeople(kind: 'roster' | 'readers') { navigate(routes.activityPeople + '?id=' + encodeURIComponent(id.value) + '&kind=' + kind) }
const { shareReady, shareError, shareBusy, retryShare, shareMessage, shareTimeline } = usePageShare(() => activity.value && !['removed', 'cancelled'].includes(activity.value.registrationState) ? {path: routes.detail, id: id.value, title: activity.value.title} : null, true)
onShareAppMessage(shareMessage)
onShareTimeline(shareTimeline)
const hasRosterTitles=computed(()=>roster.value.slice(0,8).some(r=>r.identityLabel))
</script>
<template>
  <view class="page-pad with-footer activity-detail">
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
    /><template v-if="activity && !loading">
      <ActivityImageGallery :urls="activityImages(activity)" />
      <view class="card summary-card">
        <view class="section-title mark activity-title">{{ activity.title }}</view><view class="row badges">
          <text
            class="tag paid"
          >
            {{ activity.feeType==='paid'?'收费活动':'免费活动' }}
          </text><text
            v-if="activity.feeType==='paid'"
            class="tag paid"
          >
            {{ fee(activity) }}
          </text><text
            class="tag"
            :class="{inactive:activity.registrationState!=='open'}"
          >
            {{ stateText(activity.registrationState) }}
          </text>
        </view><view class="meta">
          <view
            class="clock-icon"
          /><text>{{ activityTimeRangeWeekday(activity.startsAt, activity.endsAt) }}</text>
        </view><view class="meta">
          <uni-icons
            type="location"
            size="36rpx"
          /><text>{{ activity.location }}</text>
        </view><view class="meta">
          <uni-icons
            type="staff"
            size="36rpx"
          /><text>{{ activity.capacity?'限额 '+activity.capacity+' 人':'不限人数' }}｜已报名 {{ activity.activeRegistrationCount }} 人</text>
        </view><view class="meta">
          <uni-icons type="personadd" size="36rpx" /><text>报名范围：{{ registrationScopeText(activity.registrationScope) }}</text>
        </view><view
          v-if="audience"
          class="meta"
        >
          <uni-icons
            type="person"
            size="36rpx"
          /><text>聚会人员（仅作说明）：{{ audience }}</text>
        </view><view
          v-if="activity.organizer"
          class="meta organizer-row"
          @click="openAvatar(activity.organizer)"
        >
          <view class="avatar organizer-avatar">
            <image
              v-if="activity.organizer.avatarUrl"
              :src="mediaUrl(activity.organizer.avatarUrl)"
              mode="aspectFill"
            /><uni-icons
              v-else
              type="person"
              size="32rpx"
            />
          </view><text>发起人</text><text class="organizer-name">{{ activity.organizer.displayName || '有聚点会员' }}<text v-if="activity.organizer.identityLabel" class="office-identity">{{ activity.organizer.identityLabel }}</text></text><uni-icons
            type="arrow-right"
            size="28rpx"
            color="#818791"
          />
        </view><view
          v-if="activity.registrationState==='cancelled'"
          class="notice"
        >
          活动已取消，取消前已有 {{ activity.cancellationRegistrationCount ?? activity.activeRegistrationCount }} 人报名。{{ activity.cancellationReason }}
        </view>
      </view>
      <view class="card">
        <view class="section-title mark">活动介绍</view><view
          class="intro"
          :class="{collapsed:!expanded}"
        >
          <rich-text :nodes="activityRichTextNodes(activity.descriptionDelta, activity.description)" />
        </view><button
          class="text-button expand"
          @click="expanded=!expanded"
        >
          {{ expanded?'收起':'展开' }} <uni-icons
            :type="expanded?'up':'down'"
            size="28rpx"
            color="#296b51"
          />
        </button><view
          v-if="activity.registrationNotice"
          class="notice registration-notice"
        >
          <view class="section-title">报名须知</view><text>{{ activity.registrationNotice }}</text>
        </view><view
          v-if="activity.feeType==='paid'"
          class="notice fee-notice"
        >
          <uni-icons
            type="info-filled"
            size="40rpx"
            color="#e57a28"
          /><view>{{ feeNotice }}。<br>{{ feeDisclaimer }}。</view>
        </view>
      </view>
      <view class="card">
        <view class="section-title mark">报名信息</view><view class="meta">
          <uni-icons
            type="calendar"
            size="36rpx"
          /><text class="meta-label">报名截止</text><text class="meta-value">{{ dateTime(activity.registrationDeadline) }}</text>
        </view><view class="meta">
          <uni-icons
            type="headphones"
            size="36rpx"
          /><text class="meta-label">活动咨询</text><text class="meta-value">{{ activity.consultationContact || '报名成功后可查看活动咨询方式' }}</text>
        </view>
      </view>
      <view
        id="activity-roster"
        class="card"
      >
        <view class="section-heading">
          <view class="section-title mark">已报名（{{ activity.activeRegistrationCount }}）</view>
          <button
            v-if="roster.length > 0 || activity.activeRegistrationCount > 0"
            class="view-all"
            @click="openPeople('roster')"
          >
            查看全部
          </button>
        </view><text
          v-if="rosterError"
          class="muted small"
        >
          {{ rosterError }}<button
            class="text-button"
            @click="loadRoster()"
          >
            重试
          </button>
        </text><view
          v-else-if="!rosterLoading && !roster.length"
          class="muted small"
        >
          还没有人报名
        </view><view
          v-else
          class="roster" :class="{titled:hasRosterTitles}"
        >
          <view
            v-for="person in roster.slice(0,8)"
            :key="person.memberId"
            class="person"
            @click="openAvatar(person)"
          >
            <view class="avatar">
              <image
                v-if="person.avatarUrl"
                :src="mediaUrl(person.avatarUrl)"
                mode="aspectFill"
              /><uni-icons
                v-else
                type="person"
                size="36rpx"
                color="#82968a"
              />
            </view><text>{{ person.displayName || '有聚点会员' }}</text>
            <text v-if="person.identityLabel" class="office-identity">{{ person.identityLabel }}</text>
          </view>
        </view>
      </view>
      <view class="card">
        <view class="section-heading">
          <view class="section-title mark">阅读留痕{{ readers.total ? '（'+readers.total+'）' : '' }}</view>
          <button
            v-if="readers.total > 0"
            class="view-all"
            @click="openPeople('readers')"
          >
            查看全部
          </button>
        </view>
        <view
          v-if="readers.items.length"
          class="roster"
        >
          <view
            v-for="person in readers.items.slice(0,8)"
            :key="person.memberId"
            class="person"
            @click="openAvatar(person)"
          >
            <view class="avatar">
              <image
                v-if="person.avatarUrl"
                :src="mediaUrl(person.avatarUrl)"
                mode="aspectFill"
              /><uni-icons
                v-else
                type="person"
                size="36rpx"
                color="#82968a"
              />
            </view>
            <text>{{ person.displayName }}</text>
          </view>
        </view>
        <text
          v-if="readersLoading"
          class="muted small"
        >
          正在加载阅读记录…
        </text>
        <view
          v-else-if="readersError"
          class="muted small"
        >
          {{ readersError }}<button
            class="text-button"
            @click="retryReaders"
          >
            重试
          </button>
        </view>
        <text
          v-else-if="!readers.items.length"
          class="muted small"
        >
          暂无会员阅读记录
        </text>
      </view><view class="card">
        <view class="section-title mark">评论与点评</view><text class="muted small">交流活动想法，分享参与感受。</text><button
          class="view-all"
          @click="navigate(routes.feedback + '?id=' + encodeURIComponent(id))"
        >
          查看评论与点评 →
        </button>
      </view>
      <view
        v-if="registrationError"
        class="card muted small"
      >
        暂时无法确认你的报名状态：{{ registrationError }}
        <button
          class="text-button"
          :disabled="registrationLoading"
          @click="loadRegistration()"
        >
          重新查询报名状态
        </button>
      </view>
      <view class="fixed-footer">
        <button
          class="secondary share"
          :disabled="!shareReady"
          @click="navigate(routes.activityShare+'?id='+encodeURIComponent(id))"
        >
          <uni-icons
            type="upload"
            size="38rpx"
          /> 分享
        </button><button
          class="primary"
          :disabled="busy || registrationLoading || (!!session.token && !registrationKnown) || (registration?.status!=='active' && (activity.registrationState!=='open' || outsideRegistrationScope))"
          :loading="busy"
          @click="register"
        >
          {{ registrationLoading ? '正在确认报名…' : (session.token && !registrationKnown) ? '报名状态待确认' : registration?.status==='active'?'查看我的报名':activity.registrationState!=='open'?stateText(activity.registrationState):outsideRegistrationScope?'不符合报名范围':'立即报名' }}
        </button>
      </view>
    </template>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style scoped>
.activity-detail { padding: 0 26rpx calc(140rpx + env(safe-area-inset-bottom)); color: #111c2c; background: #f4f8f7; min-height: 100vh; }
.card { padding: 16rpx 18rpx; margin-bottom: 12rpx; border-radius: 14rpx; }
.section-title { font-size: 32rpx; line-height: 44rpx; margin-bottom: 10rpx; color: #101a2b; font-weight: 600; overflow-wrap: anywhere; }
.section-title.mark { position: relative; padding-left: 14rpx; }
.section-title.mark::before { position: absolute; left: 0; top: 10rpx; width: 5rpx; height: 23rpx; margin: 0; border-radius: 5rpx; background: #267457; }
.activity-title { font-size: 34rpx; line-height: 46rpx; }
.badges { flex-wrap: wrap; gap: 12rpx; margin: 2rpx 0 12rpx; }
.tag { padding: 3rpx 12rpx; border-radius: 8rpx; font-size: 28rpx; line-height: 36rpx; background: #e6f7ed; color: #159254; }
.tag.paid { background: #fff2e8; color: #ed7429; }
.tag.inactive { background: #edf0f2; color: #64717c; }
.meta { gap: 14rpx; margin-top: 8rpx; font-size: 28rpx; line-height: 42rpx; color: #4b566d; align-items: flex-start; }
.meta > text { min-width: 0; overflow-wrap: anywhere; }
.meta-label { flex-shrink: 0; }
.meta-value { flex: 1; }
.clock-icon { position: relative; width: 29rpx; height: 29rpx; border: 3rpx solid #182234; border-radius: 50%; flex-shrink: 0; margin: 6rpx 4rpx 0 3rpx; }
.clock-icon::before { content: ''; position: absolute; left: 10rpx; top: 4rpx; width: 2rpx; height: 9rpx; background: #182234; }
.clock-icon::after { content: ''; position: absolute; left: 10rpx; top: 11rpx; width: 8rpx; height: 2rpx; transform: rotate(25deg); transform-origin: left; background: #182234; }
.organizer-row { align-items: center; min-height: 52rpx; gap: 14rpx; }
.organizer-avatar { width: 40rpx; height: 40rpx; }
.organizer-name { max-width: 360rpx; }
.intro { font-size: 28rpx; line-height: 1.6; color: #4b566d; white-space: pre-wrap; overflow-wrap: anywhere; }
.intro.collapsed { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.expand { text-align: right; font-size: 26rpx; line-height: 40rpx; min-height: 48rpx; padding: 0; }
.notice { margin-top: 12rpx; font-size: 26rpx; line-height: 1.5; padding: 14rpx; }
.fee-notice { display: flex; align-items: flex-start; gap: 12rpx; color: #ee7827; background: #fff5eb; }
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 8rpx; margin-bottom: 8rpx; }
.section-heading .section-title { margin-bottom: 0; }
.view-all { display: flex; align-items: center; flex-shrink: 0; background: transparent; color: #1d654e; font-size: 26rpx; min-height: 48rpx; line-height: 48rpx; padding: 0; }
.office-identity{display:block;color:#21684d;font-size:24rpx;line-height:1.45;overflow-wrap:anywhere}.roster.titled{grid-template-columns:repeat(3,minmax(0,1fr));row-gap:20rpx}.titled .person .office-identity{white-space:normal;text-align:center}
.roster { display: grid; grid-template-columns: repeat(8,minmax(0,1fr)); gap: 14rpx 6rpx; }
.person { display: flex; flex-direction: column; align-items: center; min-width: 0; font-size: 24rpx; line-height: 34rpx; gap: 6rpx; }
.person text { display: block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.person .avatar { width: 48rpx; height: 48rpx; }
.muted.small { display: block; font-size: 26rpx; line-height: 40rpx; padding: 6rpx 0; }
.fixed-footer { gap: 12rpx; padding: 10rpx 30rpx calc(10rpx + env(safe-area-inset-bottom)); box-shadow: none; }
.fixed-footer button { height: 84rpx; line-height: 84rpx; padding: 0 16rpx; font-size: 30rpx; }
.fixed-footer .share { flex: 0 0 210rpx; display: flex; align-items: center; justify-content: center; gap: 10rpx; background: #eff5f2; color: #16262b; }
.fixed-footer .primary { background: linear-gradient(110deg,#33996f,#145b45); }
.fixed-footer .primary[disabled] { background: #e3ebe5; color: #81938a; }
.registration-notice{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
