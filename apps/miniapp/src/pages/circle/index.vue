<script setup lang="ts">
import { activeSpace } from '@/services/space-context'
import { useScopedMedia } from '@/services/scoped-media'
import { platformBrand, refreshActiveSpace, usePlatformBrand } from '@/services/platform-brand'
import TabHeader from '@/components/base/TabHeader.vue'
import HomeAdvertising from '@/components/business/HomeAdvertising.vue'
import { spaceRole } from '@/components/business/space-icon'
import { usePageShare } from '@/services/wechat/page-share'
import { computed, ref, watch } from 'vue'
import { useSessionStore } from '@/stores/session'
import { onShareAppMessage, onShareTimeline, onShow, onHide, onUnload, onReachBottom, onPullDownRefresh, onTabItemTap } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { CircleInboxItem, CirclePost } from '@/services/api/types'
import { routes, navigate, requireProfile } from '@/services/navigation'
import { mediaUrl } from '@/services/api/environment'
import { useCircleList, circleCategories, categoryLabel, subtypeLabel, stateLabel, circleTime } from '@/services/circle'
import { circleNoticeLabels, openCircleNotice, waitForCircleNoticeReads } from '@/services/circle-inbox'
import CircleReadersEntry from '@/components/business/CircleReadersEntry.vue'
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
// 点底部页签回到列表时关闭弹层，从功能子页返回时保留。
onTabItemTap(closeAvatar)
const adActive = ref(false), adRefresh = ref(0)
const brand = usePlatformBrand()
const readingClub = computed(() => /读书|书友|阅读/.test(activeSpace.value?.name ?? ''))
const currentRole = computed(() => {
  const group = activeSpace.value
  if (!group) return ''
  return spaceRole(group) || (group.registered ? '正式在册会员' : '普通成员')
})
const scopedMedia = useScopedMedia()
const ownerPostsUrl = computed(() => activeSpace.value
  ? routes.circleMine + '?communityId=' + encodeURIComponent(activeSpace.value.id)
  : routes.circleMine)
onShow(() => { adActive.value = true }); onHide(() => { adActive.value = false }); onUnload(() => { adActive.value = false })
onPullDownRefresh(() => { adRefresh.value++ })

const category = ref('all'), filters = [{ key: 'all', label: '全部' }, ...circleCategories]
const following = ref(false)
const list = useCircleList<CirclePost>(offset => api.circlePosts({ ...(activeSpace.value ? {communityId:activeSpace.value.id} : {}), offset, category: category.value, following: following.value }))
const { items, loading, loadingMore, error, moreError, hasMore } = list
function selectCategory(key: string) { if (category.value === key) return; category.value = key; void list.load() }
let visible = false
// 社群缩略图需要登录态。先带身份下载，避免图片组件每次先匿名请求一次。
watch(() => activeSpace.value ? items.value : null, posts => {
  if (!visible || !posts) return
  for (const post of posts) {
    const url = post.images?.[0]?.url
    if (url && !scopedMedia.authorizedSource(url)) scopedMedia.recover(url)
  }
})
function thumbnail(url: string) {
  return activeSpace.value ? scopedMedia.authorizedSource(url) : scopedMedia.source(url)
}
function openAuthor(author: CirclePost['author']) {
  if (author) openAvatar({ ...author, memberId: author.id })
}
function postTime(createdAt: string) {
  const minutes = Math.floor((Date.now() - Date.parse(createdAt)) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  return circleTime(createdAt).split(' ')[0]
}
function postCategory(post: CirclePost) {
  const subtype = subtypeLabel(post.subtype)
  return categoryLabel(post.category) + (subtype ? ' · ' + subtype : '')
}
let feedRevision = 0
const session = useSessionStore()
const inbox = ref<CircleInboxItem[]>([]), unreadTotal = ref(0), inboxError = ref('')
let inboxVersion = 0
async function loadInbox() {
  const revision = ++inboxVersion, token = session.token, epoch = session.epoch
  inboxError.value = ''
  if (!token || !session.member?.profileComplete) { inbox.value = []; unreadTotal.value = 0; return }
  const current = () => visible && revision === inboxVersion && token === session.token && epoch === session.epoch
  try {
    await waitForCircleNoticeReads()
    if (!current()) return
    const data = await api.circleInbox()
    if (current()) { inbox.value = data.items; unreadTotal.value = data.total }
  }
  catch (e) { if (current()) inboxError.value = errorMessage(e) }
}
async function selectFeed(next: boolean) {
  const revision = ++feedRevision
  if (next === following.value) return
  try {
    if (next && !await requireProfile(routes.circle)) return
  } catch (e) {
    if (visible && revision === feedRevision) uni.showToast({ title: errorMessage(e), icon: 'none' })
    return
  }
  if (!visible || revision !== feedRevision) return
  following.value = next
  void list.load()
}
function refreshFollowFeed() {
  if (visible && following.value) void list.refresh()
}
function openSpaceLink(link: 'about' | 'roster' | 'activity' | 'invite', id: string) {
  const group = activeSpace.value
  if (!visible || !group || group.id !== id) return
  if (link === 'activity') {
    uni.switchTab({ url: routes.activity, fail: () => uni.showToast({ title: '社群聚会暂时无法打开', icon: 'none' }) })
    return
  }
  if ((link === 'roster' && !group.canViewRoster) || (link === 'invite' && !group.canInvite)) return
  const path = link === 'roster' ? routes.spaceRoster : routes.joinGroup
  navigate(path + '?id=' + encodeURIComponent(id) + (link === 'invite' ? '&invite=1' : ''))
}
watch(() => [session.token, session.epoch], () => {
  feedRevision++
  following.value = false
  inbox.value = []; unreadTotal.value = 0; inboxError.value = ''; inboxVersion++
  if (visible) { void list.load(); void loadInbox() }
}, { flush: 'sync' })
watch(() => session.member?.profileComplete, () => { if (visible) void loadInbox() })
watch(() => activeSpace.value?.id, () => {
  feedRevision++; following.value = false; category.value = 'all'; list.clear(); scopedMedia.reset()
  closeAvatar()
  if (visible) void list.load()
}, { flush:'sync' })
onShow(() => { visible = true; if (activeSpace.value) list.clear(); void list.refresh(); void loadInbox() })
onHide(() => { visible = false; feedRevision++; inboxVersion++; list.pause() })
onUnload(() => { visible = false; feedRevision++; inboxVersion++; list.clear() })
onReachBottom(() => list.load(true))
onPullDownRefresh(() => { void refreshActiveSpace(); void list.load(); void loadInbox() })
const { shareError, shareBusy, retryShare, shareMessage, shareTimeline } = usePageShare(() => ({
  path: routes.circle,
  title: [platformBrand.value.visible && platformBrand.value.displayName, platformBrand.value.tabNames.circle].filter(Boolean).join(' · '),
}), true)
onShareAppMessage(shareMessage)
onShareTimeline(shareTimeline)
</script>
<template>
  <view class="circle-home" :class="{ 'space-home': !!activeSpace }">
    <TabHeader :title="brand.tabNames.circle" subtitle="商友连接 资源共享" />
    <view v-if="activeSpace" class="space-heading">
      <view class="grow">
        <view class="space-name">{{ activeSpace.name }}</view>
        <view class="space-status">{{ currentRole }}</view>
      </view>
      <button class="space-switch" @click="navigate(routes.spaces)">
        <image class="switch-icon" src="/static/self-ui/switch.png" />切换社群
      </button>
    </view>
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
    <HomeAdvertising
      placement="circle"
      :active="adActive"
      :refresh="adRefresh"
    >
      <view class="circle-home-hero">
        <image
          class="circle-home-hero-image"
          :src="activeSpace ? '/static/self-ui/lake.png' : '/static/huiju/circle-park.jpg'"
          mode="aspectFill"
        />
        <view class="circle-home-hero-fade" />
        <view class="circle-home-hero-copy" :class="{ serif: !activeSpace }">
          <template v-if="activeSpace">
            <view>{{ readingClub ? '在这里读书' : '连接社群伙伴' }}</view>
            <view class="space-hero-caption">{{ readingClub ? '与书友相遇' : '共享资源机会' }}</view>
          </template>
          <template v-else>
            <view>连接园区伙伴，</view><view>共享资源机会</view><view class="circle-home-line" />
            <text class="hero-caption">资源互通 · 合作共赢 · 园区更好</text>
          </template>
        </view>
      </view>
    </HomeAdvertising>
    <view v-if="activeSpace" class="space-links">
      <button class="space-link" @click="openSpaceLink('about', activeSpace.id)">
        <image class="space-icon" src="/static/self-ui/info.png" />社群介绍
      </button>
      <button v-if="activeSpace.canViewRoster" class="space-link" @click="openSpaceLink('roster', activeSpace.id)">
        <image class="space-icon" src="/static/self-ui/members.png" />社群成员
      </button>
      <button class="space-link" @click="openSpaceLink('activity', activeSpace.id)">
        <image class="space-icon" src="/static/self-ui/calendar.png" />社群聚会
      </button>
      <button v-if="activeSpace.canInvite" class="space-link" @click="openSpaceLink('invite', activeSpace.id)">
        <image class="space-icon" src="/static/self-ui/invite.png" />邀请成员
      </button>
    </view>
    <view class="circle-page">
      <view v-if="unreadTotal || inboxError" class="circle-inbox">
        <button v-if="activeSpace && unreadTotal" class="space-inbox-link" aria-label="查看全部未读动态" @click="navigate(routes.circleInbox)">
          <view class="space-bell"><uni-icons type="notification" size="34rpx" color="#15533F" /></view>
          <text>未读动态 · {{ unreadTotal }}</text>
        </button>
        <view v-else-if="!activeSpace" class="inbox-header">
          <view class="inbox-heading">
            <text>未读动态</text>
            <text v-if="unreadTotal" class="inbox-count">{{ unreadTotal }} 条</text>
          </view>
          <button v-if="unreadTotal" class="text-button inbox-view" @click="navigate(routes.circleInbox)">查看未读 <text aria-hidden="true">›</text></button>
        </view>
        <swiper v-if="inbox.length" class="inbox-swiper" :autoplay="inbox.length > 1 && adActive" :circular="inbox.length > 1" :interval="5200">
          <swiper-item v-for="item in inbox" :key="item.id">
            <button class="inbox-entry" @click="openCircleNotice(item)">
              <text class="inbox-kind">{{ circleNoticeLabels[item.kind] }}</text>
              <text class="inbox-summary">{{ item.summary }}</text>
              <text v-if="!activeSpace" class="inbox-arrow">›</text>
            </button>
          </swiper-item>
        </swiper>
        <button v-if="activeSpace && unreadTotal" class="space-inbox-all" aria-label="查看全部未读动态" @click="navigate(routes.circleInbox)">›</button>
        <button v-if="inboxError" class="text-button inbox-retry" @click="loadInbox">重试未读动态</button>
      </view>
      <view class="feed-selector">
        <button class="text-button" :class="{ 'feed-selected': !following }" @click="selectFeed(false)">全部帖子</button>
        <button class="text-button" :class="{ 'feed-selected': following }" @click="selectFeed(true)">我关注的</button>
        <navigator v-if="activeSpace" class="feed-mine" :url="ownerPostsUrl">我的帖子</navigator>
        <navigator v-if="activeSpace" class="feed-publish" :url="routes.circleEditor">＋ 发布</navigator>
      </view>
      <view class="circle-chips">
        <view
          v-for="filter in filters"
          :key="filter.key"
          class="circle-chip"
          :class="{selected:category===filter.key}"
          @click="selectCategory(filter.key)"
        >
          {{ filter.label }}
        </view>
      </view>
      <view v-if="!activeSpace" class="circle-home-entries">
        <navigator
          class="circle-home-entry"
          :url="routes.circleEditor"
        >
          <view class="circle-home-symbol">＋</view><view class="grow"><view class="circle-title">发布</view><text class="circle-muted">分享资源与机会</text></view><text>›</text>
        </navigator>
        <navigator
          class="circle-home-entry"
          :url="routes.circleMine"
        >
          <view class="circle-home-symbol gold">▤</view><view class="grow"><view class="circle-title">我的帖子</view><text class="circle-muted">查看与管理</text></view><text>›</text>
        </navigator>
      </view>
      <RequestState
        :loading="loading"
        :error="error"
        :empty="!items.length"
        :empty-text="following ? '关注的商友暂无相关帖子' : '暂时没有相关帖子'"
        @retry="list.load()"
      />
      <view
        v-for="post in items"
        :key="post.id"
        class="circle-card"
        @click="navigate(routes.circleDetail+'?id='+post.id)"
      >
        <view v-if="activeSpace" class="space-byline">
          <view class="post-avatar-hit" @click.stop="openAuthor(post.author)">
            <image v-if="post.author?.avatarUrl" class="circle-avatar" :src="mediaUrl(post.author.avatarUrl)" mode="aspectFill" />
            <text v-else class="circle-avatar avatar-initial">{{ post.author?.displayName?.slice(0, 1) || '友' }}</text>
          </view>
          <view class="grow">
            <view class="post-name">{{ post.author?.displayName || '学友' }}</view>
            <view class="space-post-meta">
              <text v-if="post.author?.identityLabel">{{ post.author.identityLabel }}</text>
              <text>{{ postTime(post.createdAt) }}</text>
            </view>
          </view>
          <view class="space-post-tags">
            <text class="circle-tag">{{ postCategory(post) }}</text>
            <text v-if="post.state !== 'open'" class="ended-label">{{ stateLabel(post.state) }}</text>
          </view>
        </view>
        <view v-else class="circle-tag">{{ postCategory(post) }}</view>
        <view v-if="!activeSpace" class="circle-title home-title">{{ post.title }}</view>
        <view class="post-preview">
          <view class="post-text">
            <view v-if="activeSpace" class="circle-title home-title">{{ post.title }}</view>
            <view class="circle-copy home-summary">{{ post.body }}</view>
            <view v-if="post.location" class="post-location">
              <uni-icons type="location" size="26rpx" :color="activeSpace ? '#616D7D' : '#77857c'" />
              <text>{{ post.location }}</text>
            </view>
          </view>
          <image v-if="post.images[0] && thumbnail(post.images[0].url)" class="post-thumbnail" :src="thumbnail(post.images[0].url)" mode="aspectFill" @error="!activeSpace && scopedMedia.recover(post.images[0].url)" />
        </view>
        <view class="post-footer">
          <view v-if="!activeSpace" class="post-byline">
            <view class="post-avatar-hit" @click.stop="openAuthor(post.author)">
              <image v-if="post.author?.avatarUrl" class="circle-avatar" :src="mediaUrl(post.author.avatarUrl)" mode="aspectFill" />
              <text v-else class="circle-avatar avatar-initial">{{ post.author?.displayName?.slice(0, 1) || '友' }}</text>
            </view>
            <text class="post-name">{{ post.author?.displayName || '学友' }} <text v-if="post.author?.identityLabel" class="circle-muted">{{ post.author.identityLabel }}</text></text>
            <text v-if="post.state==='ended'" class="ended-label">{{ stateLabel(post.state) }}</text>
          </view>
          <CircleReadersEntry :post="post" />
          <text v-if="activeSpace" class="space-post-detail">查看详情 ›</text>
        </view>
      </view>
      <view v-if="activeSpace && items.length && !loadingMore && !moreError && !hasMore && !error" class="posts-end">已显示全部帖子</view>
      <ListMore v-else
        :loading="loadingMore"
        :error="moreError"
        :has-more="hasMore"
        :has-items="!!items.length"
        @retry="list.retryMore"
      />
    </view>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" @follow-change="refreshFollowFeed" />
  </view>
</template>
<style lang="scss">@import './circle.scss';</style>
<style scoped>
.circle-home-entry{line-height:1.45;text-align:left;font-weight:400}.circle-home-entry>view,.circle-home-entry>text{pointer-events:none}
.circle-home-hero{position:relative;height:250rpx;overflow:hidden;background:#eaf4ed}.circle-home-hero-image{position:absolute;right:0;top:0;width:65%;height:100%}.circle-home-hero-fade{position:absolute;inset:0;background:linear-gradient(90deg,#f2f8f3 15%,#f2f8f3dd 45%,#f2f8f300 80%)}.circle-home-hero-copy{position:relative;font-size:40rpx;line-height:1.5;padding:24rpx 40rpx;color:#124b35;letter-spacing:2rpx}.circle-home-hero-copy text{font-family:sans-serif;font-weight:400;font-size:23rpx;color:#7a8980;letter-spacing:0}.circle-home-line{height:4rpx;width:64rpx;background:#cba260;margin:16rpx 0 12rpx}.circle-home-entries{display:flex;gap:16rpx;margin-bottom:24rpx}.circle-home-entry{flex:1;min-width:0;background:#fff;border-radius:18rpx;padding:19rpx 16rpx;display:flex;align-items:center;gap:14rpx}.circle-home-entry .circle-title{font-size:30rpx}.circle-home-symbol{width:64rpx;height:64rpx;flex-shrink:0;border-radius:50%;background:#18573f;color:#fff;font-size:49rpx;text-align:center;line-height:59rpx}.circle-home-symbol.gold{background:#d5b268;font-size:40rpx}
.home-title { margin: 10rpx 0 14rpx; font-size: 36rpx; line-height: 1.38; }
.post-preview, .post-footer, .post-byline, .post-location { display: flex; align-items: center; }
.post-preview { align-items: flex-start; gap: 18rpx; }
.post-text { flex: 1; min-width: 0; }
.home-summary { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; line-height: 1.55; color: #435249; }
.post-thumbnail { width: 32%; max-width: 216rpx; height: 148rpx; flex: none; border-radius: 14rpx; }
.post-location { margin-top: 10rpx; gap: 6rpx; color: #69776e; font-size: 25rpx; }
.post-location text, .post-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.post-footer { justify-content: space-between; gap: 10rpx; margin-top: 18rpx; padding-top: 8rpx; border-top: 1rpx solid #dfe7e1; min-height: 68rpx; }
.post-byline { flex: 1; min-width: 0; gap: 10rpx; font-size: 27rpx; font-weight: 600; }
.post-byline .circle-avatar { width: 48rpx; height: 48rpx; }
.avatar-initial { text-align: center; line-height: 48rpx; color: #305e48; }
.ended-label { flex: none; color: #69776e; font-weight: 400; font-size: 23rpx; }
.post-avatar-hit { display: grid; flex: none; place-items: center; width: 68rpx; height: 68rpx; }
.circle-inbox { margin-bottom: 20rpx; padding: 14rpx 20rpx 8rpx; background: #eaf4ee; border-radius: 16rpx; color: #184c3a; }
.inbox-header { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; }
.inbox-heading { display: flex; align-items: center; gap: 10rpx; font-size: 24rpx; font-weight: 600; }
.inbox-count { padding: 2rpx 10rpx; border-radius: 30rpx; background: #d6eadd; white-space: nowrap; }
.inbox-view { flex: none; margin: 0; min-height: 64rpx; padding: 0 4rpx 0 12rpx; display: flex; align-items: center; gap: 8rpx; color: #184c3a; font-size: 24rpx; }
.inbox-swiper { height: 76rpx; }
.inbox-entry { display: flex; align-items: center; width: 100%; height: 100%; gap: 12rpx; text-align: left; padding: 0; background: transparent; font-size: 25rpx; color: #184c3a; }
.inbox-kind, .inbox-arrow { flex: none; font-weight: 600; }
.inbox-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #456455; }
.feed-selector { display: flex; gap: 20rpx; margin-bottom: 10rpx; }
.feed-selector .text-button { flex: none; min-height: 70rpx; padding: 0 8rpx; color: #5c7167; border-bottom: 4rpx solid transparent; border-radius: 0; }
.feed-selector .feed-selected { color: #184c3a; border-bottom-color: #25694e; font-weight: 600; }

/* 社群模式沿用平台的帖子、广告和已读逻辑，视觉样式限定在当前页。 */
.space-home { min-height: 100vh; background: #fdfdfc; color: #172832; }
.space-heading { display: flex; align-items: center; gap: 20rpx; padding: 10rpx 30rpx; min-height: 108rpx; background: #fff; border-top: 1rpx solid #edf0ee; }
.space-name, .space-status, .space-post-meta { line-height: 1.4; overflow-wrap: anywhere; }
.space-name { font-size: 28rpx; font-weight: 700; }
.space-status { margin-top: 2rpx; color: #616d7d; font-size: 25rpx; }
.space-switch { flex: none; display: flex; align-items: center; gap: 12rpx; min-height: 86rpx; padding: 0; color: #15533f; background: transparent; font-size: 28rpx; }
.switch-icon { width: 34rpx; height: 34rpx; }
.space-home .circle-home-hero { background: #edf5f1; }
.space-home .circle-home-hero-image { width: 100%; }
.space-home .circle-home-hero-fade { background: linear-gradient(90deg, rgba(237,245,241,.9), transparent 65%); }
.space-home .circle-home-hero-copy { display: flex; flex-direction: column; justify-content: center; height: 100%; padding: 0 38rpx; gap: 13rpx; font-size: 39rpx; line-height: 1.4; font-weight: 700; color: #172832; letter-spacing: 0; }
.space-hero-caption { color: #15533f; font-size: 28rpx; font-weight: 400; }
.space-links { display: flex; padding: 0 10rpx; background: #fff; }
.space-link { display: flex; flex: 1; flex-direction: column; justify-content: center; align-items: center; min-width: 0; gap: 10rpx; min-height: 150rpx; padding: 16rpx 0; color: #172832; background: transparent; font-size: 26rpx; }
.space-icon { width: 50rpx; height: 50rpx; }
.space-home .circle-page { padding: 0 0 calc(24rpx + env(safe-area-inset-bottom)); min-height: 0; background: #fdfdfc; color: #172832; }
.space-home .circle-inbox { display: flex; align-items: center; flex-wrap: wrap; margin: 0 28rpx 36rpx; padding: 0; background: #edf5f1; color: #15533f; }
.space-inbox-link, .space-inbox-all { display: flex; align-items: center; justify-content: center; padding: 0; min-height: 76rpx; background: transparent; }
.space-inbox-link { padding: 0 18rpx 0 22rpx; color: #15533f; font-size: 25rpx; font-weight: 600; gap: 14rpx; }
.space-bell { position: relative; line-height: 1; }
.space-bell::after { content: ''; position: absolute; top: -2rpx; right: 0; border-radius: 50%; width: 10rpx; height: 10rpx; border: 2rpx solid #edf5f1; background: #f16a3b; }
.space-inbox-all { width: 68rpx; font-size: 42rpx; color: #616d7d; }
.space-home .inbox-swiper { flex: 1; min-width: 0; }
.space-home .inbox-entry { color: #15533f; gap: 10rpx; }
.space-home .inbox-kind { font-weight: 400; }
.space-home .inbox-summary { color: #15533f; }
.space-home .inbox-retry { width: 100%; min-height: 76rpx; color: #15533f; }
.space-home .feed-selector { align-items: center; margin: 0 28rpx 22rpx; gap: 22rpx; }
.space-home .feed-selector .text-button, .feed-mine, .feed-publish { display: flex; align-items: center; justify-content: center; padding: 0; min-height: 86rpx; border: none; font-size: 28rpx; color: #616d7d; white-space: nowrap; }
.space-home .feed-selector .feed-selected { position: relative; color: #15533f; font-size: 30rpx; font-weight: 700; }
.space-home .feed-selected::after { content: ''; position: absolute; top: auto; bottom: 0; left: 20%; right: auto; width: 60%; height: 6rpx; transform: none; border-radius: 4rpx; background: #15533f; }
.feed-mine { margin-left: auto; color: #15533f; }
.feed-publish { min-width: 154rpx; min-height: 68rpx; color: #fff; font-weight: 600; background: #15533f; border-radius: 14rpx; }
.space-home .circle-chips { gap: 14rpx; padding: 0 28rpx 4rpx; margin: 0; }
.space-home .circle-chip { flex: 0 0 auto; padding: 10rpx 17rpx; line-height: 1.4; color: #172832; font-size: 25rpx; background: #f5f8f7; border-radius: 12rpx; white-space: nowrap; }
.space-home .circle-chip.selected { background: #edf5f1; color: #15533f; font-weight: 700; }
.space-home .circle-card { margin: 20rpx 28rpx; padding: 26rpx 22rpx; border: 1rpx solid #ecefeb; border-radius: 18rpx; }
.space-byline { display: flex; align-items: center; gap: 16rpx; }
.space-byline .post-avatar-hit, .space-byline .circle-avatar { height: 76rpx; width: 76rpx; }
.space-byline .avatar-initial { background: #edf5f1; line-height: 76rpx; color: #15533f; }
.space-byline .post-name { font-size: 30rpx; font-weight: 600; line-height: 1.4; }
.space-post-meta { display: flex; flex-wrap: wrap; gap: 0 20rpx; margin-top: 2rpx; color: #616d7d; font-size: 24rpx; }
.space-post-tags { display: flex; flex-direction: column; align-items: flex-end; gap: 5rpx; }
.space-post-tags .ended-label { color: #616d7d; }
.space-home .circle-tag { background: #edf5f1; color: #15533f; border-radius: 10rpx; padding: 6rpx 14rpx; font-size: 23rpx; line-height: 1.45; }
.space-home .post-preview { margin-top: 30rpx; gap: 24rpx; }
.space-home .home-title { margin: 0 0 12rpx; font-size: 31rpx; line-height: 1.4; color: #172832; font-weight: 700; overflow-wrap: anywhere; }
.space-home .home-summary { font-size: 27rpx; line-height: 1.5; color: #172832; overflow-wrap: anywhere; }
.space-home .post-thumbnail { width: 178rpx; height: 178rpx; border-radius: 16rpx; background: #edf5f1; }
.space-home .post-location { color: #616d7d; font-size: 24rpx; }
.space-home .post-footer { border: none; margin-top: 14rpx; padding: 0; }
.space-post-detail { margin-left: auto; color: #15533f; font-size: 26rpx; }
.posts-end { text-align: center; padding: 18rpx 0; color: #616d7d; font-size: 24rpx; }
</style>
