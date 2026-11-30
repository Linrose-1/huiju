<script setup lang="ts">
/* global getCurrentPages: readonly */
import { computed, ref, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import { mediaUrl } from '@/services/api/environment'
import type { AvatarTarget } from '@/services/avatar-area'
import { loginPage, navigate, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'

const props = withDefaults(defineProps<{ target: AvatarTarget; revision: number; active?: boolean }>(), { active: true })
const emit = defineEmits<{ close: []; followChange: [] }>()
const session = useSessionStore()
const targetId = computed(() => encodeURIComponent(props.target.memberId))
const self = computed(() => session.member?.id === props.target.memberId)
const relation = ref<Awaited<ReturnType<typeof api.memberSocial>> | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
let version = 0

async function refresh() {
  const current = ++version
  relation.value = null
  error.value = ''
  loading.value = false
  busy.value = false
  if (!props.active || self.value || !session.member?.profileComplete) return
  loading.value = true
  try {
    const result = await api.memberSocial(props.target.memberId)
    if (current === version) relation.value = result
  } catch (e) { if (current === version) error.value = errorMessage(e) }
  finally { if (current === version) loading.value = false }
}

function canAct() {
  if (session.member?.profileComplete) return true
  const page = getCurrentPages().slice(-1)[0] as { route?: string; options?: Record<string, string> } | undefined
  const params = Object.entries(page?.options ?? {}).map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&')
  loginPage(page?.route ? '/' + page.route + (params ? '?' + params : '') : routes.circle)
  return false
}

function openCard(full = false) {
  if (canAct()) navigate(routes.memberCard + '?id=' + targetId.value + '&mode=' + (full ? 'full' : 'simple'))
}
function openConnection() {
  if (canAct()) navigate(routes.connection + '?id=' + targetId.value + '&fromAvatar=1')
}
function openOwnSettings() {
  if (canAct()) navigate(routes.cardSettings)
}
async function mutate(action: 'follow' | 'friend') {
  if (!canAct() || !relation.value || busy.value) return
  const current = version, id = props.target.memberId
  error.value = ''
  busy.value = true
  try {
    if (action === 'follow') await api.followMember(id, !relation.value.following)
    else await api.requestMemberFriend(id)
    if (current === version) {
      if (action === 'follow') emit('followChange')
      await refresh()
    }
  } catch (e) { if (current === version) error.value = errorMessage(e) }
  finally { if (current === version) busy.value = false }
}
function friend() {
  if (!canAct()) return
  if (relation.value?.friendship === 'friends') openCard(true)
  else if (relation.value?.friendship === 'incoming') navigate(routes.friendRequests)
  else if (relation.value?.friendship === 'none') void mutate('friend')
}
const friendText = computed(() => {
  if (relation.value?.friendship === 'friends') return '查看详版名片'
  if (relation.value?.friendship === 'incoming') return '处理好友申请'
  if (relation.value?.friendship === 'outgoing') return '待通过'
  return '加为好友'
})
const unresolved = computed(() => !!session.member?.profileComplete && !relation.value)
watch(() => [props.target.memberId, props.revision, props.active, session.token, session.epoch, session.member?.profileComplete], refresh, { immediate: true })
</script>

<template>
  <view v-if="active" class="avatar-overlay">
    <view class="avatar-backdrop" @click="$emit('close')" @touchmove.stop.prevent />
    <view class="avatar-area" role="dialog" aria-label="头像功能区" @touchmove.stop.prevent>
      <view class="avatar-header">
        <image v-if="target.avatarUrl" class="avatar-portrait" :src="mediaUrl(target.avatarUrl)" mode="aspectFill" />
        <view v-else class="avatar-portrait avatar-initial">{{ target.displayName?.slice(0, 1) || '友' }}</view>
        <text class="avatar-name">{{ target.displayName || '商友' }}</text>
        <button class="avatar-close" aria-label="关闭头像功能区" @click="$emit('close')">×</button>
      </view>
      <button class="avatar-action" @click="openCard(self)">
        <uni-icons type="contact" size="36rpx" color="#146148" />
        <text>{{ self ? '我的名片' : '数字名片' }}</text>
        <text class="avatar-arrow">›</text>
      </button>
      <button v-if="self" class="avatar-action" @click="openOwnSettings">
        <uni-icons type="gear" size="36rpx" color="#146148" />
        <text>名片设置</text>
        <text class="avatar-arrow">›</text>
      </button>
      <template v-else>
        <button class="avatar-action" @click="openConnection">
          <uni-icons type="personadd" size="36rpx" color="#146148" />
          <text>人脉链路</text>
          <text class="avatar-arrow">›</text>
        </button>
        <button class="avatar-action" :class="{ 'avatar-action-disabled': busy || unresolved }" :disabled="busy || unresolved" @click="mutate('follow')">
          <uni-icons type="heart" size="36rpx" color="#146148" />
          <text>{{ relation?.following ? '取消关注' : '关注商友' }}</text>
        </button>
        <button class="avatar-action" :class="{ 'avatar-action-disabled': busy || unresolved || relation?.friendship === 'outgoing' }" :disabled="busy || unresolved || relation?.friendship === 'outgoing'" @click="friend">
          <uni-icons type="personadd" size="36rpx" color="#146148" />
          <text>{{ friendText }}</text>
          <text v-if="relation?.friendship === 'friends' || relation?.friendship === 'incoming'" class="avatar-arrow">›</text>
        </button>
      </template>
      <text v-if="loading" class="avatar-status">正在同步关系状态…</text>
      <view v-if="error" class="avatar-error">
        <text>{{ error }}</text>
        <button class="text-button avatar-retry" @click="refresh">重试</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.avatar-overlay{position:fixed;inset:0;z-index:100;display:flex;align-items:flex-end}
.avatar-backdrop{position:absolute;inset:0;background:#12271d58}
.avatar-area{position:relative;width:100%;padding:24rpx 30rpx calc(22rpx + env(safe-area-inset-bottom));border-radius:30rpx 30rpx 0 0;background:#f8fbf9;box-sizing:border-box}
.avatar-header{display:flex;align-items:center;gap:20rpx;padding:4rpx 0 22rpx;border-bottom:1rpx solid #e3ede7}
.avatar-portrait{width:76rpx;height:76rpx;flex:none;border-radius:50%}
.avatar-initial{display:flex;align-items:center;justify-content:center;background:#e6f0e9;font-size:32rpx;color:#1a664e}
.avatar-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:34rpx;font-weight:650;color:#20372e}
.avatar-close{margin:0;width:78rpx;height:78rpx;line-height:78rpx;background:transparent;color:#536f62;font-size:46rpx;padding:0}
.avatar-action{margin:0;padding:0 12rpx;min-height:87rpx;display:flex;align-items:center;gap:20rpx;text-align:left;background:transparent;color:#243d31;border-bottom:1rpx solid #e3ede7;font-size:30rpx}
.avatar-action::after,.avatar-close::after{border:0}
.avatar-action-disabled{color:#687d72;background:transparent}
.avatar-arrow{margin-left:auto;color:#547565;font-size:36rpx}
.avatar-status,.avatar-error{display:block;padding:16rpx 10rpx 0;color:#536f62;font-size:24rpx}
.avatar-error{display:flex;align-items:center;justify-content:space-between;gap:14rpx;color:#9a472b}
.avatar-retry{margin:0;flex:none;min-height:68rpx}
</style>
