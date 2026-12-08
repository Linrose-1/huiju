<script setup lang="ts">
import { ref, watch } from 'vue'
import { onShow, onHide, onUnload, onReachBottom, onPullDownRefresh } from '@dcloudio/uni-app'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
import { api, errorMessage } from '@/services/api'
import type { ApplicationOrganization } from '@/services/api/types'
import { navigate, routes } from '@/services/navigation'
import { bootstrapIdentity } from '@/services/wechat'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const items = ref<ApplicationOrganization[]>([])
const hasMore = ref(false), ready = ref(false)
const loading = ref(false), loadingMore = ref(false)
const error = ref(''), moreError = ref('')
let offset = 0, generation = 0, visible = false

function clear() {
  generation++
  items.value = []
  offset = 0
  hasMore.value = false
  ready.value = false
  loading.value = false
  loadingMore.value = false
  error.value = ''
  moreError.value = ''
}

async function load(append = false) {
  if (append && (!ready.value || !hasMore.value || loading.value || loadingMore.value)) return
  if (append) {
    loadingMore.value = true
    moreError.value = ''
  } else {
    clear()
    loading.value = true
  }
  const current = generation
  let token = session.token, epoch = session.epoch
  const isCurrent = () => visible && current === generation && token === session.token && epoch === session.epoch
  try {
    await bootstrapIdentity()
    if (!visible || current !== generation) return
    token = session.token
    epoch = session.epoch
    const page = await api.applicationOrganizations({ offset, limit: 20 })
    if (!isCurrent()) return
    const known = new Set(items.value.map(row => row.communityId))
    items.value.push(...page.items.filter(row => !known.has(row.communityId)))
    offset += page.items.length
    hasMore.value = page.hasMore && page.items.length > 0
    ready.value = true
  } catch (e) {
    if (visible && current === generation) {
      if (append) moreError.value = errorMessage(e)
      else error.value = errorMessage(e)
    }
  } finally {
    if (current === generation) {
      loading.value = false
      loadingMore.value = false
    }
    if (!append) uni.stopPullDownRefresh()
  }
}

function chooseOrganization(row: ApplicationOrganization) {
  if (!row.communityId) return
  navigate(`${routes.membershipApply}?communityId=${encodeURIComponent(row.communityId)}`)
}

watch(() => [session.token, session.epoch], () => {
  clear()
  if (visible) void load()
}, { flush: 'sync' })

onShow(() => {
  visible = true
  if (!ready.value) void load()
})
onHide(() => {
  visible = false
  generation++
  loading.value = false
  loadingMore.value = false
})
onUnload(() => {
  visible = false
  clear()
})
onPullDownRefresh(() => { void load() })
onReachBottom(() => { if (!moreError.value) void load(true) })
</script>

<template>
  <view class="page-pad organizations-page">
    <PageReturn />
    <RequestState
      :loading="loading"
      :error="error"
      :empty="ready && !items.length"
      empty-text="当前暂无可申请在册会员的组织"
      @retry="load()"
    />
    <template v-if="ready && items.length">
      <button
        v-for="row in items"
        :key="row.communityId"
        class="card choice-card row"
        hover-class="choice-pressed"
        @click="chooseOrganization(row)"
      >
        <view class="grow">
          <view class="choice-title">{{ row.communityName }}</view>
          <view class="choice-copy">查看会员认定说明</view>
        </view>
        <text class="choice-arrow" aria-hidden="true">›</text>
      </button>
      <ListMore
        :loading="loadingMore"
        :error="moreError"
        :has-more="hasMore"
        :has-items="items.length > 0"
        @retry="load(true)"
      />
    </template>
  </view>
</template>

<style scoped>
.organizations-page { min-height: 100vh; padding-bottom: calc(48rpx + env(safe-area-inset-bottom)); }
.choice-card { width: 100%; min-height: 136rpx; margin: 0 0 24rpx; padding: 32rpx 34rpx; border: 1rpx solid #e1ebe5; border-radius: 32rpx; background: #fff; color: #172832; text-align: left; gap: 24rpx; }
.choice-card::after { border: 0; }
.choice-pressed { background: #f3f8f5; }
.choice-title { font-size: 32rpx; font-weight: 600; line-height: 1.4; color: #103f31; overflow-wrap: anywhere; }
.choice-copy { margin-top: 8rpx; font-size: 26rpx; line-height: 1.5; color: #52665d; }
.choice-arrow { flex-shrink: 0; font-family: Arial, sans-serif; font-size: 40rpx; line-height: 1; color: #276b54; }
</style>
