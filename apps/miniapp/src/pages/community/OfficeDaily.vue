<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import { useSessionStore } from '@/stores/session'
import { dailySections } from './work-menu'

const props = defineProps<{panel:string; group:string; permissions:string[]}>()
const emit = defineEmits<{open:[panel:string, target:string, section:string]}>()
const session = useSessionStore()
const epoch = session.epoch
const can = (key:string) => epoch === session.epoch && props.permissions.includes(key)
const events = computed(() => props.panel === 'events')
const area = computed(() => events.value ? '活动' : '商友圈')
const stat = computed(() => events.value ? 'activity.stats' : 'circle.stats')
const tasks = computed(() => dailySections.filter(item => item.area === area.value && can(item.key)))
const total = ref<number>()
const error = ref('')
const busy = ref(false)
let generation = 0

function open(section:string) {
  if (section === stat.value ? !can(section) : !tasks.value.some(item => item.section === section)) return
  emit('open', props.panel, '', section)
}
async function load() {
  if (busy.value || !can(stat.value)) return
  const id = generation
  busy.value = true
  error.value = ''
  try {
    const page = await api.officeWork(props.group, {section:stat.value, offset:0, limit:1})
    if (id !== generation) return
    // 统计接口返回单行汇总，记录数在首个单元格中。
    const value = page.items[0]?.cells[0]
    if (value === undefined || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      error.value = '暂时无法获取统计数据'
      return
    }
    total.value = Number(value)
  } catch (e) {
    if (id === generation) error.value = errorMessage(e)
  } finally {
    if (id === generation) {
      if (error.value) total.value = undefined
      busy.value = false
    }
  }
}
watch([() => props.panel, () => props.group, () => props.permissions.join(','), () => session.epoch], () => {
  generation++
  busy.value = false
  total.value = undefined
  error.value = ''
  void load()
}, { immediate:true })
onUnmounted(() => { generation++ })
</script>

<template>
  <view class="inner">
    <template v-if="can(stat)">
      <view class="heading line">
        <text>{{events ? '活动概览' : '内容概览'}}</text>
        <button v-if="!error" class="link refresh" :disabled="busy" @click="load">
          <image class="refresh-icon" src="/static/self-ui/refresh.png" mode="aspectFit"/>{{busy ? '更新中' : '刷新'}}
        </button>
      </view>
      <view v-if="error" class="warn">
        {{error}}<button class="link" @click="load">重新加载统计</button>
      </view>
      <view v-else class="block line summary">
        <view class="main">
          <view class="strong">{{events ? '活动总数' : '帖子总数'}}</view>
          <view class="sub">{{events ? '不含草稿，包含已下架的活动' : '包含已下架的帖子'}}</view>
        </view>
        <view v-if="total !== undefined" class="cluster count">
          <text class="figure">{{total}}</text><text class="unit">{{events ? '场' : '条'}}</text>
        </view>
        <text v-else class="count">—</text>
      </view>
    </template>
    <template v-if="tasks.length">
      <view class="heading">日常管理</view>
      <view class="block divided list">
        <button v-for="item in tasks" :key="item.section" class="jump task" hover-class="pressed" @click="open(item.section)">
          <image class="task-icon" :src="'/static/self-ui/'+item.icon+'.png'" mode="aspectFit"/>
          <view class="main">
            <view class="strong">{{item.label}}</view>
            <view class="sub">{{item.hint}}</view>
          </view>
          <image class="arrow" src="/static/self-ui/right.png"/>
        </button>
      </view>
    </template>
  </view>
</template>

<style scoped>
@import './office-scenes.css';
@import './office-tasks.css';
.summary{padding:24rpx 28rpx}
.unit{font-size:26rpx;font-weight:500}
.refresh{gap:8rpx;margin:-12rpx 0;padding-left:20rpx}
.refresh-icon{width:30rpx;height:30rpx}
</style>
