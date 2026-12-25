<script setup lang="ts">
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
import PageReturn from '@/components/base/PageReturn.vue'
import { ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload, onReachBottom, onPullDownRefresh } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage } from '@/services/api'
import type { CirclePost } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'
import { bootstrapIdentity } from '@/services/wechat'
import { routes, navigate, loginPage } from '@/services/navigation'
import { useCircleList, categoryLabel, subtypeLabel, stateLabel, circleTime } from '@/services/circle'
import { activeSpace } from '@/services/space-context'
import { useScopedMedia } from '@/services/scoped-media'
import CircleReadersEntry from '@/components/business/CircleReadersEntry.vue'
const { avatarTarget, avatarRevision, avatarVisible, closeAvatar } = useAvatarArea()
import RequestState from '@/components/base/RequestState.vue'
import ListMore from '@/components/base/ListMore.vue'
const session = useSessionStore(), actionError = ref(''), ending = ref(''), preparing = ref(false)
const reviewAvailable = ref(false)
const scopedMedia = useScopedMedia()
const communityId = ref<string>(), communityName = ref('')
const changedScope = '社群已变更，请从当前社群重新进入我的帖子'
onLoad(options => {
  // 只有平台入口不带参数。残缺或失效的社群链接不能退回全量列表。
  if (options && 'communityId' in options) communityId.value = String(options.communityId ?? '')
})
function scopeQuery(separator: '?' | '&') {
  return communityId.value === undefined ? '' : separator + 'communityId=' + encodeURIComponent(communityId.value)
}
type OwnerCard = CirclePost & { thumbnailError?: boolean }
function recoverThumbnail(post: OwnerCard) {
  const url = post.images[0]?.url
  if (visible && url) scopedMedia.recover(url, () => { post.thumbnailError = true })
}
let generation = 0, visible = false
let verifiedRegistration: boolean | undefined
const list = useCircleList<OwnerCard>(async offset => {
  const id = communityId.value
  if (id === undefined) return api.circlePosts({ offset }, true)
  if (!/^c[a-f0-9]{24}$/.test(id) || activeSpace.value?.id !== id) throw new Error(changedScope)
  const current = generation
  try {
    const space = await api.space(id)
    if (!visible || current !== generation || space.id !== id || activeSpace.value?.id !== id) throw new Error(changedScope)
    if (verifiedRegistration !== undefined && verifiedRegistration !== space.registered) {
      clear()
      error.value = '在册状态已变化，请重试以加载当前可见的帖子'
      throw new Error(error.value)
    }
    verifiedRegistration = space.registered
    communityName.value = space.name
    return await api.circlePosts({ communityId: id, offset }, true)
  } catch (e) {
    if (current === generation && e instanceof ApiError && [401, 403, 404].includes(e.status)) {
      clear()
      error.value = '当前社群已无法访问，请返回后重新选择'
    }
    throw e
  }
})
const { items, loading, loadingMore, error, moreError, hasMore } = list
async function load(background = false) {
  if (communityId.value !== undefined) clear()
  const current=++generation
  preparing.value=background !== true || !list.ready.value
  try {
    await bootstrapIdentity()
    if (current !== generation) return
    if (session.token) void api.publicationReviews?.(0, 1).then(result => { if (current === generation) reviewAvailable.value = !!result }).catch(() => undefined)
    if (background === true && communityId.value === undefined) await list.refresh(); else await list.load()
  } catch(e) {
    if(current!==generation)return
    error.value=errorMessage(e); if(!session.token)loginPage(routes.circleMine + scopeQuery('?'))
  } finally { if(current===generation)preparing.value=false;uni.stopPullDownRefresh() }
}
async function end(post: CirclePost) {
  if(ending.value)return
  const token=session.token, epoch=session.epoch, current=generation
  ending.value=post.id; actionError.value=''
  try {
    const confirm=await new Promise<boolean>(yes=>uni.showModal({title:'标记已结束',content:'结束后不再接收新意向，帖子内容和历史意向保留。',success:r=>yes(r.confirm),fail:()=>yes(false)}))
    if(!confirm || token!==session.token || epoch!==session.epoch || current!==generation)return
    await api.endCirclePost(post.id)
    if(token===session.token && epoch===session.epoch && current===generation)await list.refresh()
  } catch(e) { if(current===generation && token===session.token)actionError.value=errorMessage(e) }
  finally { if(current===generation)ending.value='' }
}
function clear() {
  generation++; list.clear(); scopedMedia.reset(); communityName.value = ''; verifiedRegistration = undefined
  ending.value = ''; actionError.value = ''; preparing.value = false; reviewAvailable.value = false
}
watch([() => activeSpace.value?.id, () => activeSpace.value?.registered], () => {
  if (communityId.value === undefined) return
  clear()
  if (visible) error.value = changedScope
}, { flush: 'sync' })
watch(() => [session.token, session.epoch], async () => {
  clear(); const current=generation
  await Promise.resolve()
  if(visible && current===generation)void load()
}, {flush:'sync'})
onShow(() => { visible = true; void load(true) })
onHide(() => {
  visible = false
  if (communityId.value !== undefined) clear()
  else { generation++; list.pause(); ending.value = ''; preparing.value = false }
})
onUnload(() => { visible = false; clear() })
onReachBottom(() => list.load(true))
onPullDownRefresh(load)
</script>
<template>
  <view class="circle-page">
    <PageReturn />
    <view v-if="communityName" class="circle-title mine-space">{{ communityName }}</view>
    <button
      v-if="reviewAvailable && session.token"
      class="mine-outline review-entry"
      @click="navigate(routes.publicationReview)"
    >
      发布审核
    </button>
    <RequestState
      :loading="preparing || loading"
      :error="error"
      :empty="!items.length"
      empty-text="你还没有发布帖子"
      @retry="load"
    />
    <view
      v-if="actionError"
      class="error circle-error"
    >
      {{ actionError }}
    </view>
    <view
      v-for="post in items"
      :key="post.id"
      class="circle-card"
    >
      <view
        class="row"
        @click="navigate(routes.circleDetail+'?id='+post.id)"
      >
        <image
          v-if="post.images[0] && !post.thumbnailError"
          class="circle-photo"
          :src="scopedMedia.source(post.images[0].url)"
          @error="recoverThumbnail(post)"
          mode="aspectFill"
        /><view class="grow">
          <view class="row between">
            <text class="circle-title">{{ post.title }}</text><text
              class="circle-status"
              :class="post.state"
            >
              {{ stateLabel(post.state) }}
            </text>
          </view><view class="circle-tag mine-tag">{{ categoryLabel(post.category) }}{{ post.subtype?' · '+subtypeLabel(post.subtype):'' }}</view><view
            v-if="post.location"
            class="circle-muted"
          >
            ⌖ {{ post.location }}
          </view><view class="circle-copy mine-summary">{{ post.body }}</view>
        </view>
      </view>
      <view class="circle-muted">{{ circleTime(post.createdAt) }} 发布</view>
      <view
        v-if="post.thumbnailError"
        class="circle-muted"
        @tap="post.thumbnailError = false"
      >
        图片加载失败，点击重试
      </view>
      <view
        v-if="post.state==='removed'"
        class="error circle-error"
      >
        下架原因：{{ post.removalReason || '请联系平台了解详情' }}
      </view>
      <CircleReadersEntry :post="post" />
      <view class="circle-actions">
        <button
          :class="post.state==='open'?'btn-primary':'mine-outline'"
          @click="navigate(routes.circleIntents+'?id='+post.id)"
        >
          查看意向
        </button><button
          v-if="post.state!=='ended'"
          class="mine-outline"
          @click="navigate(routes.circleEditor+'?id='+post.id+scopeQuery('&'))"
        >
          编辑
        </button><button
          v-if="post.state==='open'"
          class="circle-gold"
          :disabled="!!ending"
          @click="end(post)"
        >
          {{ ending===post.id?'处理中…':'标记已结束' }}
        </button>
      </view>
    </view>
    <ListMore
      :loading="loadingMore"
      :error="moreError"
      :has-more="hasMore"
      :has-items="!!items.length"
      @retry="list.retryMore"
    />
    <AvatarActions v-if="avatarTarget && items.length" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style lang="scss">@import './circle.scss';</style>
<style scoped>.mine-tag{margin:16rpx 0}.mine-summary{margin:10rpx 0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.circle-status{flex-shrink:0}.circle-photo{height:220rpx;width:200rpx}</style>
<style scoped>.mine-outline{border:2rpx solid #225c43;background:#fff;color:#174b38}.row.between{gap:12rpx}.row.between .circle-title{flex:1;min-width:0;font-size:30rpx}.circle-actions button{font-size:25rpx}.circle-card>.circle-muted{margin-top:16rpx}</style>
<style scoped>.mine-space{margin: 12rpx 0 24rpx;overflow-wrap:anywhere}.review-entry{margin:12rpx 0 16rpx auto;min-height:62rpx;font-size:27rpx;line-height:1.6;padding:8rpx 26rpx}</style>
