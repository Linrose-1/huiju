<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, ref, watch } from 'vue'
import ListMore from '@/components/base/ListMore.vue'
import RequestState from '@/components/base/RequestState.vue'
import { api, errorMessage } from '@/services/api'
import type { CircleComment } from '@/services/api/types'
import { mediaUrl } from '@/services/api/environment'
import { circleTime, newRequestId } from '@/services/circle'
import { circlePendingKey } from '@/services/circle-pending'
import { markCircleNoticeRead } from '@/services/circle-inbox'
import { requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'

const props = defineProps<{ postId: string; target: string; noticeId: string; visible: boolean }>()
const emit = defineEmits<{ avatar: [CircleComment['author']] }>()
const session = useSessionStore()
const instance = getCurrentInstance()
type ReplyTarget = Pick<CircleComment, 'id'> & { author: Pick<CircleComment['author'], 'displayName'> }
const items = ref<CircleComment[]>([]), commentBody = ref(''), replyBody = ref(''), reply = ref<ReplyTarget | null>(null)
const replyOpen = ref(false), keyboardHeight = ref(0)
const body = computed({
  get: () => replyOpen.value ? replyBody.value : commentBody.value,
  set: value => { if (replyOpen.value) replyBody.value = value; else commentBody.value = value },
})
const displayedComments = computed(() => {
  const loadedIds = new Set(items.value.map(comment => comment.id))
  const roots: CircleComment[] = []
  const replies = new Map<string, CircleComment[]>()
  for (const comment of items.value) {
    if (!comment.parentId || !loadedIds.has(comment.parentId)) {
      roots.push(comment)
      continue
    }
    const siblings = replies.get(comment.parentId) ?? []
    siblings.push(comment)
    replies.set(comment.parentId, siblings)
  }
  const ordered: Array<{ comment: CircleComment; indented: boolean }> = []
  function append(comment: CircleComment, indented: boolean) {
    ordered.push({ comment, indented })
    for (const child of replies.get(comment.id) ?? []) append(child, true)
  }
  for (const root of roots) append(root, false)
  return ordered
})
const loading = ref(false), loadingMore = ref(false), error = ref(''), moreError = ref('')
const hasMore = ref(false), sending = ref(false), sendError = ref(''), sentMessage = ref(''), anchored = ref(false)
const composerFocused = ref(false)
// WeChat can restore the old scroll position while the keyboard is closing.
const keyboardCloseTime = 350
let keyboardSettledAt = 0
let nextOffset = 0, generation = 0, acknowledged = false
type CommentRequest = { body: string; parentId?: string; requestId: string }
const pending = ref<CommentRequest>()
const route = () => routes.circleDetail+'?id='+encodeURIComponent(props.postId)
const commentSendDisabled = computed(() => sending.value || !!pending.value?.parentId || (!commentBody.value.trim() && !pending.value))
const replySendDisabled = computed(() => sending.value || (!replyBody.value.trim() && !pending.value))
function current() {
  const revision = generation, token = session.token, epoch = session.epoch
  return () => props.visible && revision === generation && token === session.token && epoch === session.epoch
}
async function scrollToComment(id: string, valid: () => boolean, onSuccess?: () => void) {
  await nextTick()
  if (!valid()) return
  const query = uni.createSelectorQuery().in(instance?.proxy)
  query.select('#circle-comment-'+id).boundingClientRect()
  query.selectViewport().scrollOffset(() => {})
  query.exec(([comment, viewport]) => {
    if (!valid() || !comment || !viewport) return
    uni.pageScrollTo({
      scrollTop: Math.max(0, comment.top + viewport.scrollTop - 16),
      duration: 0,
      success: () => { if (valid()) onSuccess?.() },
    })
  })
}
function showTarget(valid: () => boolean) {
  if (!props.target || acknowledged || !items.value.some(comment => comment.id === props.target)) return
  void scrollToComment(props.target, valid, async () => {
    if (!props.noticeId) { acknowledged = true; return }
    try { await markCircleNoticeRead(() => api.readCircleInbox(props.noticeId)); if (valid()) acknowledged = true }
    catch { /* The notification stays unread until a later successful open. */ }
  })
}
async function load(more = false, useTarget = !acknowledged) {
  if (!props.visible || (more && (!hasMore.value || loadingMore.value || loading.value))) return
  const valid = current()
  if (more) { loadingMore.value = true; moreError.value = '' }
  else { loading.value = true; error.value = '' }
  try {
    const target = !more && useTarget ? props.target : ''
    const result = await api.circleComments(props.postId, more ? nextOffset : 0, target)
    if (!valid()) return
    const seen = new Set(more ? items.value.map(comment => comment.id) : [])
    items.value = [...(more ? items.value : []), ...result.items.filter(comment => !seen.has(comment.id) && !!seen.add(comment.id))]
    nextOffset = result.nextOffset
    hasMore.value = result.hasMore
    if (!more) anchored.value = !!target
    if (target) showTarget(valid)
  } catch (e) {
    if (valid()) { if (more) moreError.value = errorMessage(e); else error.value = errorMessage(e) }
  } finally { if (valid()) { loading.value = false; loadingMore.value = false } }
}
function startReply(comment: CircleComment) {
  if (pending.value || sending.value) return
  if (reply.value?.id !== comment.id) replyBody.value = ''
  reply.value = comment
  replyOpen.value = true
  sentMessage.value = ''; sendError.value = ''
  composerFocused.value = true
}
function closeReply() {
  if (sending.value) return
  if (composerFocused.value) { onComposerBlur(); uni.hideKeyboard() }
  replyOpen.value = false; keyboardHeight.value = 0; sendError.value = ''
}
function onComposerBlur() {
  composerFocused.value = false
  keyboardSettledAt = Date.now() + keyboardCloseTime
}
async function send() {
  const text = body.value.trim()
  if ((!text && !pending.value) || sending.value || (pending.value && !!pending.value.parentId !== replyOpen.value)) return
  const valid = current(), parentId = replyOpen.value ? reply.value?.id : undefined
  try { if (!await requireProfile(route()) || !valid() || sending.value) return }
  catch (e) { if (valid()) sendError.value = errorMessage(e); return }
  const key = circlePendingKey('comment', session.member?.id, props.postId)
  if (!key) return
  const request = pending.value ?? { body: text, ...(parentId ? { parentId } : {}), requestId: newRequestId() }
  if (!pending.value) {
    try { uni.setStorageSync(key, { request, replyName: reply.value?.author.displayName || '' }) }
    catch { sendError.value = '暂时无法保存发送进度，请重试'; return }
    pending.value = request
  }
  sending.value = true; sendError.value = ''; sentMessage.value = ''
  if (composerFocused.value) {
    onComposerBlur()
    uni.hideKeyboard()
  }
  try {
    const posted = await api.createCircleComment(props.postId, request)
    if (!valid()) return
    sentMessage.value = request.parentId ? '回复已发送' : '评论已发布'
    uni.removeStorageSync(key)
    body.value = ''; pending.value = undefined
    if (request.parentId) { reply.value = null; replyOpen.value = false; keyboardHeight.value = 0 }
    if (!items.value.some(comment => comment.id === posted.id)) items.value.push(posted)
    if (request.parentId) {
      const wait = keyboardSettledAt - Date.now()
      if (wait > 0) await new Promise(resolve => globalThis.setTimeout(resolve, wait))
      await scrollToComment(posted.id, valid)
    }
  } catch (e) {
    if (valid()) {
      if (typeof e === 'object' && e && 'status' in e && Number(e.status) >= 400 && Number(e.status) < 500 && Number(e.status) !== 408) {
        uni.removeStorageSync(key)
        pending.value = undefined
        sendError.value = errorMessage(e)
      }
    }
  }
  finally { if (valid()) sending.value = false }
}
watch([() => props.postId, () => props.target, () => session.token, () => session.epoch, () => session.member?.id], () => {
  generation++; nextOffset = 0; acknowledged = false; pending.value = undefined; composerFocused.value = false
  items.value = []; commentBody.value = ''; replyBody.value = ''; reply.value = null; replyOpen.value = false; keyboardHeight.value = 0
  sending.value = false; loading.value = false; loadingMore.value = false
  error.value = ''; moreError.value = ''; sendError.value = ''; sentMessage.value = ''; hasMore.value = false; anchored.value = false
  const key = session.token && circlePendingKey('comment', session.member?.id, props.postId)
  const saved = key ? uni.getStorageSync(key) as { request?: CommentRequest; replyName?: string } | undefined : undefined
  if (saved?.request?.requestId) {
    pending.value = saved.request
    replyOpen.value = !!saved.request.parentId
    if (saved.request.parentId) reply.value = { id: saved.request.parentId, author: { displayName: saved.replyName || '学友' } }
    body.value = saved.request.body
  }
  if (props.visible) void load()
}, { immediate: true })
watch(() => props.visible, shown => {
  if (!shown) { generation++; loading.value = false; loadingMore.value = false; sending.value = false; composerFocused.value = false; keyboardHeight.value = 0; return }
  if (!items.value.length || !acknowledged && props.target) void load()
})
</script>

<template>
  <view class="circle-card comments">
    <view class="circle-title">评论与回复</view>
    <view class="comment-composer">
      <text class="composer-label">写下评论</text>
      <textarea
        v-model="commentBody"
        class="reply-input"
        aria-label="写下评论"
        :disabled="!!pending || sending"
        :cursor-spacing="104"
        :maxlength="500"
        placeholder="分享你的看法"
        @input="sentMessage = ''; sendError = ''"
      />
      <button v-if="pending?.parentId && !replyOpen" class="text-button resume-reply" @tap="replyOpen = true">继续回复</button>
      <view v-else-if="!replyOpen && sendError" class="composer-feedback send-warning" role="alert">{{ sendError }}</view>
      <view v-else-if="pending && !pending.parentId && !sending" class="composer-feedback send-warning" role="alert">暂未确认发送结果，内容已保留，可以重试。</view>
      <view v-else-if="sentMessage" class="composer-feedback" role="status">{{ sentMessage }}</view>
      <view class="composer-actions">
        <text class="comment-length">{{ commentBody.length }}/500</text>
        <button class="comment-send" :class="{ 'comment-send-disabled': commentSendDisabled }" :disabled="commentSendDisabled" :loading="sending && !replyOpen" @tap="send">
          {{ pending && !pending.parentId ? '重试发送' : '发布评论' }}
        </button>
      </view>
    </view>
    <button v-if="anchored" class="text-button" @click="load(false, false)">查看全部评论</button>
    <RequestState :loading="loading && !items.length" :error="error" :empty="!items.length" empty-text="暂无评论" @retry="load()" />
    <view v-for="{ comment, indented } in displayedComments" :id="'circle-comment-'+comment.id" :key="comment.id" class="comment" :class="{ 'comment-is-reply': indented, highlighted: comment.id === target }">
      <button class="comment-avatar" aria-label="头像功能区" @click="emit('avatar', comment.author)">
        <image v-if="comment.author.avatarUrl" :src="mediaUrl(comment.author.avatarUrl)" mode="aspectFill" />
        <text v-else>{{ comment.author.displayName?.slice(0, 1) || '友' }}</text>
      </button>
      <view class="comment-content">
        <view class="comment-name">{{ comment.author.displayName || '学友' }} <text v-if="comment.author.identityLabel" class="circle-muted">{{ comment.author.identityLabel }}</text></view>
        <view class="comment-body"><text v-if="comment.parentId" class="comment-reply">回复 {{ comment.replyToDisplayName || '学友' }}：</text>{{ comment.body }}</view>
        <view class="comment-meta"><text>{{ circleTime(comment.createdAt) }}</text><button class="text-button" :disabled="!!pending" @click="startReply(comment)">回复</button></view>
      </view>
    </view>
    <button v-if="hasMore && !loadingMore && !moreError" class="text-button" @click="load(true)">查看更多评论</button>
    <ListMore v-else :loading="loadingMore" :error="moreError" :has-more="hasMore" :has-items="false" @retry="load(true)" />
    <view v-if="replyOpen" class="reply-overlay">
      <view class="reply-backdrop" @tap="closeReply" />
      <view class="reply-sheet" :class="{ 'reply-sheet-keyboard': keyboardHeight > 0 }" :style="{ bottom: keyboardHeight + 'px' }" role="dialog" aria-label="回复评论">
        <view class="composer-heading">
          <text class="composer-label">回复 {{ reply?.author.displayName || '学友' }}</text>
          <button class="text-button cancel-reply" :disabled="sending" @tap="closeReply">关闭</button>
        </view>
        <textarea
          v-model="replyBody"
          class="reply-input reply-sheet-input"
          aria-label="写下回复"
          :disabled="!!pending || sending"
          :focus="composerFocused"
          :adjust-position="false"
          :show-confirm-bar="false"
          :maxlength="500"
          fixed
          confirm-type="send"
          placeholder="写下你的回复"
          @keyboardheightchange="keyboardHeight = $event.detail.height"
          @focus="composerFocused = true"
          @blur="onComposerBlur"
          @input="sendError = ''"
          @confirm="send"
        />
        <view v-if="sendError" class="composer-feedback send-warning" role="alert">{{ sendError }}</view>
        <view v-else-if="pending && !sending" class="composer-feedback send-warning" role="alert">暂未确认发送结果，内容已保留，可以重试。</view>
        <view class="composer-actions">
          <text class="comment-length">{{ replyBody.length }}/500</text>
          <button class="comment-send" :class="{ 'comment-send-disabled': replySendDisabled }" :disabled="replySendDisabled" :loading="sending" @tap="send">
            {{ pending ? '重试发送' : '发送回复' }}
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.comments{padding:22rpx}.comment{display:flex;align-items:flex-start;gap:12rpx;padding:14rpx 8rpx;border-bottom:1rpx solid #e3ece6}.highlighted{background:#e9f5ee;border-radius:12rpx}.comment-avatar{margin:0;padding:0;width:66rpx;height:66rpx;line-height:66rpx;border-radius:50%;flex:none;overflow:hidden;background:#e2eee7;color:#205b43}.comment-avatar image{width:100%;height:100%}.comment-content{flex:1;min-width:0}.comment-name{color:#184c3a;font-size:26rpx;font-weight:600}.comment-body{font-size:28rpx;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8rpx}.comment-reply,.comment-meta{color:#5c7065;font-size:23rpx}.comment-meta{display:flex;align-items:center;justify-content:space-between}.comment-meta .text-button{margin:0;min-height:64rpx}
.comment-is-reply{margin-left:54rpx;padding-left:16rpx;border-left:3rpx solid #d8e7de}
.comment-is-reply .comment-avatar{width:52rpx;height:52rpx;line-height:52rpx}
.comment-reply{color:#446b57;font-size:25rpx}
.comment-composer{margin:20rpx 0 24rpx;padding:20rpx;border:1rpx solid #dce9e0;border-radius:18rpx;background:#f7faf8}
.composer-heading,.composer-actions{display:flex;align-items:center;justify-content:space-between;gap:16rpx}
.composer-label{flex:1;min-width:0;overflow-wrap:anywhere;color:#184c3a;font-size:28rpx;font-weight:600}
.cancel-reply{flex:none;min-height:64rpx;margin:0;padding:0 8rpx}
.reply-input{box-sizing:border-box;width:100%;height:148rpx;padding:18rpx;margin-top:14rpx;border:1rpx solid #dce9e0;border-radius:12rpx;background:#fff;font-size:28rpx;line-height:1.55}
.composer-actions{margin-top:16rpx}.comment-length{flex:none;color:#53695d;font-size:24rpx}
.comment-send{display:flex;align-items:center;justify-content:center;margin:0;min-height:80rpx;min-width:180rpx;padding:12rpx 24rpx;border-radius:40rpx;background:#0e5840;color:#fff;font-size:27rpx;font-weight:600;line-height:1.35}
.comment-send-disabled{background:#e3eee7;color:#53695d}
.composer-feedback{margin-top:12rpx;color:#286649;font-size:25rpx;line-height:1.5}
.send-warning{color:#91442e;background:#fff1eb;border-radius:10rpx;padding:12rpx 16rpx}
.resume-reply{margin:12rpx 0 0}
.reply-overlay,.reply-backdrop{position:fixed;top:0;right:0;bottom:0;left:0}
.reply-overlay{z-index:24}.reply-backdrop{background:rgba(14,34,24,.38)}
.reply-sheet{position:absolute;right:0;left:0;padding:18rpx 26rpx calc(22rpx + env(safe-area-inset-bottom));border-radius:30rpx 30rpx 0 0;background:#fff}
.reply-sheet-keyboard{padding-bottom:20rpx}
.reply-sheet-input{margin-top:4rpx;background:#f3f7f4}
</style>
