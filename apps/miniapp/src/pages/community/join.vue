<script setup lang="ts">
/* global getCurrentPages: readonly */
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload, onPullDownRefresh, onShareAppMessage } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { Admission, Invitation, MembershipApplicationState, Space } from '@/services/api/types'
import { navigate, requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import { activeSpace, selectSpace } from '@/services/space-context'
import { spaceIcon, spaceRole } from '@/components/business/space-icon'

const session = useSessionStore()
const info = ref<Admission>(), space = ref<Space>(), invite = ref<Invitation>()
const error = ref(''), spaceError = ref(''), busy = ref(false), exited = ref(false)
const inviteFirst = ref(false), inviting = ref(false)
const names = { free: '自由加入', review: '审核加入', invitation: '仅限邀请' }
const pending = computed(() => !info.value?.joined && info.value?.state === 'pending')
const needsInvitation = computed(() => info.value?.join === 'invitation' && !info.value.invitation)
const review = computed(() => pending.value || info.value?.join === 'review')
const steps = computed(() => review.value ? ['提交申请', '管理员审核', '成为普通成员'] : ['查看详情', '确认加入', '成为普通成员'])
const status = computed(() => info.value?.joined ? info.value.registered ? '正式在册会员' : '普通成员' : pending.value ? '待审核' : '未加入')
const membershipEntries = {
  loading: { title: '在册会员申请', detail: '正在核对申请进度…' },
  apply: { title: '申请成为在册会员', detail: '查看本社群的认定条件和会费说明' },
  review: { title: '查看在册申请进度', detail: '待审核 · 申请已提交' },
  payment: { title: '查看在册申请进度', detail: '待核对 · 缴费凭证已提交' },
  approved: { title: '查看在册申请结果', detail: '申请已通过' },
  rejected: { title: '在册申请未通过', detail: '查看原因并重新申请' },
  error: { title: '在册会员申请', detail: '暂时无法查看申请进度，点击重试' },
}
const membershipState = ref<keyof typeof membershipEntries>('loading')
const membershipEntry = computed(() => membershipEntries[membershipState.value])
let key = '', revision = 0, epoch = -1, fromApplications = false
onLoad(options => {
  key = String(options?.scene || options?.id || '')
  inviteFirst.value = options?.invite === '1'
  fromApplications = options?.from === 'applications'
})
function current(id: number) {
  return id === revision && epoch === session.epoch
}
async function loadSpace(row: Admission, id: number) {
  // Reading details must never switch the active browsing or management group.
  try {
    const result = await api.space(row.id)
    if (current(id) && info.value?.joined && result.id === row.id) space.value = result
  } catch (e) {
    if (current(id) && info.value?.joined) spaceError.value = errorMessage(e)
  }
}
// 入群审核和在册申请分别核对，申请结果不能直接替换当前的在册身份。
function membershipStatus(communityId: string, { application, rejection }: MembershipApplicationState): keyof typeof membershipEntries {
  if (rejection) {
    return application === null && rejection.communityId === communityId && rejection.reason.trim() ? 'rejected' : 'error'
  }
  if (application === null) return 'apply'
  if (application.communityId !== communityId) return 'error'
  if (application.status === 'approved') return 'approved'
  if (application.status !== 'pending_review') return 'error'
  return application.mode === 'free' ? 'review' : application.mode === 'paid' ? 'payment' : 'error'
}
async function loadMembership(row: Admission, id: number) {
  const valid = () => current(id) && info.value?.id === row.id && info.value.joined && !info.value.registered
  membershipState.value = 'loading'
  try {
    const result = await api.membershipApplication(row.id)
    if (valid()) membershipState.value = membershipStatus(row.id, result)
  } catch {
    if (valid()) membershipState.value = 'error'
  }
}
function display(row: Admission, id: number) {
  info.value = row
  if (row.joined) void loadSpace(row, id)
  if (row.joined && !row.registered) void loadMembership(row, id)
  inviting.value = inviteFirst.value && row.canInvite
}
async function load() {
  const id = ++revision
  busy.value = true
  error.value = spaceError.value = ''
  membershipState.value = 'loading'
  info.value = space.value = invite.value = undefined
  inviting.value = false
  try {
    if (!/^[ci][a-f0-9]{24}$/.test(key)) { error.value = '社群链接无效，请重新获取'; return }
    const path = routes.joinGroup + (key.startsWith('i') ? '?scene=' : '?id=') + key + (inviteFirst.value ? '&invite=1' : '')
    if (!await requireProfile(path) || id !== revision) return
    epoch = session.epoch
    const data = await api.previewJoin(key)
    if (!current(id)) return
    if (key.startsWith('c') && data.id !== key) { error.value = '社群信息不匹配，请重新核对'; return }
    display(data, id)
  } catch (e) { if (id === revision) error.value = errorMessage(e) }
  finally { if (id === revision) busy.value = false }
}
function openSpaces() {
  const previous = getCurrentPages().slice(-2)[0]
  if (previous?.route === routes.spaces.slice(1)) uni.navigateBack()
  else navigate(routes.spaces)
}
function openApplications() {
  const previous = getCurrentPages().slice(-2)[0]
  if (fromApplications && previous?.route === routes.discoverGroups.slice(1)) uni.navigateBack()
  else navigate(routes.discoverGroups + '?tab=applications', true)
}
function closeInvite() {
  inviting.value = inviteFirst.value = false
  invite.value = undefined
}
function showInvite() {
  if (!info.value?.canInvite || busy.value) return
  inviting.value = true
  void action('invite')
}
async function action(type: 'join' | 'leave' | 'invite' | 'qr' | 'enter' | 'apply') {
  const row = info.value, id = revision
  if (!row || busy.value || error.value) return
  if (epoch !== session.epoch) { await load(); return }
  if ((type === 'invite' || type === 'qr') && !row.canInvite) return
  if (type === 'join' && (row.joined || pending.value || needsInvitation.value)) return
  if (type === 'leave' && !row.canLeave) return
  if ((type === 'enter' || type === 'apply') && !row.joined) return
  if (type === 'apply' && (row.registered || membershipState.value === 'loading')) return
  if (type === 'apply' && membershipState.value === 'error') return loadMembership(row, id)
  busy.value = true
  try {
    if (type === 'leave') {
      const yes = await new Promise<boolean>(resolve => uni.showModal({
        title: '确认退出社群？', content: '退出后无法查看「' + row.name + '」的内部内容，重新加入须按届时的规则确认。',
        success: r => resolve(r.confirm), fail: () => resolve(false),
      }))
      if (!yes || !current(id)) return
      await api.leaveGroup(row.id, row.version)
      if (!current(id)) return
      if (activeSpace.value?.id === row.id) selectSpace()
      exited.value = true
      info.value = space.value = invite.value = undefined
    } else if (type === 'enter') {
      const fresh = await api.space(row.id)
      if (!current(id)) return
      const previous = activeSpace.value
      selectSpace(fresh)
      uni.switchTab({ url: routes.circle, fail: () => {
        if (!current(id)) return
        selectSpace(previous)
        uni.showToast({ title: '暂时无法打开首页', icon: 'none' })
      } })
    } else if (type === 'apply') {
      if (membershipState.value === 'apply') {
        const target = await api.applicationOrganization(row.id)
        if (!current(id)) return
        if (target.communityId !== row.id) { uni.showToast({ title: '请重新核对社群', icon: 'none' }); return }
      }
      navigate(routes.membershipApply + '?communityId=' + encodeURIComponent(row.id))
    } else if (type === 'join') {
      const response = await api.confirmJoin(key, row.version)
      if (!current(id)) return
      display(response, id)
      uni.showToast({ title: response.joined ? '已加入社群' : '申请已提交' })
    } else {
      const result = await api.inviteGroup(row.id, type === 'qr')
      if (current(id)) invite.value = result
    }
  } catch (e) {
    if (!current(id)) return
    if (type === 'apply') { uni.showToast({ title: errorMessage(e), icon: 'none' }); return }
    // Re-read the server state before a second attempt, even on lost responses.
    closeInvite()
    error.value = errorMessage(e)
    info.value = space.value = undefined
  } finally { if (revision === id) busy.value = false }
}
function copyCode() {
  if (info.value?.canInvite && invite.value && session.epoch === epoch) uni.setClipboardData({ data: invite.value.scene })
}
function hide() {
  revision++
  membershipState.value = 'loading'
  info.value = space.value = invite.value = undefined
  busy.value = inviting.value = false
}
watch(() => [session.member?.id, session.epoch] as const, ([member, now], [before, previous]) => {
  if (now === previous && (!before || before === member)) return
  hide()
  exited.value = false
  error.value = '身份已变化，请重新核对社群'
}, { flush: 'sync' })
onShow(() => {
  // #ifdef MP-WEIXIN
  uni.hideShareMenu({ menus: ['shareTimeline', 'shareAppMessage'], hideShareItems: ['shareTimeline', 'shareAppMessage'] })
  // #endif
  if (!exited.value) void load()
})
onPullDownRefresh(async () => {
  try {
    if (!busy.value && !exited.value && !inviting.value) await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
onHide(hide)
onUnload(hide)
onShareAppMessage(() => {
  if (!invite.value || !info.value?.canInvite || session.epoch !== epoch) return { title: '有聚点', path: routes.circle }
  return { title: '邀请你加入' + info.value.name, path: routes.joinGroup + '?scene=' + invite.value.scene }
})
</script>

<template>
  <view class="spaces-page journey admission">
    <view v-if="exited" class="surface state-box">
      <view class="hd">已退出社群</view>
      <button class="link-btn" @click="openSpaces">我的社群</button>
    </view>
    <view v-else-if="error" class="surface state-box">
      <view class="help">{{ error }}</view>
      <button class="link-btn" @click="load">重新核对</button>
      <button class="link-btn" @click="openSpaces">我的社群</button>
      <button class="link-btn" @click="navigate(routes.discoverGroups)">发现社群</button>
    </view>
    <template v-else-if="info">
      <view class="admission-header">
        <image class="landscape" mode="aspectFill" src="/static/self-ui/lake.png" />
        <view class="mark"><image class="emblem" :src="spaceIcon(info.name)" /></view>
        <view class="name">{{ info.name }}</view>
        <view class="badge">{{ status }}</view>
      </view>
      <view class="surface details">
        <view class="wide detail-row"><text class="help">加入方式</text><text class="value">{{ names[info.join] }}</text></view>
        <view v-if="info.invitation && !info.joined" class="wide detail-row">
          <text class="help">邀请状态</text><text class="value">邀请码有效</text>
        </view>
        <template v-if="info.joined">
          <view v-if="space" class="wide detail-row">
            <text class="help">社群模式</text><text class="value">{{ space.mode === 'private' ? '独立私域' : '开放运营' }}</text>
          </view>
          <view class="wide detail-row">
            <text class="help">我的身份</text>
            <button v-if="spaceError" class="link-btn" @click="load">重新核对身份</button>
            <text v-else class="value stretch">{{ space ? spaceRole(space) || status : '正在核对…' }}</text>
          </view>
        </template>
      </view>
      <view v-if="inviteFirst && !info.canInvite" class="footnote">当前没有邀请权限。</view>
      <template v-if="!info.joined">
        <view class="surface instructions">
          <view v-if="info.state === 'approved'" class="help prior-approval">上次申请已通过，目前未加入本社群。</view>
          <template v-if="pending">
            <view class="hd">已提交申请</view>
            <view class="copy">管理员通过后，你将成为普通成员。等待期间可在「我的入群申请」查看进度。</view>
          </template>
          <template v-else-if="needsInvitation">
            <view class="hd">需要有效邀请才能加入</view>
            <view class="copy">请向社群成员获取邀请，使用社群邀请码或微信邀请打开详情。</view>
          </template>
          <template v-else>
            <view v-if="info.state === 'rejected'" class="rejected">上次申请未通过，可按当前规则重新申请。</view>
            <view class="hd">{{ review ? '加入这个社群需要审核' : '确认加入前，请核对社群名称' }}</view>
            <view class="copy">{{ review ? '提交后请等待社群管理员审核。申请通过前，无法查看群内帖子和成员信息。' : '点击下方「确认加入社群」后，你将成为这个社群的普通成员。' }}</view>
          </template>
          <view v-if="pending || !needsInvitation" class="steps">
            <view v-for="(step, i) in steps" :key="step" class="step" :class="{ active: i === (review && !pending ? 0 : 1) }">
              <view class="step-num">{{ i + 1 }}</view>{{ step }}
            </view>
          </view>
        </view>
        <view class="after-join">
          <view class="after-title">加入社群后</view>
          成为普通成员后，如需正式在册资格，请按该社群的会员认定规则另行申请。
        </view>
      </template>
      <view v-if="info.joined || info.canInvite" class="surface entry-list">
        <view v-if="info.canInvite" class="wide entry" role="button" hover-class="touching" @click="showInvite">
          <image class="entry-icon" src="/static/self-ui/invite.png" />
          <view class="stretch">
            <view class="hd">邀请成员</view>
            <view class="description">获取邀请码或发给微信好友</view>
          </view>
          <image class="caret" src="/static/self-ui/right.png" />
        </view>
        <view v-if="info.joined && !info.registered" class="wide entry" role="button" hover-class="touching" @click="action('apply')">
          <image class="entry-icon" src="/static/self-ui/shield.png" />
          <view class="stretch">
            <view class="hd">{{ membershipEntry.title }}</view>
            <view class="description">{{ membershipEntry.detail }}</view>
          </view>
          <image v-if="membershipState !== 'loading'" class="caret" src="/static/self-ui/right.png" />
        </view>
        <view v-if="info.joined" class="wide entry" role="button" hover-class="touching" @click="openSpaces">
          <image class="entry-icon" src="/static/self-ui/group.png" />
          <view class="stretch">
            <view class="hd">我的社群</view>
            <view class="description">查看已加入的社群</view>
          </view>
          <image class="caret" src="/static/self-ui/right.png" />
        </view>
      </view>
      <button v-if="info.canLeave" class="link-btn leave" :disabled="busy" @click="action('leave')">退出社群</button>
      <view class="action-bar">
        <button v-if="info.joined" class="green-btn" :disabled="busy" @click="action('enter')">进入社群首页</button>
        <button v-else-if="pending" class="green-btn" @click="openApplications">查看我的入群申请</button>
        <button v-else-if="needsInvitation" class="green-btn" @click="navigate(routes.discoverGroups + '?tab=invite')">输入社群邀请码</button>
        <button v-else class="green-btn" :loading="busy" :disabled="busy" @click="action('join')">{{ review ? '确认提交入群申请' : '确认加入社群' }}</button>
      </view>
      <view v-if="info.canInvite && inviting" class="invite-mask">
        <view class="invite-backdrop" @click="!busy && closeInvite()" />
        <scroll-view scroll-y class="invite-dialog">
          <view class="invite-content">
            <view class="hd">邀请加入「{{ info.name }}」</view>
            <view class="description">好友查看邀请后，仍需本人确认加入或提交申请。</view>
            <button v-if="!invite" class="green-btn" :disabled="busy" :loading="busy" @click="action('invite')">获取邀请码</button>
            <template v-else>
              <view class="code">社群邀请码 <text selectable>{{ invite.scene }}</text></view>
              <button class="outline-btn" @click="copyCode">复制邀请码</button>
              <button open-type="share" class="green-btn">发给微信好友</button>
              <button v-if="!invite.image" class="outline-btn" :disabled="busy" :loading="busy" @click="action('qr')">生成邀请小程序码</button>
              <image v-else :src="invite.image" mode="widthFix" class="invite-image" />
            </template>
            <button class="link-btn" :disabled="busy" @click="closeInvite">关闭</button>
          </view>
        </scroll-view>
      </view>
    </template>
    <view v-else-if="busy" class="footnote">正在核对社群信息…</view>
  </view>
</template>

<style scoped src="./spaces.css"></style>
<style scoped>
.journey.admission { padding-top: 0; padding-bottom: calc(162rpx + env(safe-area-inset-bottom)); }
.admission-header { display: flex; flex-direction: column; align-items: center; padding: 50rpx 0 42rpx; position: relative; }
.landscape { position: absolute; left: -30rpx; top: 12rpx; width: 750rpx; height: 248rpx; opacity: .17; }
.admission-header .mark { width: 136rpx; height: 136rpx; border-radius: 36rpx; position: relative; }
.admission-header .emblem { width: 88rpx; height: 88rpx; }
.name { position: relative; font-size: 42rpx; font-weight: 600; line-height: 1.38; margin: 22rpx 0 12rpx; text-align: center; word-break: break-all; }
.admission-header .badge { position: relative; font-size: 25rpx; }
.details { padding: 0 30rpx; }
.detail-row { min-height: 104rpx; padding: 18rpx 0; }
.detail-row + .detail-row { border-top: 1rpx solid #edf0ee; }
.detail-row .help { font-size: 27rpx; }
.value { font-weight: 600; font-size: 29rpx; text-align: right; word-break: break-all; }
.instructions { margin-top: 28rpx; padding: 34rpx 30rpx 36rpx; }
.copy { color: #616d7d; font-size: 27rpx; line-height: 1.6; margin-top: 18rpx; }
.rejected, .leave { color: #b14e32; }
.rejected, .prior-approval { font-size: 26rpx; margin-bottom: 12rpx; }
.leave { margin: 12rpx auto 0; min-height: 84rpx; }
.steps { display: flex; margin: 36rpx 0 20rpx; }
.step { position: relative; flex: 1; text-align: center; font-size: 24rpx; color: #616d7d; }
.step + .step::before { position: absolute; content: ''; height: 0; top: 25rpx; left: calc(-50% + 42rpx); width: calc(100% - 84rpx); border-top: 2rpx dashed #d9e0dd; }
.step-num { width: 50rpx; height: 50rpx; line-height: 46rpx; border: 2rpx solid #d9e0dd; border-radius: 50%; font-size: 27rpx; margin: 0 auto 18rpx; }
.active { color: #15533f; font-weight: 600; }
.active .step-num { background: #15533f; color: #fff; border-color: #15533f; }
.after-join { padding: 24rpx 26rpx; margin-top: 30rpx; background: #edf5f1; color: #15533f; font-size: 25rpx; line-height: 1.6; border-radius: 18rpx; }
.after-title { font-size: 27rpx; font-weight: 600; margin-bottom: 8rpx; }
.action-bar { position: fixed; bottom: 0; left: 0; right: 0; background: #fff; border-top: 1rpx solid #edf0ee; padding: 24rpx 30rpx calc(24rpx + env(safe-area-inset-bottom)); z-index: 5; }
.state-box { margin-top: 32rpx; text-align: center; }
.state-box .link-btn { margin: 16rpx auto 0; }
.invite-mask { position: fixed; inset: 0; background: rgba(23,40,50,.5); display: flex; align-items: flex-end; z-index: 10; }
.invite-backdrop { position: absolute; inset: 0; }
.invite-dialog { position: relative; max-height: 84vh; width: 100%; border-radius: 34rpx 34rpx 0 0; background: #fff; }
.invite-content { padding: 30rpx 32rpx calc(24rpx + env(safe-area-inset-bottom)); }
.invite-content .description { margin: 14rpx 0 26rpx; }
.code { background: #edf5f1; color: #15533f; padding: 22rpx; word-break: break-all; border-radius: 16rpx; font-size: 25rpx; }
.invite-content .outline-btn, .invite-content .green-btn, .invite-content .link-btn { width: 100%; margin-top: 18rpx; }
.invite-image { display: block; width: 380rpx; margin: 20rpx auto; }
</style>
