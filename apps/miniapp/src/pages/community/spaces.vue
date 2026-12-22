<script setup lang="ts">
import { ref } from 'vue'
import { onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { Space } from '@/services/api/types'
import { activeSpace, selectSpace } from '@/services/space-context'
import { navigate, requireProfile, routes } from '@/services/navigation'
const items = ref<Space[]>([]), busy = ref(false), error = ref(''), more = ref(false)
let revision = 0
function hide() { revision++; busy.value = false; items.value = [] }
async function load(append = false) {
  if (append && (busy.value || !more.value)) return
  const id = ++revision
  if (!append) { items.value = []; more.value = false }
  busy.value = true
  error.value = ''
  try {
    if (!await requireProfile(routes.spaces) || id !== revision) return
    const page = await api.spaces(items.value.length)
    if (id !== revision) return
    more.value = page.hasMore
    items.value.push(...page.items.filter(i => !items.value.some(r => r.id === i.id)))
  } catch (e) { if (revision === id) error.value = errorMessage(e) }
  finally { if (revision === id) busy.value = false }
}
function enter(item?: Space) {
  selectSpace(item)
  uni.switchTab({ url:routes.circle })
}
onShow(()=>load())
onReachBottom(()=>{if (!error.value) void load(true)})
onPullDownRefresh(()=>load().finally(()=>uni.stopPullDownRefresh()))
onHide(hide)
onUnload(hide)
</script>
<template>
  <view class="office">
    <view class="office-card">
      <view class="title">我的社群</view>
      <view class="desc">选择后，首页和聚会列表只展示该社群的内容。</view>
      <button class="office-btn primary" @click="navigate(routes.discoverGroups)">发现社群、输入邀请码或查看申请</button>
      <button v-if="activeSpace" class="office-btn link" @click="enter()">返回平台首页</button>
    </view>
    <view v-for="item in items" :key="item.id" class="office-card">
      <view class="title">{{ item.name }}</view>
      <view class="desc">{{ item.registered ? '正式在册会员' : '普通成员' }} · {{ item.mode === 'private' ? '独立私域' : '开放运营' }}</view>
      <button class="office-btn primary" @click="enter(item)">{{ activeSpace?.id === item.id ? '进入当前社群' : '进入社群' }}</button>
      <button class="office-btn link" @click="navigate(routes.joinGroup + '?id=' + item.id)">社群详情与邀请</button>
    </view>
    <view v-if="busy" class="desc">正在加载…</view>
    <view v-else-if="error" class="note" @click="load(!!items.length)">{{ error }} · 重试</view>
    <button v-else-if="more" class="office-btn link" @click="load(true)">加载更多</button>
    <view v-else class="desc">{{ items.length ? '已显示全部社群' : '暂无已加入的社群' }}</view>
  </view>
</template>
<style scoped src="./office.css"></style>
