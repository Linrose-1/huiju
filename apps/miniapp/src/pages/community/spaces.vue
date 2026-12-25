<script setup lang="ts">
/* global setTimeout: readonly, clearTimeout: readonly */
import { computed, ref } from 'vue'
import { onHide, onPageScroll, onPullDownRefresh, onUnload } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { Space } from '@/services/api/types'
import { activeSpace, selectSpace } from '@/services/space-context'
import { navigate, requireProfile, routes } from '@/services/navigation'
import { spaceIcon, useSpaceList } from './space-list'
import { spaceRole } from '@/components/business/space-icon'

const entering = ref(''), selected = ref<Space>()
const search = ref(''), query = ref(''), total = ref<number>()
let searchTimer: ReturnType<typeof setTimeout> | undefined
let navigation = 0
const manageSubtitle = ref('')
const officeError = ref(false)
let officeRequest: symbol | undefined
const openingEntry = ref('')
const openingError = ref(false)
let openingRequest: symbol | undefined

function resetEntries() {
  officeRequest = undefined
  manageSubtitle.value = ''
  officeError.value = false
  openingRequest = undefined
  openingEntry.value = ''
  openingError.value = false
}

// 管理授权独立于已加入列表。搜索和追加不重复加载，返回、刷新及换号重新核权。
async function loadOffice() {
  if (officeRequest) return
  const request = Symbol()
  officeRequest = request
  officeError.value = false
  const [offices, roster] = await Promise.allSettled([api.offices(), api.communityAccess()])
  if (request !== officeRequest) return
  // 旧学加名单和工作台分别授权。只看学加名单的用户也要能进入，但不能借此取得其他权限。
  const items = offices.status === 'fulfilled' ? offices.value.items : []
  if (items.some(item => item.permissions.length)) {
    manageSubtitle.value = items.some(({ permissions }) =>
      permissions.includes('members.list') && permissions.includes('board.entry')
    ) ? '管会员、看数据' : '处理社群工作'
  } else if (roster.status === 'fulfilled' && roster.value.canViewRoster) {
    manageSubtitle.value = roster.value.canRecognizeMembers ? '管理学加社群会员' : '查看学加社群成员名单'
  } else if (offices.status === 'rejected' || roster.status === 'rejected') {
    officeRequest = undefined
    officeError.value = true
  }
}

async function loadOpening() {
  if (openingRequest) return
  const request = Symbol()
  openingRequest = request
  openingError.value = false
  try {
    const { items, enabled } = await api.openings(0, 1)
    if (request !== openingRequest) return
    openingEntry.value = items.length ? '我的社群开通记录' : enabled ? '创建我的社群' : ''
  } catch {
    if (request !== openingRequest) return
    openingRequest = undefined
    openingError.value = true
  }
}

function hide() {
  resetEntries()
  clearTimeout(searchTimer)
  search.value = query.value
  navigation++
  entering.value = ''
  selected.value = undefined
  total.value = undefined
}
onHide(hide)
onUnload(hide)
onPullDownRefresh(resetEntries)
const { rows, busy, error, loaded, more, load, rememberScroll } = useSpaceList<Space>(async (offset, current, limit) => {
  if (!offset) {
    selected.value = undefined
    total.value = undefined
    if (!await requireProfile(routes.spaces) || !current()) return
    if (!officeError.value) void loadOffice()
    if (!openingError.value) void loadOpening()
  }
  const page = await api.spaces(offset, query.value, limit)
  if (!current()) return
  total.value = page.total
  if (offset || query.value) return page
  // The active community may have been joined long before the first page of results.
  const id = activeSpace.value?.id
  if (id) {
    let item = page.items.find(item => item.id === id)
    if (!item) {
      try { item = await api.space(id) }
      catch (e) {
        if (!(e instanceof ApiError && [403, 404].includes(e.status))) throw e
      }
    }
    if (current() && activeSpace.value?.id === id) {
      selected.value = item
      selectSpace(item)
    }
  }
  return page
}, item => item.id, () => {
  query.value = ''
  hide()
})
onPageScroll(event => rememberScroll(event.scrollTop))
const others = computed(() => rows.value.filter(row => row.id !== selected.value?.id))
const groups = computed(() => loaded.value && selected.value ? [selected.value, ...others.value] : others.value)
const empty = computed(() => loaded.value && !query.value && !groups.value.length)

function submitSearch() {
  clearTimeout(searchTimer)
  const keyword = search.value.trim()
  if (keyword === query.value && !error.value) return
  query.value = keyword
  void load()
}
function queueSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(submitSearch, 300)
}

async function enter(item?: Space) {
  if (entering.value) return
  const turn = ++navigation
  entering.value = item?.id || 'platform'
  try {
    const fresh = item ? await api.space(item.id) : undefined
    if (turn !== navigation) return
    const previous = activeSpace.value
    selectSpace(fresh)
    uni.switchTab({
      url: routes.circle,
      fail: () => {
        if (turn !== navigation) return
        selectSpace(previous)
        uni.showToast({ title: '暂时无法打开首页', icon: 'none' })
      },
      complete: () => { if (turn === navigation) entering.value = '' },
    })
  } catch (e) {
    if (turn !== navigation) return
    entering.value = ''
    uni.showToast({ title: errorMessage(e), icon: 'none' })
    if (e instanceof ApiError && [403, 404].includes(e.status)) void load()
  }
}
</script>

<template>
  <view class="spaces-page journey">
    <view v-if="empty" class="surface blank">
      <view class="mark"><image class="emblem" src="/static/self-ui/group.png" /></view>
      <view class="blank-title">还没有加入社群</view>
      <view class="help">有邀请码？先查看社群详情，再决定是否加入。</view>
      <button class="green-btn" @click="navigate(routes.discoverGroups)">发现社群</button>
      <button class="link-btn" @click="navigate(routes.discoverGroups + '?tab=invite')">输入社群邀请码</button>
    </view>
    <template v-else>
      <view class="line search-field">
        <image class="search-icon" src="/static/self-ui/search.png" />
        <input v-model="search" class="stretch search-input" :maxlength="80" placeholder="搜索我加入的社群"
          placeholder-style="color:#616d7d" confirm-type="search" @input="queueSearch" @confirm="submitSearch" />
        <button v-if="search" class="clear-field" aria-label="清空搜索" @click="search = ''; submitSearch()">×</button>
      </view>
      <view class="wide section">
        <view class="hd stretch">{{ query ? '搜索结果' : '已加入的社群' }}<text v-if="loaded && total != null">（{{ total }}）</text></view>
        <button v-if="activeSpace" class="link-btn" :loading="entering === 'platform'" @click="enter()">
          <image class="icon" src="/static/self-ui/switch.png" />返回平台
        </button>
      </view>
      <view v-if="groups.length" class="surface joined-list">
        <view v-for="item in groups" :key="item.id" class="wide group-item">
          <view class="line stretch open-group" role="button" :aria-label="'进入' + item.name" hover-class="touching" @click="enter(item)">
            <view class="mark emblem-box"><image class="emblem" :src="spaceIcon(item.name)" mode="aspectFit" /></view>
            <view class="stretch">
              <view class="hd">{{ item.name }}</view>
              <view v-if="item.registered && (item.titleNames?.length || item.titles.length)" class="description titles">{{ spaceRole(item) }}</view>
              <view class="badges">
                <view class="badge neutral">{{ item.registered ? '正式在册会员' : '普通成员' }}</view>
                <view v-if="entering === item.id" class="badge">正在进入…</view>
                <view v-else-if="activeSpace?.id === item.id" class="badge">当前浏览</view>
              </view>
            </view>
          </view>
          <button class="link-btn detail" :aria-label="item.name + '详情'" @click="navigate(routes.joinGroup + '?id=' + item.id)">
            详情<view class="arrow" />
          </button>
        </view>
      </view>
      <view v-else-if="query && loaded" class="surface no-match">
        <view class="help">没有找到匹配的已加入社群</view>
        <button class="link-btn" @click="search = ''; submitSearch()">查看全部已加入的社群</button>
      </view>
      <view v-if="busy" class="footnote">{{ loaded ? '正在加载更多…' : '正在加载社群…' }}</view>
      <button v-else-if="error" class="link-btn retry" @click="load(loaded)">{{ error }} · 重试</button>
      <button v-else-if="more" class="link-btn more" @click="load(true)">加载更多社群</button>
    </template>
    <view class="surface entry-list">
      <view v-if="manageSubtitle" class="wide entry" role="button" hover-class="touching" @click="navigate(routes.communityManagement)">
        <image class="entry-icon" src="/static/self-ui/briefcase.png" mode="aspectFit" />
        <view class="stretch">
          <view class="hd">社群管理</view>
          <view class="description">{{ manageSubtitle }}</view>
        </view>
        <image class="caret" src="/static/self-ui/right.png" />
      </view>
      <button v-else-if="officeError" class="link-btn retry" @click="loadOffice">社群权限暂未加载 · 重试</button>
      <view v-if="!empty" class="wide entry" role="button" hover-class="touching" @click="navigate(routes.discoverGroups)">
        <image class="entry-icon" src="/static/self-ui/compass.png" />
        <view class="stretch">
          <view class="hd">发现社群</view>
          <view class="description">搜索开放社群，或输入社群邀请码</view>
        </view>
        <image class="caret" src="/static/self-ui/right.png" />
      </view>
      <view class="wide entry" role="button" hover-class="touching" @click="navigate(routes.discoverGroups + '?tab=applications')">
        <image class="entry-icon" src="/static/self-ui/application.png" />
        <view class="stretch">
          <view class="hd">我的入群申请</view>
          <view class="description">查看加入社群的审核进度与结果</view>
        </view>
        <image class="caret" src="/static/self-ui/right.png" />
      </view>
      <view v-if="openingEntry" class="wide entry" role="button" hover-class="touching" @click="navigate(routes.communityOpening)">
        <image class="entry-icon" src="/static/self-ui/edit.png" mode="aspectFit" />
        <view class="stretch">
          <view class="hd">{{ openingEntry }}</view>
          <view class="description">{{ openingEntry === '创建我的社群' ? '申请开通一个由我负责的社群' : '查看我创建的社群及开通进度' }}</view>
        </view>
        <image class="caret" src="/static/self-ui/right.png" />
      </view>
      <button v-else-if="openingError" class="link-btn retry" @click="loadOpening">开通记录暂未加载 · 重试</button>
      <view class="wide entry" role="button" hover-class="touching" @click="navigate(routes.membershipOrganizations)">
        <image class="entry-icon" src="/static/self-ui/shield.png" mode="aspectFit" />
        <view class="stretch">
          <view class="hd">选择组织申请在册会员</view>
          <view class="description">查看会员认定条件和会费说明</view>
        </view>
        <image class="caret" src="/static/self-ui/right.png" />
      </view>
    </view>
    <view v-if="loaded && groups.length && !busy && !more && !error" class="footnote">{{ query ? '已显示全部搜索结果' : '已显示全部社群' }}</view>
  </view>
</template>

<style scoped src="./spaces.css"></style>
<style scoped>
.section { margin: 22rpx 0 14rpx; min-height: 78rpx; }
.section .link-btn { gap: 14rpx; }
.section .icon { width: 32rpx; height: 32rpx; }
.joined-list { padding: 0 24rpx; }
.group-item { gap: 8rpx; }
.group-item + .group-item { border-top: 1rpx solid #edf0ee; }
.open-group { padding: 32rpx 0; gap: 20rpx; align-items: flex-start; }
.emblem-box { margin-top: 4rpx; }
.titles { word-break: break-all; }
.badges { display: flex; gap: 10rpx; margin-top: 12rpx; flex-wrap: wrap; }
.badge { padding: 4rpx 12rpx; font-size: 24rpx; }
.detail { border-left: 1rpx solid #edf0ee; border-radius: 0; padding: 0 8rpx 0 22rpx; gap: 12rpx; min-height: 84rpx; font-weight: 500; }
.arrow { width: 14rpx; height: 14rpx; border-top: 3rpx solid #15533f; border-right: 3rpx solid #15533f; transform: rotate(45deg); }
.more { margin: 12rpx auto 0; }
.blank, .no-match { text-align: center; padding: 42rpx 20rpx 26rpx; }
.blank .mark { width: 120rpx; height: 120rpx; margin: 40rpx auto 32rpx; border-radius: 30rpx; }
.blank-title { font-size: 38rpx; font-weight: 600; margin-bottom: 18rpx; }
.blank .green-btn { width: 60%; margin: 40rpx auto 10rpx; }
.blank .link-btn, .no-match .link-btn { margin: 6rpx auto 0; }
</style>
