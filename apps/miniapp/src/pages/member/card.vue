<script setup lang="ts">
import PageReturn from '@/components/base/PageReturn.vue'
import { ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { api, ApiError, errorMessage, refreshMember } from '@/services/api'
import type { MemberCard as Card } from '@/services/api/types'
import { routes, loginPage, navigate } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import RequestState from '@/components/base/RequestState.vue'
import MemberTitles from '@/components/business/MemberTitles.vue'
import MemberCard from '@/components/business/MemberCard.vue'
import AvatarActions from '@/components/business/AvatarActions.vue'
import { useAvatarArea } from '@/services/avatar-area'
const { avatarTarget, avatarRevision, avatarVisible, closeAvatar } = useAvatarArea()
const session = useSessionStore(), id = ref(''), card = ref<Card | null>(null), loading = ref(false), error = ref(''), needsProfile = ref(false)
const mode = ref<'simple' | 'full' | undefined>()
let generation = 0, visible = false
function completeProfile() { loginPage(routes.memberCard + '?id=' + encodeURIComponent(id.value) + (mode.value ? '&mode=' + mode.value : '')) }
const restricted = ref(false)
async function load() {
  const current = ++generation
  restricted.value = false; card.value = null; error.value = ''; needsProfile.value = false; loading.value = false
  if (!id.value) { error.value = '名片链接无效'; return }
  if (!session.token) { card.value = null; needsProfile.value = true; return }
  loading.value = true
  try {
    const member = await refreshMember()
    if (current !== generation) return
    if (!member?.profileComplete) { card.value = null; needsProfile.value = true; return }
    const result = await api.memberCard(id.value, mode.value)
    if (current === generation) card.value = result
  } catch (e) {
    if (current !== generation) return
    if (e instanceof ApiError && e.code === 'COMMUNITY_CARD_RESTRICTED') restricted.value = true
    else if (e instanceof ApiError && (e.status === 401 || e.code === 'PROFILE_INCOMPLETE')) { card.value = null; needsProfile.value = true }
    else error.value = errorMessage(e)
  } finally { if (current === generation) loading.value = false }
}
const stop = watch(() => [session.token, session.epoch], () => {
  generation++; card.value = null; restricted.value = false; error.value = ''; loading.value = false
  if (visible) void load()
}, { flush: 'sync' })
onLoad(options => {
  id.value = typeof options?.id === 'string' ? options.id : ''
  mode.value = options?.mode === 'full' || options?.mode === 'simple' ? options.mode : undefined
  if (mode.value) uni.setNavigationBarTitle({ title: mode.value === 'full' ? '详版名片' : '数字名片' })
})
onShow(() => { visible = true; void load() })
onHide(() => { visible = false; generation++; card.value = null; loading.value = false })
onUnload(() => { generation++; stop() })
</script>
<template>
  <view class="card-page">
    <PageReturn />
    <RequestState
      :loading="loading"
      :error="error"
      @retry="load"
    />
    <view
      v-if="needsProfile && !loading"
      class="profile-gate"
    >
      <uni-icons
        type="locked"
        size="66rpx"
        color="#247759"
      /><view class="gate-heading">完善资料后查看会员名片</view><view class="gate-copy">请先绑定手机号，并设置头像和用户名称。</view><button
        class="primary"
        @click="completeProfile"
      >
        {{ session.token ? '完善资料' : '登录并完善资料' }}
      </button>
    </view>
    <view v-if="restricted" class="profile-gate">
      <view class="gate-heading">仅限本社群在册会员查看</view>
      <view class="gate-copy">你仍可查看非会用户开放的名片信息。</view>
    </view>
    <MemberTitles v-if="card" :member-id="id" :mode="mode" />
    <MemberCard
      v-if="card"
      :card="card"
      :member-id="id"
    />
    <view
      v-if="card && id !== session.member?.id"
      class="connection-entry"
    >
      <button
        class="secondary"
        @click="navigate(routes.connection+'?id='+encodeURIComponent(id))"
      >
        查看我与 TA 的人脉链路
      </button>
    </view>
    <AvatarActions v-if="avatarTarget" :target="avatarTarget" :revision="avatarRevision" :active="avatarVisible" @close="closeAvatar" />
  </view>
</template>
<style scoped>
.card-page{min-height:100vh;background:#eff7f3}.profile-gate{margin:40rpx 26rpx 0;text-align:center;background:#fff;border-radius:24rpx;padding:42rpx 30rpx}.gate-heading{font-size:32rpx;font-weight:600;margin:20rpx 0}.gate-copy{font-size:26rpx;color:#7b8982;line-height:1.7;margin-bottom:30rpx}.profile-gate button{font-size:29rpx;min-height:82rpx}
.connection-entry{margin:0 26rpx;padding:24rpx 0 calc(32rpx + env(safe-area-inset-bottom))}.connection-entry .secondary{font-size:28rpx;min-height:88rpx}
</style>
