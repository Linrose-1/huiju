<script setup lang="ts">
import SubscriptionPanel from './SubscriptionPanel.vue'
import { ref, watch } from 'vue'
import { onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { OpeningInput, OpeningList } from '@/services/api/types'
import { API_BASE_URL } from '@/services/api/environment'
import { useSessionStore } from '@/stores/session'
import { requireProfile, routes } from '@/services/navigation'
import { newRequestId } from '@/services/circle'

type Row = OpeningList['items'][number]
const labels = { pending: '待审核', rejected: '已驳回', awaiting_payment: '已通过 · 待付费', active: '已开通' }
const checkout=ref(''),bottom=ref(0)
const session = useSessionStore()
const records = ref<Row[]>([]), enabled = ref(false), more = ref(false), loading = ref(false), saving = ref(false)
const error = ref(''), warning = ref(''), form = ref<OpeningInput>(), ready = ref(false)
let sequence = 0, draftKey = '', active = false
function clear() {
  checkout.value=''; sequence++; records.value = []; enabled.value = false; ready.value = false
  draftKey = ''; form.value = undefined; error.value = ''; warning.value = ''; more.value = false; loading.value = false
}
watch(() => session.epoch, clear)
watch(form, value => {
  if (!value || !draftKey) return
  try { uni.setStorageSync(draftKey, value) } catch { warning.value = '本机无法保存草稿，请勿离开本页' }
}, { deep: true, flush: 'sync' })
async function edit(row?: Row) {
  if (!form.value && draftKey) {
    draftKey = ''
    await restore()
    if (!active || form.value) return
  }
  if (form.value && !(await uni.showModal({ title: '替换当前草稿？', content: '继续将放弃未提交的内容。' })).confirm) return
  form.value = { id: row?.id ?? newRequestId(), version: row?.version ?? 0, name: row?.name ?? '', contact: row?.contact ?? session.member?.boundPhone ?? '' }
  uni.pageScrollTo({ scrollTop: 0, duration: 150 })
}
async function restore() {
  const key = 'huiju:openings:' + API_BASE_URL + ':' + session.member!.id
  if (draftKey === key) return
  draftKey = key
  try {
    const pending = uni.getStorageSync(key) as OpeningInput
    if (!pending?.id) return
    if (records.value.some(row => row.id === pending.id && row.version > pending.version)) { uni.removeStorageSync(key); return }
    const result = await uni.showModal({ title: '恢复社群开通草稿？', content: pending.name || '上次填写的内容还未提交。', confirmText: '恢复', cancelText: '放弃' })
    if (draftKey !== key || !active) return
    if (result.confirm) form.value = pending
    else if (result.cancel) uni.removeStorageSync(key)
  } catch { warning.value = '暂时无法读取草稿' }
}
async function load(append = false) {
  if (saving.value || (append && (loading.value || !more.value))) { uni.stopPullDownRefresh(); return }
  loading.value = true; error.value = ''
  const id = ++sequence
  try {
    if (!await requireProfile(routes.communityOpening) || !session.member || !active) return
    if (id !== sequence) { if (active && !loading.value) void load(); return }
    const result = await api.openings(append ? records.value.length : 0)
    if (id !== sequence || !active) return
    records.value = append ? [...records.value, ...result.items] : result.items
    more.value = result.hasMore; enabled.value = result.enabled; ready.value = true
    if (!append) uni.setNavigationBarTitle({ title: records.value.length || !enabled.value ? '我的社群开通记录' : '创建我的社群' })
    if (result.enabled && !append) await restore()
  } catch (e) { if (id === sequence) error.value = errorMessage(e) }
  finally { if (id === sequence) loading.value = false; uni.stopPullDownRefresh() }
}
async function submit() {
  if (!form.value || saving.value || loading.value || !enabled.value) return
  const body = { ...form.value, name: form.value.name.trim(), contact: form.value.contact.trim() }
  if (body.name.length < 2 || !/^\+?\d[0-9 -]{5,29}\d$/.test(body.contact)) { error.value = '请填写社群全称和有效的联系电话'; return }
  const epoch = session.epoch, key = draftKey
  saving.value = true; error.value = ''
  let submitted = false
  try {
    const result = await uni.showModal({ title: '提交申请', content: '确认由本人担任「' + body.name + '」负责人？审核通过并完成付费后启用。' })
    if (!result.confirm || !active || epoch !== session.epoch) return
    await api.submitOpening(body)
    if (epoch !== session.epoch) return
    submitted = true; form.value = undefined
    try { uni.removeStorageSync(key) } catch { warning.value = '已提交，本地草稿清理失败' }
    if (active) uni.showToast({ title: '已提交审核' })
  } catch (e) { if (epoch === session.epoch) error.value = errorMessage(e) }
  finally { saving.value = false; if (submitted && active) void load() }
}
onShow(() => { active = true; void load() })
onHide(() => { active = false; sequence++; loading.value = false })
onUnload(() => { active = false; clear() })
onPullDownRefresh(() => { void load() })
onReachBottom(() => { bottom.value++; void load(true) })
</script>
<template>
  <view class="opening">
    <view v-if="ready && enabled" class="office-card">
      <view class="title">独立社群</view>
      <view class="desc">默认仅限邀请加入，会员和费用独立管理。申请通过并完成付费后启用。</view>
      <template v-if="form">
        <view class="label">社群全称</view><input v-model="form.name" :disabled="saving" maxlength="64" placeholder="请输入完整名称" />
        <view class="label">拟任负责人</view><view>{{ session.member?.displayName }}（本人）</view>
        <view class="label">联系电话</view><input v-model="form.contact" :disabled="saving" maxlength="32" placeholder="填写方便联系的电话" />
        <button class="primary" :disabled="saving || loading" :loading="saving" @click="submit">{{ form.version ? '修改后重新提交' : '提交审核' }}</button>
        <button class="link" :disabled="saving" @click="form=undefined">暂存并收起</button>
      </template>
      <button v-else class="primary" :disabled="loading" @click="edit()">填写开通申请</button>
    </view>
    <view v-if="ready && !enabled" class="office-card">暂未开放自主创建社群，已提交的申请继续处理。</view>
    <view v-if="warning" class="notice">{{ warning }}</view>
    <view v-if="error" class="notice">{{ error }}<button class="link" @click="load(!!records.length && more)">重新加载</button></view>
    <view class="title section">社群开通记录</view>
    <view v-for="row in records" :key="row.id" class="office-card">
      <view class="badge">{{ labels[row.state] }}</view><view class="title">{{ row.name }}</view>
      <view class="desc">{{ row.channel === 'pilot' ? '平台代开试点' : '自主申请' }} · {{ row.updatedAt.slice(0,10) }}</view>
      <view v-if="row.reason" class="notice">{{ row.reason }}</view>
      <template v-if="row.state==='awaiting_payment'">
        <button class="link" @click="checkout=checkout===row.id?'':row.id">{{checkout===row.id?'收起办理':'选择套餐与付款'}}</button>
        <SubscriptionPanel v-if="checkout===row.id" :group="'opening-'+row.id" :bottom="bottom"/>
      </template>
      <button v-if="enabled && row.state==='rejected'" class="link" :disabled="saving" @click="edit(row)">修改原申请</button>
    </view>
    <view v-if="loading" class="desc">正在加载…</view>
    <view v-else-if="ready && !records.length" class="desc">暂无申请记录</view>
    <button v-else-if="more" class="link" @click="load(true)">加载更多</button>
  </view>
</template>
<style scoped>
.opening{padding:30rpx 28rpx calc(60rpx + env(safe-area-inset-bottom));color:#16392e;font-size:30rpx;background:#f4f7f5;min-height:100vh;box-sizing:border-box}
.office-card{padding:32rpx;background:#fff;border-radius:24rpx;margin-bottom:24rpx;overflow-wrap:anywhere}.title{font-weight:650;font-size:34rpx}.section{margin:44rpx 0 20rpx}.desc,.notice{font-size:26rpx;color:#687a71;line-height:1.6;margin-top:16rpx}.notice{color:#a55022}.label{font-size:27rpx;margin:30rpx 0 14rpx}
input{height:88rpx;background:#f4f7f5;border-radius:16rpx;padding:0 24rpx}.badge{float:right;color:#126447;background:#edf8f1;font-size:25rpx;padding:8rpx 16rpx;border-radius:12rpx}
button{font-size:29rpx;line-height:88rpx}.primary{margin-top:30rpx;background:#0b6847;color:white;border-radius:44rpx}.link{color:#0b6847;background:transparent}.link::after{border:0}
</style>
