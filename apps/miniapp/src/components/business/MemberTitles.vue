<script setup lang="ts">
import { ref,watch,onUnmounted } from 'vue'
import { api,errorMessage } from '@/services/api'
import { useSessionStore } from '@/stores/session'
import type { OfficeTypes } from '@/services/api/types'
import { spaceIcon } from './space-icon'
const props=defineProps<{memberId?:string;mode?:'simple'|'full'}>()
const session=useSessionStore()
const rows=ref<OfficeTypes['PersonalTitle'][]>([]),busy=ref(false),error=ref(''),more=ref(false),saving=ref(false)
const editing = ref(false)
let generation=0
async function load(append=false) {
  if (append && (busy.value || !more.value || saving.value)) return
  const current=++generation
  if (!append) { rows.value=[];more.value=saving.value=editing.value=false }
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
  if (props.memberId || !editing.value || saving.value || busy.value) return
  const current=generation
  saving.value=true
  try {
    await api.setFavorite(id)
    if (generation!==current) return
    rows.value.forEach(row=>{row.preferred=row.communityId===id})
    editing.value = false
    uni.showToast({title:id?'已设为常用':'已取消常用',icon:'none'})
  } catch(e) { if (generation===current) uni.showToast({title:errorMessage(e),icon:'none'}) }
  finally { if (generation===current) saving.value=false }
}
watch([()=>session.epoch,()=>session.token,()=>props.memberId,()=>props.mode],()=>load(),{immediate:true})
onUnmounted(()=>{generation++})
</script>
<template>
  <view v-if="rows.length || error || more || busy" class="identities" :class="{standalone:memberId}">
    <view class="heading">
      <text>{{ memberId?'社群身份':'我的社群身份' }}</text>
      <button v-if="!memberId && rows.length" class="edit-titles" :disabled="saving" @click="editing = !editing">
        {{ editing ? '取消' : '设置常用' }}
        <image v-if="!editing" class="right-icon" src="/static/self-ui/right.png" />
      </button>
    </view>
    <view v-if="editing" class="secondary help-text">常用社群影响商友圈和人脉链路的身份展示，不改变可见范围。</view>
    <scroll-view scroll-y :style="rows.length>3?'height:420rpx':''" @scrolltolower="load(true)">
      <view v-for="(row,index) in rows" :key="index" class="line">
        <view v-if="!memberId" class="icon-box">
          <image class="title-icon" :src="spaceIcon(row.label)" mode="aspectFit" />
        </view>
        <view class="names">
          <view class="title-main">
            <text>{{ row.label }}{{ row.names.length ? '·' + row.names[0] : '' }}</text>
            <text v-if="!memberId && row.preferred" class="preferred-label">常用</text>
          </view>
          <view v-for="name in row.names.slice(1)" :key="name" class="secondary">兼任 {{ row.label }}·{{ name }}</view>
          <view v-if="!row.names.length" class="secondary">尚未分配职务</view>
        </view>
        <button class="title-btn" v-if="editing && !memberId && row.communityId" :class="{preferred:row.preferred}" :disabled="saving || busy" @click="choose(row.preferred?'':row.communityId)">{{ row.preferred?'取消常用':'设为常用' }}</button>
      </view>
      <view v-if="busy" class="secondary">正在加载身份…</view>
      <button class="title-btn" v-else-if="error || more" @click="load(!!rows.length)">{{error?'加载失败，点此重试':'查看更多身份'}}</button>
      <view v-else-if="rows.length>3" class="secondary">已显示全部身份</view>
    </scroll-view>
  </view>
</template>
<style scoped>
.identities { margin: 0 0 24rpx; padding: 0 28rpx 12rpx; background: #fff; color: #172832; border-radius: 22rpx; box-shadow: 0 4rpx 14rpx rgba(21,83,63,.04); }
.heading, .line, .title-main, .edit-titles, .icon-box { display: flex; align-items: center; }
.heading { justify-content: space-between; min-height: 88rpx; margin-bottom: 4rpx; font-size: 32rpx; font-weight: 700; border-bottom: 1rpx solid #d9e0dd; }
.edit-titles { margin: 0; padding: 0; min-height: 84rpx; background: transparent; gap: 8rpx; color: #616d7d; font-size: 26rpx; font-weight: 400; }
.right-icon { width: 24rpx; height: 24rpx; }
.line { gap: 20rpx; padding: 14rpx 0; font-size: 28rpx; line-height: 1.4; }
.icon-box { flex: none; align-self: flex-start; justify-content: center; width: 60rpx; height: 56rpx; margin-top: 3rpx; border-radius: 12rpx; background: #edf5f1; }
.title-icon { width: 42rpx; height: 42rpx; }
.names { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.title-main { flex-wrap: wrap; gap: 4rpx 26rpx; font-weight: 700; }
.preferred-label { flex: none; padding: 2rpx 12rpx; border-radius: 8rpx; font-size: 24rpx; color: #15533f; background: #edf5f1; }
.secondary { font-size: 23rpx; color: #616d7d; line-height: 1.55; }
.help-text { padding: 12rpx 0; }
.title-btn { margin: 0; background: #edf5f1; color: #15533f; font-size: 25rpx; padding: 0 18rpx; line-height: 80rpx; border-radius: 16rpx; }
.title-btn.preferred { background: #15533f; color: white; }
.title-btn::after, .edit-titles::after { border: none; }
.standalone { margin: 20rpx 26rpx; padding: 24rpx; color: #194639; box-shadow: none; }
.standalone .heading { min-height: 0; font-size: 30rpx; border: none; }
.standalone .title-main { font-weight: 400; }
</style>
