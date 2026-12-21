<script setup lang="ts">
import { activeSpace } from '@/services/space-context'
import { useScopedMedia } from '@/services/scoped-media'
import TabHeader from '@/components/base/TabHeader.vue'
import { usePlatformBrand } from '@/services/platform-brand'
import HomeAdvertising from '@/components/business/HomeAdvertising.vue'
import { usePageShare } from '@/services/wechat/page-share'
import { ref, watch } from 'vue'
import { useSessionStore } from '@/stores/session'
import { onShareAppMessage, onShareTimeline, onShow, onHide, onUnload, onReachBottom, onPullDownRefresh, onTabItemTap } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { CircleInboxItem, CirclePost } from '@/services/api/types'
import { routes, navigate, requireProfile } from '@/services/navigation'
import { mediaUrl } from '@/services/api/environment'
import { useCircleList, circleCategories, categoryLabel, subtypeLabel, stateLabel } from '@/services/circle'
import { circleNoticeLabels, openCircleNotice, waitForCircleNoticeReads } from '@/services/circle-inbox'
import CircleReadersEntry from '@/components/business/CircleReadersEntry.vue'
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'

const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
onTabItemTap(closeAvatar)
const adActive = ref(false), adRefresh = ref(0)
const brand = usePlatformBrand()
const scopedMedia = useScopedMedia()
onShow(() => { adActive.value = true }); onHide(() => { adActive.value = false }); onUnload(() => { adActive.value = false })
onPullDownRefresh(() => { adRefresh.value++ })

const category = ref('all'), filters = [{ key: 'all', label: '全部' }, ...circleCategories]
const following = ref(false)
const list = useCircleList<CirclePost>(offset => api.circlePosts({ ...(activeSpace.value ? {communityId:activeSpace.value.id} : {}), offset, category: category.value, following: following.value }))
const { items, loading, loadingMore, error, moreError, hasMore } = list
function selectCategory(key: string) { if (category.value === key) return; category.value = key; void list.load() }
let visible = false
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
watch(() => [session.token, session.epoch], () => {
  feedRevision++
  following.value = false
  inbox.value = []; unreadTotal.value = 0; inboxError.value = ''; inboxVersion++
  if (visible) { void list.load(); void loadInbox() }
}, { flush: 'sync' })
watch(() => session.member?.profileComplete, () => { if (visible) void loadInbox() })
watch(() => activeSpace.value?.id, () => {
  feedRevision++; following.value = false; list.clear(); scopedMedia.reset()
  if (visible) void list.load()
}, { flush:'sync' })
onShow(() => { visible = true; if (activeSpace.value) list.clear(); void list.refresh(); void loadInbox() })
onHide(() => { visible = false; feedRevision++; inboxVersion++; list.pause() })
onUnload(() => { visible = false; feedRevision++; inboxVersion++; list.clear() })
onReachBottom(() => list.load(true))
onPullDownRefresh(() => { void list.load(); void loadInbox() })
const { shareError, shareBusy, retryShare, shareMessage, shareTimeline } = usePageShare(() => ({path: routes.circle, title: '有聚点学友圈'}), true)
onShareAppMessage(shareMessage)
onShareTimeline(shareTimeline)
</script>
<template>
  <view class="circle-home">
    <TabHeader :title="brand.tabNames.circle" subtitle="商友连接 资源共享" />
    <view v-if="activeSpace" style="padding:24rpx;color:#16543d" @click="navigate(routes.spaces)">{{ activeSpace.name }} · 切换社群 ›</view>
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
          src="/static/huiju/circle-park.jpg"
          mode="aspectFill"
        />
        <view class="circle-home-hero-fade" />
        <view class="circle-home-hero-copy serif"><view>连接园区伙伴，</view><view>共享资源机会</view><view class="circle-home-line" /><text>资源互通 · 合作共赢 · 园区更好</text></view>
      </view>
    </HomeAdvertising>
    <view class="circle-page">
      <view v-if="unreadTotal || inboxError" class="circle-inbox">
        <view class="inbox-header">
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
              <text class="inbox-arrow">›</text>
            </button>
          </swiper-item>
        </swiper>
        <button v-if="inboxError" class="text-button" @click="loadInbox">重试未读动态</button>
      </view>
      <view class="feed-selector">
        <button class="text-button" :class="{ 'feed-selected': !following }" @click="selectFeed(false)">全部帖子</button>
        <button class="text-button" :class="{ 'feed-selected': following }" @click="selectFeed(true)">我关注的</button>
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
      <view class="circle-home-entries">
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
        <view class="circle-tag">{{ categoryLabel(post.category) }}{{ post.subtype ? ' · '+subtypeLabel(post.subtype) : '' }}</view>
        <view class="circle-title home-title">{{ post.title }}</view>
        <view class="post-preview">
          <view class="post-text">
            <view class="circle-copy home-summary">{{ post.body }}</view>
            <view v-if="post.location" class="post-location">
              <uni-icons type="location" size="26rpx" color="#77857c" />
              <text>{{ post.location }}</text>
            </view>
          </view>
          <image v-if="post.images[0]" class="post-thumbnail" :src="scopedMedia.source(post.images[0].url)" @error="scopedMedia.recover(post.images[0].url)" mode="aspectFill" />
        </view>
        <view class="post-footer">
          <view class="post-byline">
            <button v-if="post.author" class="post-avatar-hit" aria-label="头像功能区" @click.stop="post.author && openAvatar({ ...post.author, memberId: post.author.id })">
              <image v-if="post.author.avatarUrl" class="circle-avatar" :src="mediaUrl(post.author.avatarUrl)" mode="aspectFill" />
              <text v-else class="circle-avatar avatar-initial">{{ post.author.displayName?.slice(0, 1) || '友' }}</text>
            </button>
            <text class="post-name">{{ post.author?.displayName || '学友' }} <text v-if="post.author?.identityLabel" class="circle-muted">{{ post.author.identityLabel }}</text></text>
            <text v-if="post.state==='ended'" class="ended-label">{{ stateLabel(post.state) }}</text>
          </view>
          <CircleReadersEntry :post="post" />
        </view>
      </view>
      <ListMore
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
.post-avatar-hit { margin: 0; padding: 0; display: flex; align-items: center; justify-content: center; flex: none; width: 68rpx; height: 68rpx; background: transparent; }
.post-avatar-hit::after { border: 0; }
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
</style>
