<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onPageScroll } from '@dcloudio/uni-app'
import { api } from '@/services/api'
import type { Discovery, MyRequests } from '@/services/api/types'
import { navigate, requireProfile, routes } from '@/services/navigation'
import { spaceIcon, useSpaceList } from './space-list'

type Group = Discovery['items'][number]
type Application = MyRequests['items'][number]
const names = { free: '自由加入', review: '审核加入', invitation: '仅限邀请' }
const states = { pending: '待审核', approved: '已通过', rejected: '未通过' }
const tips = {
  pending: '管理员审核通过后才会加入。',
  approved: '查看社群详情，核对当前加入情况。',
  rejected: '可在社群详情中查看最新加入方式。',
}
const mine = ref(false), search = ref(''), code = ref(''), query = ref(''), focusCode = ref(false)
onLoad(options => {
  mine.value = options?.tab === 'applications' || options?.tab === 'requests'
  focusCode.value = options?.tab === 'invite'
})
const { rows, busy, more, error, loaded, load, rememberScroll } = useSpaceList<Group | Application>(async (offset, current, limit) => {
  if (!mine.value) return api.discover(query.value, offset, limit)
  if (!offset && (!await requireProfile(routes.discoverGroups + '?tab=applications') || !current())) return
  return api.myRequests(offset, limit)
}, item => item.id, () => {
  code.value = search.value = query.value = ''
  focusCode.value = false
})
onPageScroll(event => rememberScroll(event.scrollTop))
const groups = computed(() => rows.value.filter((row): row is Group => 'join' in row))
const applications = computed(() => rows.value.filter((row): row is Application => 'state' in row))
function change(next: boolean) {
  if (mine.value === next) return
  mine.value = next
  focusCode.value = false
  search.value = query.value
  void load()
}
function submitSearch() {
  if (mine.value || (busy.value && search.value.trim() === query.value)) return
  query.value = search.value.trim()
  void load()
}
function previewInvite() {
  const scene = code.value.trim()
  if (!/^i[a-f0-9]{24}$/.test(scene)) {
    uni.showToast({ title: '请核对社群邀请码', icon: 'none' })
    return
  }
  navigate(routes.joinGroup + '?scene=' + scene)
}
function applicationDate(iso: string) {
  const time = Date.parse(iso)
  return Number.isFinite(time) ? new Date(time + 8 * 3600000).toISOString().slice(0, 10) : '—'
}
function viewApplication(item: Application) {
  // An approval is a historical decision. The detail page checks current membership.
  if (!item.communityId) navigate(routes.spaces)
  else navigate(routes.joinGroup + '?id=' + item.communityId + (item.state !== 'rejected' ? '&from=applications' : ''))
}
</script>

<template>
  <view class="tabs">
    <button class="tab" :class="{ selected: !mine }" @click="change(false)">开放社群</button>
    <button class="tab" :class="{ selected: mine }" @click="change(true)">我的入群申请</button>
  </view>
  <view class="spaces-page journey">
    <template v-if="!mine">
      <view class="wide">
        <view class="line search-field stretch">
          <image class="search-icon" src="/static/self-ui/search.png" />
          <input v-model="search" class="stretch search-input" placeholder-style="color:#616d7d" :maxlength="64" placeholder="输入社群名称" confirm-type="search" @confirm="submitSearch" />
          <button v-if="search" class="clear-field" aria-label="清空搜索" @click="search = ''; submitSearch()">×</button>
        </view>
        <button class="green-btn find" @click="submitSearch">搜索</button>
      </view>
      <view class="surface invite-box">
        <view class="line hd"><image class="icon" src="/static/self-ui/qr.png" />有社群邀请码？</view>
        <view class="wide">
          <view class="line search-field stretch">
            <image class="search-icon" src="/static/self-ui/search.png" />
            <input v-model="code" class="stretch search-input" :focus="focusCode" :maxlength="64" placeholder-style="color:#616d7d" placeholder="输入社群邀请码" confirm-type="go" @blur="focusCode = false" @confirm="previewInvite" />
          </view>
          <button class="outline-btn preview" @click="previewInvite">查看邀请</button>
        </view>
      </view>
      <view class="wide heading">
        <view class="hd">{{ query ? '搜索结果' : '可发现的社群' }}</view>
        <view class="help">仅列出开放社群</view>
      </view>
      <view v-if="groups.length" class="surface open-list">
        <view v-for="item in groups" :key="item.id" class="wide group-item" role="button" hover-class="touching" @click="navigate(routes.joinGroup + '?id=' + item.id)">
          <view class="mark"><image class="emblem" :src="spaceIcon(item.name)" /></view>
          <view class="stretch">
            <view class="hd">{{ item.name }}</view>
            <view class="description">{{ names[item.join] }}</view>
          </view>
          <view class="detail help">查看详情<image class="caret" src="/static/self-ui/right.png" /></view>
        </view>
      </view>
    </template>
    <template v-else>
      <view v-for="item in applications" :key="item.id" class="surface application" role="button" hover-class="touching" @click="viewApplication(item)">
        <view class="wide">
          <view class="hd stretch">{{ item.name }}</view>
          <view class="badge" :class="item.state">
            <image v-if="item.state !== 'rejected'" class="state-mark" :src="item.state === 'approved' ? '/static/self-ui/check.png' : '/static/self-ui/clock.png'" />
            <text v-else class="cross">×</text>{{ states[item.state] }}
          </view>
        </view>
        <view class="description">提交于 {{ applicationDate(item.createdAt) }}</view>
        <view class="help wide explanation">{{ tips[item.state] }}<image class="caret" src="/static/self-ui/right.png" /></view>
      </view>
    </template>
    <view v-if="busy" class="footnote">{{ loaded ? '正在加载更多…' : '正在加载…' }}</view>
    <button v-else-if="error" class="link-btn retry" @click="load(loaded)">{{ error }} · 重试</button>
    <button v-else-if="more" class="link-btn" @click="load(true)">加载更多</button>
    <view v-else-if="loaded && !rows.length" class="surface no-content">
      <image src="/static/self-ui/empty.png" mode="aspectFit" />
      <view class="hd">{{ mine ? '暂无入群申请' : query ? '没有找到匹配的开放社群' : '暂无开放社群' }}</view>
      <button v-if="mine" class="link-btn" @click="change(false)">去发现社群</button>
      <button v-else-if="query" class="link-btn" @click="search = ''; submitSearch()">查看全部开放社群</button>
    </view>
    <view v-else-if="loaded" class="footnote">{{ mine ? '已显示全部申请' : query ? '已显示全部搜索结果' : '查看详情后，由你确认是否加入。' }}</view>
  </view>
</template>

<style scoped src="./spaces.css"></style>
<style scoped>
.tabs { display: flex; background: #fff; align-items: center; min-height: 94rpx; border-bottom: 1rpx solid #edf0ee; }
.tab { flex: 1; font-size: 31rpx; color: #616d7d; padding: 24rpx 0; border-radius: 0; background: #fff; position: relative; }
.selected { color: #15533f; font-weight: 600; }
.selected::before { content: ''; position: absolute; bottom: 0; left: 50%; transform: translateX(-50%); width: 68rpx; height: 7rpx; border-radius: 4rpx; background: #15533f; }
.spaces-page { min-height: calc(100vh - 94rpx); }
.find { width: 124rpx; }
.invite-box { margin-top: 26rpx; }
.invite-box .hd { font-size: 30rpx; margin-bottom: 26rpx; color: #15533f; }
.journey .preview { padding: 0 24rpx; font-size: 28rpx; }
.heading { margin: 38rpx 0 22rpx; }
.open-list { padding: 0 28rpx; }
.group-item { min-height: 142rpx; padding: 24rpx 0; gap: 22rpx; }
.group-item + .group-item { border-top: 1rpx solid #edf0ee; }
.detail { display: flex; align-items: center; gap: 8rpx; color: #15533f; font-size: 27rpx; }
.application + .application { margin-top: 24rpx; }
.application { padding: 32rpx 28rpx; }
.application .description { margin-top: 14rpx; }
.explanation { margin-top: 20rpx; }
.badge { display: flex; align-items: center; gap: 12rpx; min-width: 146rpx; justify-content: center; font-size: 24rpx; font-weight: 600; }
.rejected { color: #b14e32; background: #fff1ec; }
.cross { line-height: 32rpx; font-size: 40rpx; font-weight: 400; }
.state-mark { width: 32rpx; height: 32rpx; }
.no-content { padding: 48rpx 12rpx; text-align: center; }
.no-content image { width: 140rpx; height: 140rpx; margin-bottom: 20rpx; }
.no-content .hd { font-size: 30rpx; }
</style>
