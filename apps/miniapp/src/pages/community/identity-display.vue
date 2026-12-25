<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import PageReturn from '@/components/base/PageReturn.vue'
import RequestState from '@/components/base/RequestState.vue'
import { api, ApiError, errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { API_BASE_URL, mediaUrl } from '@/services/api/environment'
import { hasPreviousPage, loginPage, navigate, routes } from '@/services/navigation'
import { bootstrapIdentity } from '@/services/wechat'
import { useSessionStore } from '@/stores/session'

type Identity = OfficeTypes['PersonalTitle'] & { communityId: string }
const session = useSessionStore()
const rows = ref<Identity[]>([]), selected = ref(''), preferred = ref('')
const busy = ref(false), loaded = ref(false), more = ref(false), saving = ref(false)
const error = ref(''), warning = ref(''), needsProfile = ref(false)
const example = computed(() => selected.value
  ? rows.value.find(row => row.communityId === selected.value)
  : rows.value.find(row => row.names.length))
let revision = 0, offset = 0, draftKey = '', edited = false

function clear() {
  revision++
  offset = 0
  rows.value = []
  preferred.value = selected.value = draftKey = error.value = warning.value = ''
  busy.value = more.value = loaded.value = saving.value = needsProfile.value = edited = false
}
function describes(row: Identity) {
  const extra = row.names.slice(1)
  const note = !row.names.length ? '尚未分配职务' : extra.length ? '兼任' + extra.join('、') : ''
  return [row.fullName || row.label, note].filter(Boolean).join(' · ')
}
function storeDraft(value?: string) {
  try {
    if (!draftKey) throw new Error()
    if (value === undefined) uni.removeStorageSync(draftKey)
    else uni.setStorageSync(draftKey, { value })
  } catch {
    warning.value = value === undefined ? '本机未能清除草稿' : '本机无法保存草稿，请勿离开本页'
  }
}
function choose(id: string) {
  if (!loaded.value || busy.value || saving.value || (id && !rows.value.some(row => row.communityId === id))) return
  warning.value = ''
  edited = true
  selected.value = id
  storeDraft(id === preferred.value ? undefined : id)
}
async function restoreDraft(current: number) {
  if (!draftKey || edited) return
  try {
    const id = uni.getStorageSync(draftKey)?.value
    if (typeof id !== 'string') return
    if (id === preferred.value) { storeDraft(); return }
    if (id && !rows.value.some(row => row.communityId === id)) {
      if (!more.value) { warning.value = ''; storeDraft() }
      else warning.value = '有未保存的选择，请加载更多社群后核对。'
      return
    }
    warning.value = ''
    const result = await uni.showModal({
      title: '恢复上次的选择？', content: '上次未保存的选择还在，恢复后仍需点「保存设置」才会生效。',
      confirmText: '恢复', cancelText: '放弃',
    })
    if (current !== revision) return
    if (result.confirm) { selected.value = id; edited = true }
    else if (result.cancel) storeDraft()
  } catch {
    if (current === revision) warning.value = '本机无法读取草稿，请重新选择。'
  }
}
function inaccessible(e: unknown) {
  return e instanceof ApiError && ([401, 403, 404].includes(e.status) || e.code === 'STALE_REQUEST')
}
async function load(append = false) {
  if (saving.value || (append && (busy.value || !more.value))) return
  if (!append) clear()
  const current = ++revision
  busy.value = true
  error.value = ''
  try {
    if (!append) {
      await bootstrapIdentity()
      if (current !== revision) return
      if (!session.token || !session.member?.profileComplete) { needsProfile.value = true; return }
      if (session.member.id && API_BASE_URL) draftKey = 'huiju:identity-display:' + API_BASE_URL + ':' + session.member.id
    }
    const page = await api.personalTitles(offset)
    if (current !== revision) return
    const merged = new Map(rows.value.map(item => [item.communityId, item]))
    for (const row of page.items) {
      if (!row.communityId) continue
      merged.set(row.communityId, { ...row, communityId: row.communityId })
      if (row.preferred) preferred.value = row.communityId
    }
    rows.value = Array.from(merged.values())
    if (!edited) selected.value = preferred.value
    offset += page.items.length
    more.value = page.hasMore && page.items.length > 0
    loaded.value = true
    await restoreDraft(current)
  } catch (e) {
    if (current !== revision) return
    if (inaccessible(e)) clear()
    error.value = errorMessage(e)
  } finally { if (current === revision) busy.value = false }
}
function returnToCard() {
  if (hasPreviousPage()) uni.navigateBack()
  else navigate(routes.cardSettings, true)
}
async function persist(id: string, current: number) {
  try {
    await api.setFavorite(id)
  } catch (e) {
    if (current !== revision || !(e instanceof ApiError) || e.code !== 'NETWORK_ERROR') throw e
    // 保存回包丢失时先核对。本人列表将已设优先的社群排在最前。
    const page = await api.personalTitles(0)
    if ((page.items.find(row => row.preferred)?.communityId ?? '') !== id) throw e
  }
}
async function save() {
  if (saving.value || busy.value || !loaded.value || !rows.value.length || !session.member?.profileComplete) return
  if (selected.value === preferred.value) { returnToCard(); return }
  const current = revision
  saving.value = true
  warning.value = ''
  try {
    await persist(selected.value, current)
    if (current !== revision) return
    preferred.value = selected.value
    storeDraft()
    uni.showToast({ title: '设置已保存', icon: 'success' })
    returnToCard()
  } catch (e) {
    if (current !== revision) return
    if (inaccessible(e)) { clear(); error.value = errorMessage(e); return }
    warning.value = errorMessage(e)
    uni.showToast({ title: warning.value, icon: 'none' })
  } finally { if (current === revision) saving.value = false }
}

// 登录引导期间允许初次建立会话。读取本人身份后，切换账号立即擦除上一人的状态。
watch(() => [session.token, session.epoch, session.member?.id], () => {
  if (!draftKey && !loaded.value) return
  clear()
  error.value = '登录状态已变化，请重新加载'
}, { flush: 'sync' })
onShow(() => load())
onPullDownRefresh(() => load().finally(() => uni.stopPullDownRefresh()))
onReachBottom(() => { if (!error.value) void load(true) })
onHide(clear)
onUnload(clear)
</script>

<template>
  <view class="identity-page">
    <PageReturn />
    <view class="question">优先展示哪个社群的身份？</view>
    <view class="intro">用于商友圈和人脉链路。你和对方有多个共同社群时，优先展示所选社群的主要职务。</view>
    <view
      v-if="needsProfile"
      class="message"
    >
      完善资料后才能设置社群身份展示
      <button
        class="text-button"
        @click="loginPage(routes.identityDisplay)"
      >
        去完善资料
      </button>
    </view>
    <RequestState
      v-else-if="!loaded"
      :loading="busy"
      :error="error"
      @retry="load()"
    />
    <template v-else>
      <view
        v-if="!rows.length"
        class="message"
      >
        暂无可设置的在册社群。成为在册会员后可选择优先社群，职务由社群管理员认定。
      </view>
      <template v-else>
        <view class="choices">
          <button
            v-for="row in rows"
            :key="row.communityId"
            class="choice"
            :class="{ picked: selected === row.communityId }"
            :disabled="busy || saving"
            :aria-label="(selected === row.communityId ? '已选中，' : '') + row.label + '，' + row.names.join('、')"
            @click="choose(row.communityId)"
          >
            <view class="mark">
              <view
                v-if="selected === row.communityId"
                class="tick"
              />
            </view>
            <view class="words">
              <view class="title">{{ row.label }}{{ row.names.length ? ' · ' + row.names[0] : '' }}</view>
              <view class="description">{{ describes(row) }}</view>
            </view>
            <text
              v-if="preferred === row.communityId"
              class="status"
            >
              已设优先
            </text>
          </button>
          <view
            v-if="error"
            class="tail"
          >
            <view class="error">{{ error }}</view>
            <button
              class="text-button"
              @click="load(true)"
            >
              重新加载
            </button>
          </view>
          <view
            v-else-if="busy"
            class="tail"
          >
            正在加载…
          </view>
          <button
            v-else-if="more"
            class="load-more"
            @click="load(true)"
          >
            加载更多社群
          </button>
          <view
            v-else-if="rows.length > 10"
            class="tail"
          >
            已显示全部社群
          </view>
          <button
            class="choice"
            :class="{ picked: !selected }"
            :disabled="busy || saving"
            @click="choose('')"
          >
            <view class="mark">
              <view
                v-if="!selected"
                class="tick"
              />
            </view>
            <view class="words">
              <view class="title">不指定，由系统选择</view>
              <view class="description">优先显示最早加入的合适共同社群身份</view>
            </view>
          </button>
        </view>
        <view class="example">
          <view class="example-caption">展示示例</view>
          <view class="example-body">
            <view class="hills"><view class="ridge" /><view class="ridge second" /></view>
            <view class="portrait">
              <image
                v-if="session.member?.avatarUrl"
                class="portrait-image"
                mode="aspectFill"
                :src="mediaUrl(session.member.avatarUrl)"
              />
              <uni-icons
                v-else
                type="person-filled"
                size="50rpx"
                color="#15533F"
              />
            </view>
            <view class="words">
              <view class="title">{{ session.member?.displayName }}</view>
              <view class="example-role">{{ example?.names.length ? example.label + ' · ' + example.names[0] : '暂无可展示的职务' }}</view>
            </view>
          </view>
          <view
            v-if="!example?.names.length"
            class="description"
          >
            职务由社群管理员认定，尚未分配的职务不会对外展示。
          </view>
          <view
            v-else-if="selected"
            class="description"
          >
            假设你和对方都在这个社群，且身份允许对方查看。
          </view>
          <view
            v-else
            class="description"
          >
            假设这是你最早加入且对方有权查看身份的共同社群。
          </view>
        </view>
        <view class="note">
          <view>{{ selected ? '没有共同社群时，只展示你指定且对方有权查看的身份。' : '没有共同社群时，不展示你的职务。' }}</view>
          <view>此处设置不会切换社群或改变可见范围。</view>
        </view>
      </template>
      <view
        v-if="warning"
        class="error"
      >
        {{ warning }}
      </view>
      <view class="actions">
        <button
          v-if="rows.length"
          class="save"
          :disabled="saving || busy"
          :loading="saving"
          @click="save"
        >
          保存设置
        </button>
        <button
          v-else
          class="save"
          @click="returnToCard"
        >
          返回名片设置
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.identity-page { min-height:100vh; padding:36rpx 30rpx calc(168rpx + env(safe-area-inset-bottom)); background:#fdfdfc; color:#172832; line-height:1.45; }
.question { font-size:32rpx; font-weight:700; }
.intro { margin:20rpx 0 26rpx; color:#616d7d; font-size:26rpx; line-height:1.65; }
.choices, .message { background:#fff; border:1rpx solid #ecefeb; border-radius:18rpx; overflow:hidden; }
.message { padding:34rpx; color:#616d7d; line-height:1.7; }
.choice { position:relative; display:flex; align-items:center; gap:22rpx; width:100%; min-height:156rpx; padding:28rpx 26rpx; text-align:left; color:#172832; background:#fff; border-radius:0; }
.choice + .choice::before { content:''; position:absolute; top:0; left:26rpx; right:26rpx; height:1rpx; background:#edf0ee; }
.mark { display:flex; justify-content:center; align-items:center; flex:none; width:40rpx; height:40rpx; border:2rpx solid #82968c; border-radius:50%; }
.choice.picked { background:#edf5f1; }
.picked .mark { background:#15533f; border-color:#15533f; }
.tick { width:12rpx; height:22rpx; border:solid #fff; border-width:0 4rpx 4rpx 0; transform:translateY(-3rpx) rotate(45deg); }
.words { position:relative; min-width:0; flex:1; overflow-wrap:anywhere; }
.title { font-size:30rpx; font-weight:700; }
.description { margin-top:8rpx; font-size:25rpx; line-height:1.55; color:#616d7d; }
.status { font-size:24rpx; flex:none; color:#15533f; }
.tail { padding:18rpx 24rpx; color:#616d7d; font-size:24rpx; text-align:center; }
.load-more { color:#15533f; font-size:26rpx; background:#fff; min-height:84rpx; line-height:84rpx; }
.example { margin:24rpx 0 26rpx; padding:26rpx 28rpx; border:1rpx solid #ecefeb; border-radius:18rpx; background:#fff; }
.example-caption { color:#616d7d; font-size:27rpx; font-weight:650; }
.example-body { position:relative; display:flex; align-items:center; gap:22rpx; margin:20rpx 0 18rpx; }
.hills { position:absolute; right:-28rpx; bottom:0; width:228rpx; height:92rpx; overflow:hidden; opacity:.24; }
.ridge { position:absolute; top:44rpx; left:16rpx; width:148rpx; height:112rpx; border-radius:30rpx; background:linear-gradient(135deg, #c7e1d5, #fff 40%); transform:scaleY(.55) rotate(45deg); }
.ridge.second { left:96rpx; top:30rpx; box-shadow:-4rpx -4rpx 0 #fff, -6rpx -6rpx 0 #83b9a1, -10rpx -10rpx 0 #fff, -12rpx -12rpx 0 #83b9a1; }
.portrait { display:flex; align-items:center; justify-content:center; flex:none; overflow:hidden; width:96rpx; height:96rpx; border-radius:50%; border:3rpx solid #fff; background:#edf5f1; box-shadow:0 2rpx 9rpx rgba(21,83,63,.18); }
.portrait-image { width:100%; height:100%; }
.example-role { font-size:28rpx; margin-top:4rpx; color:#15533f; }
.note { padding:22rpx 26rpx; margin-bottom:18rpx; border-radius:18rpx; font-size:25rpx; line-height:1.7; color:#15533f; background:#edf5f1; }
.actions { position:fixed; z-index:5; bottom:0; left:0; right:0; padding:24rpx 30rpx calc(14rpx + env(safe-area-inset-bottom)); background:#fff; border-top:1rpx solid #edf0ee; }
.save { width:100%; padding:18rpx 22rpx; min-height:84rpx; color:#fff; background:#15533f; border-radius:16rpx; font-size:32rpx; font-weight:650; }
</style>
