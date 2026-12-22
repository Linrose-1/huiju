<script setup lang="ts">
import { ref,watch,onUnmounted } from 'vue'
import { api,errorMessage } from '@/services/api'
import { useSessionStore } from '@/stores/session'
import type { OfficeTypes } from '@/services/api/types'
const props=defineProps<{memberId?:string;mode?:'simple'|'full'}>()
const session=useSessionStore()
const rows=ref<OfficeTypes['PersonalTitle'][]>([]),busy=ref(false),error=ref(''),more=ref(false),saving=ref(false)
let generation=0
async function load(append=false) {
  if (append && (busy.value || !more.value || saving.value)) return
  const current=++generation
  if (!append) { rows.value=[];more.value=saving.value=false }
  busy.value=true;error.value=''
  try {
    const page=await api.personalTitles(rows.value.length,props.memberId,props.mode)
    if (current!==generation) return
    rows.value.push(...page.items)
    more.value=page.hasMore
  } catch(e) { if(current===generation) error.value=errorMessage(e) }
  finally { if(current===generation) busy.value=false }
}
async function choose(id:string) {
  if (props.memberId || saving.value || busy.value) return
  const current=generation
  saving.value=true
  try {
    await api.setFavorite(id)
    if (generation!==current) return
    rows.value.forEach(row=>{row.preferred=row.communityId===id})
    uni.showToast({title:id?'已设为常用':'已取消常用',icon:'none'})
  } catch(e) { if (generation===current) uni.showToast({title:errorMessage(e),icon:'none'}) }
  finally { if (generation===current) saving.value=false }
}
watch([()=>session.epoch,()=>session.token,()=>props.memberId,()=>props.mode],()=>load(),{immediate:true})
onUnmounted(()=>{generation++})
</script>
<template>
  <view v-if="rows.length || error || more || busy" class="identities" :class="{standalone:memberId}">
    <view class="heading">{{ memberId?'社群身份':'我的社群身份' }}</view>
    <scroll-view scroll-y :style="rows.length>3?'height:420rpx':''" @scrolltolower="load(true)">
      <view v-for="(row,index) in rows" :key="index" class="line">
        <view class="names">
          <view>{{ row.label }}<text v-if="row.names.length">·{{ row.names[0] }}</text></view>
          <view v-for="name in row.names.slice(1)" :key="name" class="secondary">兼任 {{ row.label }}·{{ name }}</view>
          <view v-if="!row.names.length" class="secondary">尚未分配职务</view>
        </view>
        <button class="title-btn" v-if="!memberId && row.communityId" :class="{preferred:row.preferred}" :disabled="saving || busy" @click="choose(row.preferred?'':row.communityId)">{{ row.preferred?'取消常用':'设为常用' }}</button>
      </view>
      <view v-if="busy" class="secondary">正在加载身份…</view>
      <button class="title-btn" v-else-if="error || more" @click="load(!!rows.length)">{{error?'加载失败，点此重试':'查看更多身份'}}</button>
      <view v-else-if="rows.length>3" class="secondary">已显示全部身份</view>
    </scroll-view>
    <view v-if="!memberId && rows.length" class="secondary">常用社群影响商友圈和人脉链路的身份展示，不改变可见范围。</view>
  </view>
</template>
<style scoped>
.identities{margin:24rpx 0;padding:24rpx;background:#f1f7f3;color:#194639;border-radius:22rpx}
.standalone{margin:20rpx 26rpx;background:#fff}.heading{font-size:30rpx;font-weight:600;margin-bottom:8rpx}
.line{display:flex;align-items:center;gap:12rpx;padding:14rpx 0;font-size:28rpx;line-height:1.6}
.names{flex:1;min-width:0;overflow-wrap:anywhere}.secondary{font-size:24rpx;color:#547368;line-height:1.6}
.title-btn{margin:0;background:white;color:#16674b;font-size:25rpx;padding:0 18rpx;line-height:80rpx;border-radius:16rpx}.title-btn.preferred{background:#16674b;color:white}.title-btn::after{border:none}
</style>
