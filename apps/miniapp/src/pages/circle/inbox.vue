<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onPullDownRefresh, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app'
import ListMore from '@/components/base/ListMore.vue'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import { api } from '@/services/api'
import type { CircleInboxItem } from '@/services/api/types'
import { useCircleList } from '@/services/circle'
import { circleNoticeLabels, openCircleNotice, waitForCircleNoticeReads } from '@/services/circle-inbox'
import { loginPage, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const canView = computed(() => !!session.token && !!session.member?.profileComplete)
const total = ref(0)
let visible = false
let generation = 0

const list = useCircleList<CircleInboxItem>(async offset => {
  const request = generation, token = session.token, epoch = session.epoch
  const current = () => visible && request === generation && token === session.token && epoch === session.epoch && canView.value
  if (!offset) await waitForCircleNoticeReads()
  if (!current()) return { items: [], total: 0, hasMore: false }
  const page = await api.circleInbox(offset)
  if (current()) total.value = page.total
  return page
})
const { items, loading, loadingMore, error, moreError, hasMore, ready } = list

function loadFirst() {
  generation++
  total.value = 0
  if (visible && canView.value) return list.load()
  list.clear()
  uni.stopPullDownRefresh()
}

watch(() => [session.token, session.epoch, canView.value], () => { void loadFirst() }, { flush: 'sync' })
onShow(() => { visible = true; void loadFirst() })
onHide(() => { visible = false; generation++; list.pause() })
onUnload(() => { visible = false; generation++; list.clear() })
onReachBottom(() => { if (visible && canView.value) void list.load(true) })
onPullDownRefresh(loadFirst)
</script>

<template>
  <view class="circle-page circle-inbox-list">
    <PageReturn />
    <view v-if="!canView" class="circle-card">
      <view>完善资料后查看未读动态</view>
      <button class="text-button" @click="loginPage(routes.circleInbox)">完善资料</button>
    </view>
    <template v-else>
      <view v-if="ready && total" class="inbox-total">{{ total }} 条未读</view>
      <RequestState :loading="loading" :error="error" :empty="ready && !items.length" empty-text="没有未读动态" @retry="loadFirst" />
      <button v-for="item in items" :key="item.id" class="inbox-row" @click="openCircleNotice(item)">
        <text class="circle-tag">{{ circleNoticeLabels[item.kind] }}</text>
        <text class="inbox-subject">{{ item.summary }}</text>
        <text class="inbox-arrow" aria-hidden="true">›</text>
      </button>
      <ListMore :loading="loadingMore" :error="moreError" :has-more="hasMore" :has-items="!!items.length" @retry="list.retryMore" />
    </template>
  </view>
</template>

<style lang="scss">
@import './circle.scss';
.circle-inbox-list .inbox-total{color:#527365;font-size:26rpx;margin:4rpx 4rpx 18rpx}
.circle-inbox-list .inbox-row{display:flex;align-items:center;gap:16rpx;width:100%;min-height:96rpx;padding:20rpx 22rpx;margin:0 0 16rpx;background:#fff;border-radius:18rpx;color:#163d30;text-align:left;line-height:1.5}
.circle-inbox-list .inbox-row::after{border:0}
.circle-inbox-list .inbox-row .circle-tag,.circle-inbox-list .inbox-arrow{flex:none}
.circle-inbox-list .inbox-subject{flex:1;min-width:0;font-size:29rpx;overflow-wrap:anywhere}
.circle-inbox-list .inbox-arrow{color:#598372;font-size:35rpx}
</style>
