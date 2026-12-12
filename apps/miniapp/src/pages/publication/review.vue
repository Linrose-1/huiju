<script setup lang="ts">
import { ref, watch } from 'vue'
import { onHide, onLoad, onPullDownRefresh, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
import ActivityCoverCropper from '@/components/business/ActivityCoverCropper.vue'
import { api, errorMessage } from '@/services/api'
import type { PublicationReview } from '@/services/api/types'
import { chooseCircleImages } from '@/services/circle-images'
import { loginPage, navigate, routes } from '@/services/navigation'
import { bootstrapIdentity, chooseActivityImagePath, readActivityImage } from '@/services/wechat'
import { useSessionStore } from '@/stores/session'

const session = useSessionStore()
const id = ref(''), detail = ref<PublicationReview>(), items = ref<PublicationReview[]>([])
const loading = ref(false), error = ref(''), loadingMore = ref(false), moreError = ref(''), hasMore = ref(false)
const replacing = ref(-1)
const retrying = ref(false)
const cropper = ref<InstanceType<typeof ActivityCoverCropper>>()
const status = {
  pending: '审核中',
  published: '已发布',
  needs_replacement: '图片需要替换',
  failed: '发布未完成',
}
let visible = false, disposed = false, generation = 0, offset = 0
let timer: ReturnType<typeof globalThis.setTimeout> | undefined

function stopPolling() { globalThis.clearTimeout(timer); timer = undefined }
function measureRequest() {
  const request = generation, token = session.token, epoch = session.epoch
  return () => !disposed && request === generation && token === session.token && epoch === session.epoch
}
function clear() {
  generation++
  stopPolling()
  detail.value = undefined; items.value = []; offset = 0; hasMore.value = false
  loading.value = false; loadingMore.value = false; error.value = ''; moreError.value = ''; replacing.value = -1; retrying.value = false
}
function poll() {
  stopPolling()
  if (visible && detail.value?.state === 'pending' && replacing.value < 0) {
    timer = globalThis.setTimeout(() => { void load(true) }, 5000)
  }
}
async function load(background = false) {
  if (!visible || loading.value || loadingMore.value || replacing.value >= 0 || retrying.value) { uni.stopPullDownRefresh(); return }
  stopPolling()
  const opening = generation
  loading.value = true; error.value = ''; moreError.value = ''
  try {
    await bootstrapIdentity()
    if (opening !== generation || !visible || disposed) return
    if (!session.token) { error.value = '请先登录后查看发布审核'; return }
    const current = measureRequest()
    if (id.value) {
      const result = await api.publicationReview(id.value)
      if (current()) detail.value = result
    } else {
      const result = await api.publicationReviews()
      if (current()) { items.value = result?.items ?? []; offset = items.value.length; hasMore.value = result?.hasMore ?? false }
    }
  } catch (e) { if (opening === generation && !background) error.value = errorMessage(e) }
  finally {
    if (opening === generation) { loading.value = false; uni.stopPullDownRefresh(); poll() }
  }
}
async function more() {
  if (id.value || loading.value || loadingMore.value || !hasMore.value || moreError.value || !session.token) return
  const current = measureRequest()
  loadingMore.value = true
  try {
    const result = await api.publicationReviews(offset)
    if (current() && result) {
      offset += result.items.length
      const known = new Set(items.value.map(item => item.id))
      items.value.push(...result.items.filter(item => !known.has(item.id)))
      hasMore.value = result.hasMore
    }
  } catch (e) { if (current()) moreError.value = errorMessage(e) }
  finally { if (current()) loadingMore.value = false }
}
function retryMore() { moreError.value = ''; void more() }
function open(item: PublicationReview) { navigate(routes.publicationReview + '?id=' + encodeURIComponent(item.id)) }
function openRecord(item: PublicationReview) {
  navigate((item.kind === 'activity' ? routes.detail : routes.circleDetail) + '?id=' + encodeURIComponent(item.targetId))
}
function label(item: PublicationReview, index: number) {
  return item.kind === 'activity' && index === 0 ? '活动封面' : '第 ' + (index + 1) + ' 张图片'
}
async function replace(index: number) {
  const item = detail.value
  if (!item || item.state !== 'needs_replacement' || !item.rejectedIndices.includes(index) || loading.value || replacing.value >= 0) return
  const current = measureRequest()
  replacing.value = index; error.value = ''; stopPolling()
  try {
    let reference: string
    if (item.kind === 'activity') {
      const picked = await chooseActivityImagePath()
      if (!picked || !current()) return
      const path = index === 0 ? await cropper.value?.open(picked) : picked
      if (!path || !current()) return
      const image = await readActivityImage(path)
      if (!current()) return
      reference = (await api.uploadCover(image.base64, image.mimeType, true)).coverUrl
    } else {
      const [image] = await chooseCircleImages(1)
      if (!image || !current()) return
      reference = (await api.uploadCircleImage(image.base64, image.mimeType, true)).id
    }
    if (!current()) return
    const next = await api.replacePublicationImage(item.id, index, reference)
    if (current()) detail.value = next
  } catch (e) { if (current()) error.value = errorMessage(e) }
  finally { if (current()) { replacing.value = -1; poll() } }
}
async function retry() {
  const item = detail.value
  if (!item || item.state !== 'failed' || loading.value || retrying.value) return
  const current = measureRequest()
  retrying.value = true; error.value = ''
  try {
    const next = await api.retryPublicationReview(item.id)
    if (current()) detail.value = next
  } catch (e) { if (current()) error.value = errorMessage(e) }
  finally { if (current()) { retrying.value = false; poll() } }
}

onLoad(params => { id.value = String(params?.id || '') })
onShow(() => { visible = true; if (replacing.value < 0) void load() })
onHide(() => {
  visible = false; stopPolling()
  if (replacing.value < 0) { generation++; loading.value = false; loadingMore.value = false; retrying.value = false }
})
onUnload(() => { disposed = true; clear(); cropper.value?.cancel() })
watch(() => [session.token, session.epoch], ([token], [previous]) => {
  if (!previous && token && loading.value) return
  clear()
  if (visible) void load()
}, { flush: 'sync' })
onReachBottom(more)
onPullDownRefresh(() => { void load() })
</script>

<template>
  <view class="review-page">
    <PageReturn />
    <ActivityCoverCropper ref="cropper" />
    <RequestState
      v-if="!detail && !items.length"
      :loading="loading"
      :error="error"
      :empty="!id"
      empty-text="暂无发布审核记录"
      @retry="load"
    />
    <button
      v-if="error && !session.token"
      class="review-button"
      @click="loginPage(routes.publicationReview + (id ? '?id=' + encodeURIComponent(id) : ''))"
    >
      去登录
    </button>
    <view
      v-if="detail"
      class="review-card"
    >
      <view class="review-title">{{ detail.title }}</view>
      <view class="review-status">{{ status[detail.state] }}</view>
      <view
        v-if="detail.state === 'pending'"
        class="review-note"
      >
        图片通过审核后会自动公开。你可以离开页面，稍后在「发布审核」查看结果。
      </view>
      <view
        v-if="detail.message"
        class="review-note"
      >
        {{ detail.message }}
      </view>
      <view
        v-if="detail.state === 'needs_replacement'"
        class="review-note"
      >
        请替换未通过审核的图片，已通过的图片会保留。
      </view>
      <view
        v-for="index in detail.rejectedIndices"
        v-show="detail.state === 'needs_replacement'"
        :key="index"
        class="review-image"
      >
        <text>{{ label(detail, index) }}</text>
        <button
          class="review-button"
          :disabled="loading || replacing >= 0"
          @click="replace(index)"
        >
          {{ replacing === index ? '正在提交…' : '替换图片' }}
        </button>
      </view>
      <view
        v-if="error"
        class="review-error"
      >
        {{ error }}
      </view>
      <button
        v-if="detail.state === 'published'"
        class="review-button"
        @click="openRecord(detail)"
      >
        查看已发布内容
      </button>
      <template v-else-if="detail.state === 'failed'">
        <button
          class="review-button"
          :disabled="loading || retrying"
          @click="retry"
        >
          {{ retrying ? '提交中…' : '重新检测' }}
        </button>
        <button
          v-if="detail.kind === 'activity'"
          class="review-button review-secondary"
          @click="navigate(routes.editor + '?id=' + encodeURIComponent(detail.targetId))"
        >
          编辑活动
        </button>
      </template>
      <button
        v-else-if="detail.state === 'pending'"
        class="review-button"
        :disabled="loading"
        @click="load()"
      >
        {{ loading ? '刷新中…' : '刷新审核状态' }}
      </button>
    </view>
    <template v-if="!id">
      <button
        v-if="error && items.length"
        class="review-button"
        @click="load()"
      >
        {{ error }}，重试
      </button>
      <button
        v-for="item in items"
        :key="item.id"
        class="review-card review-list-item"
        @click="open(item)"
      >
        <text class="review-title">{{ item.title }}</text>
        <text class="review-status">{{ status[item.state] }}</text>
      </button>
      <ListMore
        :loading="loadingMore"
        :error="moreError"
        :has-more="hasMore"
        :has-items="!!items.length"
        @retry="retryMore"
      />
    </template>
  </view>
</template>

<style scoped>
.review-page{box-sizing:border-box;min-height:100vh;background:#f4f8f5;padding:24rpx 28rpx calc(32rpx + env(safe-area-inset-bottom));color:#214331}
.review-card{box-sizing:border-box;background:#fff;border-radius:16rpx;border:1rpx solid #dce8e0;padding:26rpx;margin-bottom:16rpx;text-align:left}
.review-title{font-size:32rpx;font-weight:650;line-height:1.42;overflow-wrap:anywhere}
.review-status{margin-top:10rpx;color:#326a4e;font-size:28rpx;font-weight:650}
.review-note{margin-top:16rpx;font-size:28rpx;line-height:1.6;color:#56705f}
.review-button{display:inline-flex;align-items:center;margin:18rpx 0 0;min-height:72rpx;line-height:1.3;padding:12rpx 24rpx;border-radius:12rpx;font-size:27rpx;background:#e8f2ed;color:#245d41}
.review-button::after,.review-list-item::after{border:0}
.review-secondary{margin-left:16rpx}
.review-list-item{display:flex;align-items:center;justify-content:space-between;gap:16rpx;width:100%}
.review-list-item .review-status{margin:0;flex-shrink:0}
.review-image{display:flex;align-items:center;justify-content:space-between;gap:16rpx;margin-top:16rpx;font-size:28rpx}
.review-image .review-button{margin:0}
.review-error{margin-top:16rpx;color:#a04336;font-size:27rpx;line-height:1.5}
</style>
