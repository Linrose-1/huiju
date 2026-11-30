<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { onHide, onLoad, onPullDownRefresh, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app'
import AvatarActions from '@/components/business/AvatarActions.vue'
import ListMore from '@/components/base/ListMore.vue'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import { api, errorMessage } from '@/services/api'
import { mediaUrl } from '@/services/api/environment'
import { useAvatarArea } from '@/services/avatar-area'
import { useCircleList } from '@/services/circle'
import { markCircleNoticeRead } from '@/services/circle-inbox'
import { loginPage, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'

type FriendRequest = Awaited<ReturnType<typeof api.friendRequests>>['items'][number]
const session = useSessionStore()
const { avatarTarget, avatarRevision, avatarVisible, openAvatar, closeAvatar } = useAvatarArea()
const requestId = ref('')
const pending = ref('')
const actionError = ref('')
const scrolledToRequest = ref(false)
let generation = 0
let visible = false
const list = useCircleList<FriendRequest>(offset => api.friendRequests(offset, requestId.value || undefined))
const { items, loading, loadingMore, error, moreError, hasMore } = list
const returnUrl = () => routes.friendRequests + (requestId.value ? '?requestId=' + encodeURIComponent(requestId.value) : '')

async function load() {
  const current = generation
  await list.refresh()
  if (!visible || current !== generation || error.value || scrolledToRequest.value) return
  const targeted = items.value.find(item => item.id === requestId.value)
  if (!targeted) return
  scrolledToRequest.value = true
  await nextTick()
  if (!visible || current !== generation) return
  if (targeted.isRead) return
  try {
    await markCircleNoticeRead(() => api.readFriendRequest(targeted.id))
    if (visible && current === generation) targeted.isRead = true
  } catch (e) {
    if (visible && current === generation) {
      actionError.value = errorMessage(e)
      scrolledToRequest.value = false
    }
  }
}

async function respond(item: FriendRequest, accept: boolean) {
  if (pending.value) return
  const current = generation
  pending.value = item.id
  actionError.value = ''
  try {
    await api.respondFriendRequest(item.id, accept)
    if (!visible || current !== generation) return
    uni.showToast({ title: accept ? '已成为好友' : '已拒绝', icon: 'none' })
    await load()
  } catch (e) { if (visible && current === generation) actionError.value = errorMessage(e) }
  finally { if (current === generation) pending.value = '' }
}
function clear() {
  generation++
  list.clear()
  pending.value = ''
  actionError.value = ''
  scrolledToRequest.value = false
}
watch(() => [session.token, session.epoch, session.member?.profileComplete], () => { clear(); if (visible && session.member?.profileComplete) void load() })
onLoad(options => { requestId.value = String(options?.requestId ?? '') })
onShow(() => { visible = true; if (session.member?.profileComplete) void load() })
onHide(() => { visible = false; generation++; pending.value = ''; list.pause() })
onUnload(clear)
onPullDownRefresh(async () => { if (session.member?.profileComplete) await load(); uni.stopPullDownRefresh() })
onReachBottom(() => { if (session.member?.profileComplete) void list.load(true) })
</script>

<template>
  <view class="page-pad requests-page">
    <PageReturn />
    <view v-if="!session.member?.profileComplete" class="card requests-gate">
      <view>完善资料后处理好友申请</view>
      <button class="text-button" @click="loginPage(returnUrl())">完善资料</button>
    </view>
    <template v-else>
      <RequestState
        :loading="loading"
        :error="error"
        :empty="!items.length"
        :empty-text="requestId ? '这条好友申请已处理或不可查看' : '暂无待处理的好友申请'"
        @retry="load"
      />
      <view v-for="item in items" :key="item.id" class="card request-card">
        <view class="request-person">
          <button class="request-avatar" aria-label="打开头像功能区" @click="openAvatar(item)">
            <image v-if="item.avatarUrl" :src="mediaUrl(item.avatarUrl)" mode="aspectFill" />
            <text v-else>{{ item.displayName?.slice(0, 1) || '友' }}</text>
          </button>
          <view class="request-name">{{ item.displayName || '商友' }}</view>
          <text v-if="!item.isRead" class="unread-dot">未读</text>
        </view>
        <view class="request-actions">
          <button class="secondary" :disabled="!!pending" @click="respond(item, false)">拒绝</button>
          <button class="primary" :disabled="!!pending" :loading="pending === item.id" @click="respond(item, true)">同意</button>
        </view>
      </view>
      <view v-if="actionError" class="error">{{ actionError }}</view>
      <ListMore :loading="loadingMore" :error="moreError" :has-more="hasMore" :has-items="!!items.length && !requestId" @retry="list.retryMore" />
    </template>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>

<style scoped>
.requests-page{min-height:100vh;background:#f4f9f7}.requests-gate,.request-card{padding:24rpx;margin-bottom:18rpx}.request-person,.request-actions{display:flex;align-items:center;gap:16rpx}.request-avatar{width:82rpx;height:82rpx;padding:0;margin:0;border-radius:50%;overflow:hidden;background:#e7f0e9;color:#366553;display:flex;align-items:center;justify-content:center;flex:none}.request-avatar::after{border:0}.request-avatar image{height:100%;width:100%}.request-name{flex:1;min-width:0;font-weight:650;overflow-wrap:anywhere}.unread-dot{font-size:24rpx;color:#176d50}.request-actions{justify-content:flex-end;margin-top:18rpx}.request-actions button{margin:0;min-height:76rpx;min-width:146rpx;font-size:26rpx}
</style>
