<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { JoinQueue } from '@/services/api/types'
type Item = JoinQueue['items'][number]
const props = defineProps<{readOnly?:boolean; group:string; bottom:number}>()
const ask = (content:string) => new Promise<boolean>(resolve=>uni.showModal({ title:'处理入群申请',content,success:r=>resolve(r.confirm),fail:()=>resolve(false) }))
watch(()=>props.bottom,()=>{if (more.value && !error.value) void load(true)})
const beijingTime = (value:string) => new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16).replace('T',' ')
const busy = ref(false), more = ref(false), rows = ref<Item[]>([]), error = ref('')
let generation = 0
async function load(append = false) {
  if (append && (!more.value || busy.value)) return
  const id = ++generation
  busy.value = true
  error.value = ''
  if (!append) { rows.value = []; more.value = false }
  try {
    const result = await api.joinQueue(props.group, rows.value.length)
    if (generation!==id) return
    rows.value.push(...result.items.filter(item=>!rows.value.some(r=>r.id===item.id)))
    more.value = result.hasMore
  } catch(e) { if (generation===id) error.value=errorMessage(e) }
  finally { if (generation===id) busy.value=false }
}
async function decide(item:Item, approve:boolean) {
  if (props.readOnly) return
  if (busy.value) return
  const id = generation
  busy.value = true
  try {
    if (!await ask((approve?'通过':'拒绝') + item.name + '（' + item.number + '）的入群申请？') || generation!==id) return
    await api.decideJoin(props.group,item.id,approve)
    if (generation!==id) return
    uni.showToast({title:'已处理申请'})
    await load()
  } catch (e) { if (generation===id) error.value = errorMessage(e) }
  finally { if (generation===id) busy.value=false }
}
watch(()=>props.group,()=>load())
onMounted(()=>load())
onUnmounted(()=>{ generation++ })
</script>
<template>
  <view class="office-card">
    <view class="title">入群审核</view>
    <view class="desc">通过后成为普通成员，不授予在册资格。</view>
    <view v-for="item in rows" :key="item.id" class="entry">
      <view>{{ item.name }} · {{ item.number }}</view>
      <view class="desc">{{ beijingTime(item.createdAt) }} · {{ item.invited ? '受邀申请' : '自主申请' }}</view>
      <button class="office-btn link" :disabled="readOnly || busy" @click="decide(item,true)">通过</button>
      <button class="office-btn link" :disabled="readOnly || busy" @click="decide(item,false)">拒绝</button>
    </view>
    <view v-if="busy" class="desc">正在处理…</view>
    <view v-else-if="error" class="note">{{ error }}</view>
    <view v-else-if="!rows.length" class="desc">暂无待审申请</view>
    <view v-else-if="!more" class="desc">已显示全部待审申请</view>
    <button v-if="more" class="office-btn link" :disabled="busy" @click="load(true)">{{ error ? '重试加载' : '加载更多' }}</button>
    <button class="office-btn link" :disabled="busy" @click="load()">刷新申请</button>
  </view>
</template>
<style scoped>
@import './office.css';
.entry{border-bottom:1rpx solid #e4ede7;padding:24rpx 0}.link{display:inline-block;padding:0 32rpx 0 0;margin-top:0}
</style>
