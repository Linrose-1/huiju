<script setup lang="ts">
import { ref } from 'vue'
import { onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { Discovery, MyRequests } from '@/services/api/types'
import { navigate, requireProfile, routes } from '@/services/navigation'
const names = { free:'自由加入', review:'需审核', invitation:'仅限邀请' }
const states = { pending:'待审核', approved:'已通过', rejected:'未通过' }
const mine = ref(false), search = ref(''), code = ref(''), query = ref('')
const groups = ref<Discovery['items']>([]), applications = ref<MyRequests['items']>([])
const error = ref(''), busy = ref(false), more = ref(false)
let generation = 0
function hide() { generation++; busy.value = false; groups.value = []; applications.value = [] }
function open() {
  const scene = code.value.trim()
  if (!/^i[a-f0-9]{24}$/.test(scene)) { uni.showToast({title:'请核对社群邀请码',icon:'none'}); return }
  navigate(routes.joinGroup+'?scene='+scene)
}
async function load(append = false) {
  if (append && (!more.value || busy.value)) return
  const request = ++generation
  if (!append) { groups.value = []; applications.value = []; more.value = false; query.value = search.value.trim() }
  busy.value = true
  error.value = ''
  try {
    if (mine.value) {
      if (!await requireProfile(routes.discoverGroups) || generation !== request) return
      const page = await api.myRequests(applications.value.length)
      if (request !== generation) return
      applications.value.push(...page.items.filter(i=>!applications.value.some(row=>row.id===i.id)))
      more.value = page.hasMore
    } else {
      const page = await api.discover(query.value,groups.value.length)
      if (request !== generation) return
      groups.value.push(...page.items.filter(i=>!groups.value.some(row=>row.id===i.id)))
      more.value = page.hasMore
    }
  } catch (e) { if (generation===request) error.value = errorMessage(e) }
  finally { if (generation===request) busy.value = false }
}
function change() { mine.value = !mine.value; void load() }
onShow(()=>load())
onHide(hide)
onUnload(hide)
onPullDownRefresh(()=>load().finally(()=>uni.stopPullDownRefresh()))
onReachBottom(()=>{ if (!error.value) void load(true) })
</script>
<template>
  <view class="office">
    <view class="office-card">
      <view class="title">{{ mine ? '我的入群申请' : '发现社群' }}</view>
      <button class="office-btn link" @click="change">{{ mine ? '返回发现社群' : '我的入群申请 ›' }}</button>
      <template v-if="!mine">
        <input class="office-input" v-model="code" :maxlength="32" placeholder="粘贴社群邀请码" @confirm="open" />
        <button v-if="code" class="office-btn primary" @click="open">查看邀请</button>
        <input class="office-input" v-model="search" :maxlength="64" placeholder="输入社群名称" confirm-type="search" @confirm="load()" />
        <button class="office-btn primary" @click="load()">搜索开放社群</button>
      </template>
    </view>
    <view v-for="item in groups" :key="item.id" class="office-card" @click="navigate(routes.joinGroup+'?id='+item.id)">
      <view class="title">{{ item.name }}</view><view class="desc">{{ names[item.join] }} · 查看详情 ›</view>
    </view>
    <view v-for="item in applications" :key="item.id" class="office-card">
      <view class="title">{{ item.name }}</view><view class="desc">{{ states[item.state] }} · {{ item.createdAt.slice(0,10) }}</view>
    </view>
    <view v-if="busy" class="desc">正在加载…</view>
    <view v-else-if="error" class="note" @click="load(!!(applications.length || groups.length))">{{ error }} · 重试</view>
    <button v-else-if="more" class="office-btn link" @click="load(true)">加载更多</button>
    <view v-else class="desc">{{ groups.length || applications.length ? '已显示全部' : mine ? '暂无入群申请' : '没有找到开放社群' }}</view>
  </view>
</template>
<style scoped src="./office.css"></style>
