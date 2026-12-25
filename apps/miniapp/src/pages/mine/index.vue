<script setup lang="ts">
/* global getCurrentPages: readonly */
import { spaceIcon, spaceRole } from '@/components/business/space-icon'
import { activeSpace, selectSpace } from '@/services/space-context'
import { defaultBrandName, usePlatformBrand } from '@/services/platform-brand'
import TabHeader from '@/components/base/TabHeader.vue'
import { computed, ref, watch } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { useSessionStore } from '@/stores/session'
import { api, errorMessage } from '@/services/api'
import type { MyActivitySummary, Space } from '@/services/api/types'
import { chinaParts } from '@/services/presentation'
import { mediaUrl, LOCAL_TEST } from '@/services/api/environment'
import { navigate, routes, loginPage, requireProfile } from '@/services/navigation'
import { bootstrapIdentity, switchLocalTestActor, getLocalTestActor, localTestActors } from '@/services/wechat'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const session = useSessionStore(), summary = ref<MyActivitySummary | null>(null), error = ref(''), loading = ref(false)
const brand = usePlatformBrand()
const failedBrandLogo = ref('')
const start = computed(() => summary.value?.nextRegistration ? chinaParts(summary.value.nextRegistration.startsAt) : null)
const startLabel = computed(() => {
  const parts = start.value
  return parts ? parts.cnDate.slice(parts.cnDate.indexOf('年') + 1) + ' ' + parts.time : '时间待更新'
})
const unreadCount = ref(0)
const handover = ref<'none' | 'incoming' | 'outgoing' | 'review' | 'history' | 'error'>('none')
const handoverHints = {
  incoming: '收到负责人交接邀请，请确认或拒绝',
  outgoing: '等待对方接收，查看交接进度',
  review: '等待平台审核，查看交接进度',
  history: '查看本人参与过的负责人交接',
  none: '', error: '',
}
// 交接双方均可查本人的交接记录，不能用当前管理社群或在册身份判断。
async function loadHandover(isCurrent: () => boolean) {
  let offset = 0
  try {
    while (isCurrent()) {
      const page = await api.handovers(offset)
      if (!isCurrent()) return
      if (page.items.some(item => item.state === 'invited' && item.recipient)) {
        handover.value = 'incoming'
        return
      }
      if (page.items.some(item => item.state === 'invited')) handover.value = 'outgoing'
      else if (handover.value !== 'outgoing' && page.items.some(item => item.state === 'review')) handover.value = 'review'
      else if (handover.value === 'none' && page.items.length) handover.value = 'history'
      // 过期由服务端判断。已提交平台审核的交接不受接收邀请的 24 小时限制。
      if (!page.hasMore || !page.items.length) return
      offset += page.items.length
    }
  } catch {
    if (isCurrent() && handover.value === 'none') handover.value = 'error'
  }
}
const canEditContent = ref(false)
const joined = ref<Space[]>([])
const joinedCount = ref<number>()
const joinedError = ref('')
const joinedLoading = ref(false)
const entering = ref('')
function clearJoined() {
  joined.value = []
  joinedCount.value = undefined
  joinedError.value = ''
  joinedLoading.value = false
  entering.value = ''
}
async function loadJoined() {
  if (!session.member?.profileComplete || joinedLoading.value) return
  const turn = generation, epoch = session.epoch, token = session.token
  const current = () => turn === generation && epoch === session.epoch && token === session.token
  joinedLoading.value = true
  joinedError.value = ''
  try {
    const result = await api.spaces(0, '', 3)
    if (!current()) return
    joined.value = result.items.slice(0, 3)
    joinedCount.value = result.total ?? (result.hasMore ? undefined : result.items.length)
  } catch (e) {
    if (current()) joinedError.value = errorMessage(e)
  } finally {
    if (current()) joinedLoading.value = false
  }
}
async function enterSpace(group: Space) {
  if (entering.value || !session.member?.profileComplete) return
  const turn = generation, epoch = session.epoch, token = session.token
  const current = () => turn === generation && epoch === session.epoch && token === session.token
  entering.value = group.id
  try {
    const fresh = await api.space(group.id)
    if (!current()) return
    const previous = activeSpace.value
    selectSpace(fresh)
    uni.switchTab({
      url: routes.circle,
      fail: () => {
        if (!current()) return
        selectSpace(previous)
        uni.showToast({ title: '暂时无法打开首页', icon: 'none' })
      },
      complete: () => { if (current()) entering.value = '' },
    })
  } catch (e) {
    if (!current()) return
    entering.value = ''
    uni.showToast({ title: errorMessage(e), icon: 'none' })
    void loadJoined()
  }
}
const failedPortrait = ref('')
// 兼容原有带组织参数的入口。返回本页时不再自动打开同一申请。
let handledOrganization = ''
function openLinkedApplication() {
  if (typeof getCurrentPages !== 'function') return
  const current = getCurrentPages().slice(-1)[0] as { options?: Record<string, unknown> } | undefined
  const target = typeof current?.options?.communityId === 'string' ? current.options.communityId.trim() : ''
  if (!target || target === handledOrganization) return
  handledOrganization = target
  navigate(`${routes.membershipApply}?communityId=${encodeURIComponent(target)}`)
}
const backgroundUrl = ref(''), backgroundError = ref(''), backgroundFailed = ref(false)
let backgroundGeneration = 0
async function loadBackground() {
  const current = ++backgroundGeneration
  backgroundError.value = ''; backgroundFailed.value = false; backgroundUrl.value = ''
  try {
    const result = await api.advertisingBackground()
    if (current === backgroundGeneration) backgroundUrl.value = result.imageUrl || ''
  } catch (e) { if (current === backgroundGeneration) backgroundError.value = errorMessage(e) }
}
onShow(loadBackground)
onHide(() => { backgroundGeneration++ }); onUnload(() => { backgroundGeneration++ })
const switching = ref(false), testActorLabel = ref(LOCAL_TEST ? getLocalTestActor().label : '')
let active = false
let generation = 0
async function chooseTestActor() {
  if (!LOCAL_TEST || switching.value || !active) return
  switching.value = true
  try {
    // 微信操作菜单最多六项；第六项展开其余两种测试身份。
    const first = await uni.showActionSheet({ itemList: [...localTestActors.slice(0, 5).map(actor => actor.label), '更多测试身份…'] })
    if (!active) return
    let index = first.tapIndex
    if (index === 5) {
      const next = await uni.showActionSheet({ itemList: localTestActors.slice(5).map(actor => actor.label) })
      if (!active) return
      index = next.tapIndex + 5
    }
    const actor = localTestActors[index]
    if (!actor) return
    generation++
    error.value = ''
    testActorLabel.value = actor.label
    await switchLocalTestActor(actor.key)
    if (active) await load()
  } catch (e) {
    if (active && !(typeof (e as { errMsg?: unknown })?.errMsg === 'string' && (e as { errMsg: string }).errMsg.includes('cancel'))) error.value = errorMessage(e)
  } finally { switching.value = false }
}
async function load() {
  const current = ++generation
  clearJoined()
  let token = session.token, epoch = session.epoch
  const isCurrent = () => current === generation && token === session.token && epoch === session.epoch
  handover.value = 'none'
  summary.value = null; unreadCount.value = 0; error.value = ''; loading.value = false
  canEditContent.value = false
  loading.value = true
  try {
    await bootstrapIdentity()
    if (current !== generation) return
    token = session.token; epoch = session.epoch
    openLinkedApplication()
    if (!session.member?.profileComplete) return
    void loadJoined()
    void loadHandover(isCurrent)
    void Promise.resolve().then(() => api.platformContent()).then(content => { if (isCurrent()) canEditContent.value = content.canEdit }).catch(() => undefined)
    const [activities, notifications] = await Promise.all([api.myActivitySummary(), api.notifications()])
    if (!isCurrent()) return
    summary.value = activities
    unreadCount.value = notifications.unreadCount
  } catch (e) { if (current === generation) error.value = errorMessage(e) }
  finally { if (current === generation) loading.value = false }
}
async function openMemberPage(target: string) {
  try { if (await requireProfile(target)) navigate(target) }
  catch (e) { error.value = errorMessage(e) }
}
function editProfile() { if (session.member?.profileComplete) navigate(routes.profile); else loginPage(routes.profile) }
function openRegistrations() { void openMemberPage(routes.registrations) }
function invitation() { void openMemberPage(routes.invitation) }
async function logout() { const result = await uni.showModal({ title: '退出登录', content: '本次将退出，下次进入小程序时会重新识别微信身份，确认退出？' }); if (!result.confirm)
    return; try {
    await api.logout()
}
catch (e) {
    error.value = '本机已退出，远端会话撤销未确认：' + errorMessage(e)
}
finally {
    session.clear()
    summary.value = null
} }
watch(() => [session.token, session.epoch], () => {
  clearJoined()
  handover.value = 'none'
  summary.value = null; unreadCount.value = 0; loading.value = false
  canEditContent.value = false; failedPortrait.value = ''
}, { flush: 'sync' })
onShow(() => { active = true; void load() })
onHide(() => { active = false; generation++ })
onUnload(() => { active = false; generation++ })
</script>
<template>
  <view class="mine-page">
    <TabHeader :title="brand.tabNames.mine" subtitle="商友资源 价值运营" />
    <view class="mine-hero">
      <image class="hero-image" mode="aspectFill"
        :src="backgroundUrl && !backgroundFailed ? mediaUrl(backgroundUrl) : '/static/huiju/campus.jpg'"
        @error="backgroundFailed = true" />
      <view class="mine-fade" />
      <view class="identity row">
        <view class="avatar portrait" @click="session.member && openAvatar({ memberId: session.member.id, displayName: session.member.displayName, avatarUrl: session.member.avatarUrl })">
          <image v-if="session.member?.avatarUrl && session.member.avatarUrl !== failedPortrait" :src="mediaUrl(session.member.avatarUrl)"
            mode="aspectFill" @error="failedPortrait = session.member?.avatarUrl || ''" />
          <uni-icons v-else type="person-filled" size="88rpx" color="#15533f" />
        </view>
        <view class="grow">
          <view class="name">{{ session.member?.profileComplete ? session.member.displayName : '游客' }}</view>
          <view class="member-number">{{ session.member?.memberNumber ? '用户编号 ' + session.member.memberNumber : '完善头像、用户名称和手机号后成为会员' }}</view>
          <view v-if="session.member?.profileComplete" class="complete">
            <image class="check-icon" src="/static/self-ui/check.png" />资料已完善
          </view>
        </view>
        <button class="edit" @click="editProfile">
          <text class="edit-label">{{ session.member?.profileComplete ? '编辑资料' : '完善资料' }}</text>
        </button>
      </view>
    </view>
    <view v-if="backgroundError || backgroundFailed" class="background-retry">
      背景暂未加载，已显示默认图片
      <button class="text-button" @click="loadBackground">重试</button>
    </view>
    <view class="mine-sheet">
      <view v-if="brand.visible && (brand.displayName !== defaultBrandName || (brand.logoUrl && failedBrandLogo !== brand.logoUrl))" class="mine-brand">
        <image v-if="brand.logoUrl && failedBrandLogo !== brand.logoUrl" class="mine-brand-logo" :src="mediaUrl(brand.logoUrl)" mode="aspectFit" @error="failedBrandLogo = brand.logoUrl || ''" />
        <text class="mine-brand-name">{{ brand.displayName }}</text>
      </view>
      <view v-if="error" class="error">{{ error }}<button class="text-button" @click="load">重试</button></view>
      <button class="namecard row" hover-class="pressed" @click="openMemberPage(routes.cardSettings)">
        <image class="card-icon" mode="aspectFit" src="/static/self-ui/card.png" />
        <text class="grow">我的名片</text>
        <text class="setting-label">设置名片</text>
        <image class="arrow" src="/static/self-ui/right.png" />
      </button>
      <view class="activity-grid">
        <button class="tile" hover-class="pressed" @click="openRegistrations">
          <view class="tile-head">
            <image class="tile-icon" src="/static/self-ui/calendar.png" />我报名的
            <image class="arrow" src="/static/self-ui/right.png" />
          </view>
          <template v-if="summary?.nextRegistration">
            <view class="tile-activity">{{ summary.nextRegistration.title }}</view>
            <view class="tile-note">{{ startLabel }}</view>
          </template>
          <view v-else class="tile-empty">{{ loading ? '加载中…' : error ? '暂时无法加载' : summary?.registeredCount ? '暂无即将开始的活动' : '暂无待参加的活动' }}</view>
          <image class="tile-art" src="/static/self-ui/book-art.png" mode="aspectFit" />
        </button>
        <button class="tile" hover-class="pressed" @click="openMemberPage(routes.organizedActivities)">
          <view class="tile-head">
            <image class="tile-icon" src="/static/self-ui/send.png" />我发起的
            <image class="arrow" src="/static/self-ui/right.png" />
          </view>
          <template v-if="summary?.latestOrganized">
            <view class="tile-activity">{{ summary.latestOrganized.title }}</view>
            <view class="tile-note">{{ summary.latestOrganized.activeRegistrationCount }} 人已报名 / {{ summary.latestOrganized.capacity == null ? '人数不限' : '限 ' + summary.latestOrganized.capacity + ' 人' }}</view>
          </template>
          <view v-else class="tile-empty">{{ loading ? '加载中…' : error ? '暂时无法加载' : '暂无已发布的活动' }}</view>
          <image class="tile-art" src="/static/self-ui/chat-art.png" mode="aspectFit" />
        </button>
      </view>
      <view v-if="session.member?.profileComplete" class="joined-card">
        <button class="joined-heading row" hover-class="pressed" @click="openMemberPage(routes.spaces)">
          <text class="grow">我的社群</text>
          <text class="all-spaces">全部{{ joinedCount == null ? '' : ' ' + joinedCount }}</text>
          <image class="arrow" src="/static/self-ui/right.png" />
        </button>
        <view v-if="joinedError" class="joined-note row">
          <text class="grow">{{ joinedError }}</text>
          <button class="text-button" @click="loadJoined">重试</button>
        </view>
        <view v-else-if="!joined.length" class="joined-note">
          {{ joinedLoading || loading ? '正在加载社群…' : '还没有加入社群' }}
        </view>
        <button v-for="group in joined" v-else :key="group.id" class="joined-item row" hover-class="pressed" @click="enterSpace(group)">
          <view class="joined-icon">
            <image class="group-icon" mode="aspectFit" :src="spaceIcon(group.name)" />
          </view>
          <view class="grow">
            <view class="group-name">{{ group.name }}</view>
            <view class="group-role">{{ group.registered ? spaceRole(group) || '正式在册会员' : '普通成员' }}</view>
          </view>
          <text v-if="entering === group.id" class="entering">进入中…</text>
          <image v-else class="arrow" src="/static/self-ui/right.png" />
        </button>
        <button class="discover row" hover-class="pressed" @click="openMemberPage(routes.discoverGroups)">
          <text class="plus">＋</text>发现更多社群
        </button>
      </view>
      <view v-else class="menu-card">
        <button class="menu-row row" hover-class="pressed" @click="navigate(routes.membershipOrganizations)">
          <image class="menu-icon" src="/static/self-ui/group.png" />
          <view class="grow"><view class="tile-title">我的社群</view><view class="muted small">选择组织，查看在册会员认定说明</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
      </view>
      <view class="menu-card">
        <button class="menu-row row" hover-class="pressed" @click="openMemberPage(routes.leaderboard)">
          <image class="menu-icon" src="/static/self-ui/trophy.png" />
          <view class="grow"><view class="tile-title">有聚榜单</view><view class="muted small">查看参与榜和发起榜</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button class="menu-row row" hover-class="pressed" @click="openMemberPage(routes.fellows)">
          <view class="menu-icon"><uni-icons type="staff" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">我的学友</view><view class="muted small">查看直接邀请关系</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button class="menu-row row" hover-class="pressed" @click="openMemberPage(routes.friendRequests)">
          <view class="menu-icon"><uni-icons type="personadd" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">好友申请</view><view class="muted small">查看与处理收到的申请</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button class="menu-row row" hover-class="pressed" @click="openMemberPage(routes.notifications)">
          <view class="menu-icon"><uni-icons type="notification" size="48rpx" color="#15533f" /></view>
          <view class="grow">
            <view class="tile-title notification-title">
              站内通知
              <text v-if="unreadCount > 0" class="unread-badge" :aria-label="unreadCount + '条未读通知'">
                {{ unreadCount > 99 ? '99+' : unreadCount }}
              </text>
            </view>
            <view class="muted small">已报名活动的变动消息</view>
          </view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button v-if="handover === 'error'" class="text-button" @click="load">部分通知加载失败，点此重试</button>
        <button v-else-if="handover !== 'none'" class="menu-row row" hover-class="pressed"
          @click="openMemberPage(routes.communityManagement + '?panel=handover')">
          <image class="menu-icon" src="/static/self-ui/switch.png" />
          <view class="grow">
            <view class="tile-title">{{ handover === 'history' ? '负责人交接记录' : '负责人交接通知' }}</view>
            <view class="muted small">{{ handoverHints[handover] }}</view>
          </view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
      </view>
      <view class="menu-card">
        <button class="menu-row row" hover-class="pressed" @click="invitation">
          <image class="menu-icon" src="/static/self-ui/send.png" />
          <view class="grow"><view class="tile-title">我的邀请码</view><view class="muted small">{{ brand.visible ? '邀请同学加入' + brand.displayName : '邀请同学加入' }}</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button v-if="brand.partners.length" class="menu-row row" hover-class="pressed" @click="navigate(routes.partners)">
          <view class="menu-icon"><uni-icons type="link" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">合作小程序</view><view class="muted small">查看合作入口</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
      </view>
      <view v-if="session.member?.profileComplete && canEditContent" class="menu-card">
        <button class="menu-row row" hover-class="pressed" @click="navigate(routes.contentSettings)">
          <view class="menu-icon"><uni-icons type="gear" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">运营文案设置</view><view class="muted small">修改活动页和助手页文案</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
      </view>
      <view class="menu-card">
        <button class="menu-row row" hover-class="pressed" @click="navigate(routes.terms)">
          <view class="menu-icon"><uni-icons type="list" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">用户协议</view><view class="muted small">查看服务内容与使用规则</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
        <button class="menu-row row" hover-class="pressed" @click="navigate(routes.privacy)">
          <view class="menu-icon"><uni-icons type="locked" size="48rpx" color="#15533f" /></view>
          <view class="grow"><view class="tile-title">隐私政策</view><view class="muted small">了解个人信息的使用与保护</view></view>
          <text class="entry-arrow" aria-hidden="true">›</text>
        </button>
      </view>
      <view v-if="LOCAL_TEST" class="local-test-tools">
        <view class="small">本地模拟身份：{{ testActorLabel }}</view>
        <button class="text-button" :disabled="switching" @click="chooseTestActor">
          {{ switching ? '正在切换…' : '切换测试身份' }}
        </button>
        <view class="muted small">仅本机测试，手机号与身份模拟，业务数据保存到本地数据库。</view>
      </view>
      <button v-if="session.token" class="logout" @click="logout">退出登录</button>
    </view>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style scoped>
.mine-page { color: #172832; background: #fdfdfc; }
.mine-hero { position: relative; min-height: 234rpx; overflow: hidden; background: #edf5f1; }
.mine-fade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(253,253,252,.96) 8%, rgba(253,253,252,.84) 42%, transparent 70%), linear-gradient(180deg, #fdfdfc, transparent 18%, transparent 84%, #fdfdfc); }
.identity { position: relative; min-height: 234rpx; padding: 26rpx 30rpx 42rpx; gap: 20rpx; }
.portrait { width: 120rpx; height: 120rpx; border: 5rpx solid #fff; box-shadow: 0 4rpx 12rpx rgba(23,40,50,.1); }
.name, .tile-activity { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.name { font-size: 40rpx; font-weight: 700; line-height: 1.25; }
.member-number { margin: 8rpx 0; color: #616d7d; font-size: 25rpx; line-height: 1.45; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.complete { display: flex; align-items: center; gap: 8rpx; font-size: 24rpx; line-height: 1.5; color: #15533f; }
.check-icon { width: 26rpx; height: 26rpx; }
.edit { flex: none; padding: 14rpx 0; background: transparent; }
.edit-label { display: block; background: #fff; border-radius: 14rpx; color: #15533f; font-size: 25rpx; line-height: 60rpx; font-weight: 600; padding: 0 28rpx; box-shadow: 0 6rpx 18rpx rgba(21,83,63,.1); }
.background-retry { display: flex; justify-content: center; align-items: center; gap: 12rpx; color: #616d7d; font-size: 24rpx; }
.mine-sheet { position: relative; margin-top: -18rpx; padding: 0 30rpx calc(48rpx + env(safe-area-inset-bottom)); }
.mine-brand { display: flex; align-items: center; gap: 12rpx; margin-bottom: 20rpx; color: #15533f; font-size: 26rpx; font-weight: 600; }
.mine-brand-logo { width: 42rpx; height: 42rpx; flex: none; }
.mine-brand-name { overflow-wrap: anywhere; }
.error { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20rpx; }
.namecard, .tile, .joined-card, .menu-card { text-align: left; background: #fff; color: #172832; border: 1rpx solid #ecefeb; border-radius: 18rpx; }
.joined-card { width: 100%; margin-bottom: 20rpx; }
.activity-grid { display: flex; gap: 16rpx; margin-bottom: 22rpx; }
.tile { position: relative; overflow: hidden; flex: 1; min-width: 0; min-height: 250rpx; padding: 26rpx 28rpx 80rpx; }
.tile-head { display: flex; align-items: center; font-size: 29rpx; font-weight: 700; gap: 14rpx; }
.tile-icon { width: 42rpx; height: 42rpx; }
.tile-activity, .tile-empty { margin-top: 22rpx; font-size: 28rpx; line-height: 1.45; }
.tile-note, .tile-empty { color: #616d7d; font-size: 23rpx; line-height: 1.55; }
.tile-note { margin-top: 6rpx; font-variant-numeric: tabular-nums; }
.tile-art { position: absolute; right: 0; bottom: 0; width: 136rpx; height: 102rpx; pointer-events: none; }
.joined-card { overflow: hidden; }
.joined-heading, .joined-item, .discover { color: #172832; background: transparent; text-align: left; border-radius: 0; width: 100%; }
.joined-heading { padding: 10rpx 26rpx 4rpx; font-size: 31rpx; font-weight: 700; min-height: 88rpx; gap: 8rpx; }
.all-spaces, .entering { font-size: 26rpx; font-weight: 500; color: #15533f; }
.joined-item { padding: 14rpx 0; gap: 20rpx; margin: 0 26rpx; min-height: 112rpx; width: calc(100% - 52rpx); }
.joined-item + .joined-item { border-top: 1rpx solid #edf0ee; }
.joined-note { padding: 8rpx 26rpx 24rpx; color: #616d7d; font-size: 26rpx; }
.joined-icon { flex: none; background: #edf5f1; display: flex; justify-content: center; align-items: center; width: 72rpx; height: 72rpx; border-radius: 18rpx; }
.group-icon { width: 44rpx; height: 44rpx; }
.group-name { font-size: 29rpx; font-weight: 600; overflow-wrap: anywhere; }
.group-role { margin-top: 3rpx; color: #616d7d; font-size: 25rpx; line-height: 1.45; overflow-wrap: anywhere; }
.discover { min-height: 88rpx; background: #fdfdfc; border-top: 1rpx solid #edf0ee; justify-content: center; gap: 6rpx; color: #15533f; font-size: 27rpx; font-weight: 600; }
.plus { font-weight: 400; font-size: 34rpx; }
.arrow { flex: none; margin-left: auto; width: 24rpx; height: 24rpx; }
.namecard { width: 100%; margin-bottom: 20rpx; min-height: 100rpx; gap: 14rpx; padding: 20rpx 28rpx; font-size: 31rpx; font-weight: 700; }
.card-icon { width: 52rpx; height: 48rpx; margin-right: 10rpx; }
.setting-label { color: #616d7d; font-size: 26rpx; font-weight: 400; }
.menu-card { margin-bottom: 20rpx; padding: 0 26rpx; }
.menu-row { width: 100%; margin: 0; padding: 24rpx 2rpx; gap: 22rpx; background: transparent; min-height: 132rpx; color: #172832; border-radius: 0; text-align: left; }
.menu-row + .menu-row { border-top: 1rpx solid #edf0ee; }
.menu-icon { width: 48rpx; height: 48rpx; flex: none; display: flex; justify-content: center; align-items: center; }
.tile-title { font-size: 29rpx; font-weight: 600; line-height: 1.4; margin-bottom: 8rpx; }
.muted { color: #616d7d; line-height: 1.55; overflow-wrap: anywhere; }
.entry-arrow { flex: none; color: #616d7d; font-size: 36rpx; }
.notification-title { display: flex; align-items: center; gap: 12rpx; }
.unread-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 34rpx; height: 34rpx; padding: 0 9rpx; border-radius: 18rpx; color: #fff; background: #b14e32; font-size: 22rpx; font-weight: 500; }
.local-test-tools { padding: 20rpx; margin-bottom: 22rpx; border: 1rpx dashed #d9e0dd; border-radius: 16rpx; background: #edf5f1; }
.local-test-tools .text-button { min-height: 88rpx; color: #15533f; }
.pressed { opacity: .75; }
.logout { width: 100%; min-height: 88rpx; margin: 36rpx auto 0; border-radius: 16rpx; border: 2rpx solid #d9e0dd; font-size: 30rpx; font-weight: 600; line-height: 88rpx; color: #15533f; background: #fff; }
</style>
