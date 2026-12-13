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
const followDisabled = computed(() => busy.value || (!!session.member?.profileComplete && !relation.value))
const friendDisabled = computed(() => followDisabled.value || relation.value?.friendship === 'outgoing')
watch(() => [props.target.memberId, props.revision, props.active, session.token, session.epoch, session.member?.profileComplete], refresh, { immediate: true })
</script>

<template>
  <view v-if="active" class="avatar-overlay">
    <view class="avatar-backdrop" @click="$emit('close')" @touchmove.stop.prevent />
    <view class="avatar-area" role="dialog" aria-label="头像功能区" @touchmove.stop.prevent>
      <view class="avatar-heading">
        <view class="avatar-handle" aria-hidden="true" />
        <view class="avatar-header">
          <image v-if="target.avatarUrl" class="avatar-portrait" :src="mediaUrl(target.avatarUrl)" mode="aspectFill" />
          <view v-else class="avatar-portrait avatar-initial">{{ target.displayName?.slice(0, 1) || '友' }}</view>
          <text class="avatar-name">{{ target.displayName || '商友' }}</text>
          <button class="avatar-close" aria-label="关闭头像功能区" @click="$emit('close')">
            <text class="avatar-close-mark">×</text>
          </button>
        </view>
      </view>
      <view class="avatar-actions">
        <button class="avatar-action" hover-class="avatar-action-pressed" @click="openCard(self)">
          <view class="avatar-action-icon avatar-icon-card">
            <uni-icons type="contact" size="40rpx" color="#146148" />
          </view>
          <text>{{ self ? '我的名片' : '数字名片' }}</text>
        </button>
        <button v-if="self" class="avatar-action" hover-class="avatar-action-pressed" @click="openOwnSettings">
          <view class="avatar-action-icon avatar-icon-connection">
            <uni-icons type="gear" size="40rpx" color="#37618a" />
          </view>
          <text>名片设置</text>
        </button>
        <template v-else>
          <button class="avatar-action" hover-class="avatar-action-pressed" @click="openConnection">
            <view class="avatar-action-icon avatar-icon-connection">
              <uni-icons type="link" size="40rpx" color="#37618a" />
            </view>
            <text>人脉链路</text>
          </button>
          <button class="avatar-action" hover-class="avatar-action-pressed" :class="{ 'avatar-action-disabled': followDisabled }" :disabled="followDisabled" @click="mutate('follow')">
            <view class="avatar-action-icon avatar-icon-follow">
              <uni-icons :type="relation?.following ? 'heart-filled' : 'heart'" size="40rpx" :color="followDisabled ? '#536f62' : '#96465b'" />
            </view>
            <text>{{ relation?.following ? '取消关注' : '关注商友' }}</text>
          </button>
          <button class="avatar-action" hover-class="avatar-action-pressed" :class="{ 'avatar-action-disabled': friendDisabled }" :disabled="friendDisabled" @click="friend">
            <view class="avatar-action-icon avatar-icon-friend">
              <uni-icons type="personadd" size="40rpx" :color="friendDisabled ? '#536f62' : '#8b551b'" />
            </view>
            <text>{{ friendText }}</text>
          </button>
        </template>
      </view>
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
.avatar-area{position:relative;width:100%;padding-bottom:calc(18rpx + env(safe-area-inset-bottom));border-radius:38rpx 38rpx 0 0;background:#fff;box-sizing:border-box;overflow:hidden}
.avatar-heading{padding:18rpx 30rpx 30rpx;background:#e3f0e7}
.avatar-handle{width:64rpx;height:8rpx;margin:0 auto 24rpx;border-radius:4rpx;background:#b8d1c1}
.avatar-header{display:flex;align-items:center;gap:24rpx}
.avatar-portrait{box-sizing:border-box;width:96rpx;height:96rpx;flex:none;border:5rpx solid #fff;border-radius:50%}
.avatar-initial{display:flex;align-items:center;justify-content:center;background:#c2ddcb;font-size:36rpx;color:#14563e}
.avatar-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:36rpx;font-weight:650;color:#183a2b}
.avatar-close{display:flex;align-items:center;justify-content:center;flex:none;margin:0;width:84rpx;height:84rpx;background:transparent;padding:0}
.avatar-close-mark{width:62rpx;height:62rpx;line-height:58rpx;border-radius:50%;background:#d5e7da;color:#355f4c;font-size:44rpx;text-align:center}
.avatar-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:4rpx 30rpx 0}
.avatar-action{box-sizing:border-box;width:100%;min-width:0;min-height:144rpx;margin:0;padding:10rpx 8rpx;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8rpx;text-align:center;background:transparent;color:#20372e;border:0;border-radius:20rpx;font-size:28rpx;font-weight:650;line-height:1.3}
.avatar-action.avatar-action-pressed{background:#f2f6f3}
.avatar-action-icon{display:flex;align-items:center;justify-content:center;width:80rpx;height:80rpx;border-radius:50%}
.avatar-icon-card{background:#ddefe3}
.avatar-icon-connection{background:#e7f0fb}
.avatar-icon-follow{background:#fae9ee}
.avatar-icon-friend{background:#fff0df}
.avatar-action::after,.avatar-close::after{border:0}
.avatar-action.avatar-action-disabled{color:#536f62;background:transparent}
.avatar-action-disabled .avatar-action-icon{background:#f0f5f1}
.avatar-status,.avatar-error{display:block;padding:16rpx 30rpx 0;color:#536f62;font-size:24rpx}
.avatar-error{display:flex;align-items:center;justify-content:space-between;gap:14rpx;color:#9a472b}
.avatar-retry{margin:0;flex:none;min-height:68rpx}
</style>
