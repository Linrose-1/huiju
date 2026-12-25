<script setup lang="ts">
import { computed } from 'vue'
import type { OfficeTypes } from '@/services/api/types'

type Board = OfficeTypes['BoardResult']
const props = defineProps<{ view: Board }>()
const emit = defineEmits<{ compare: [], move: [area: string] }>()
const current = (name: string) => props.view.current.find(item => item.label === name)?.value
const members = computed(() => current('社群成员'))
const registered = computed(() => current('正式在册'))
const remaining = computed(() => current('剩余名额'))
const capacity = computed(() => current('名额上限'))
function money(value: string) {
  if (!/^\d+(\.\d+)?$/.test(value)) return value
  const [integer, fraction] = value.split('.')
  const cents = fraction && fraction !== '00' ? '.' + fraction : ''
  return '¥' + integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + cents
}
const metrics = computed(() => {
  const values = props.view.metrics
  const amount = values.find(item => item.label === '已核对实收（元）')?.value
  return [
    { label: '活跃人数', area: 'active', value: values.find(item => item.label === '活跃会员')?.value ?? '—' },
    { label: '活动场次', area: 'activity', value: values.find(item => item.label === '发布场次')?.value ?? '—' },
    { label: '会费实收', area: 'fees', value: amount ? money(amount) : '—' },
  ]
})

// Keep every daily value, including zeroes. Label only a few dates so long ranges remain legible.
const graph = computed(() => {
  const points = props.view.charts.find(item => item.label === '活跃会员')?.points
  if (!points?.length) return
  const max = points.reduce((highest, point) => Math.max(highest, point.value), 0)
  const step = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, max))) - 1))
  const half = Math.max(1, Math.ceil(max / (2 * step)) * step)
  const width = 538, height = 126
  const positions = points.map((point, index) => ({
    x: points.length > 1 ? width * index / (points.length - 1) : width / 2,
    y: height * (1 - point.value / (2 * half)),
  }))
  const segments = positions.slice(1).map((point, index) => {
    const start = positions[index]
    const dx = point.x - start.x, dy = point.y - start.y
    return {
      left: start.x + 'rpx', top: start.y + 'rpx',
      width: (Math.hypot(dx, dy) + 1) + 'rpx',
      transform: 'rotate(' + Math.atan2(dy, dx) + 'rad)',
    }
  })
  const count = Math.min(5, points.length)
  const ticks = Array.from({ length: count }, (_, index) => {
    const day = Math.round(index * (points.length - 1) / Math.max(1, count - 1))
    const point = positions[day]
    return {
      date: points[day].label.slice(5).replace('-', '/'),
      value: points[day].value, left: point.x + 'rpx', top: point.y + 'rpx',
    }
  })
  const outline = positions.map(point => (point.x / width * 100).toFixed(3) + '% ' + (point.y / height * 100).toFixed(3) + '%')
  return { half, segments, ticks, fill: 'polygon(0 100%, ' + outline.join(', ') + ', 100% 100%)' }
})
</script>
<template>
  <view class="overview">
    <view class="heading">
      <text class="heading-label">经营总览</text>
      <button class="link" @click="emit('compare')">环比 / 同比<image class="arrow" src="/static/self-ui/right.png" /></button>
    </view>
    <button class="members" @click="emit('move', 'growth')">
      <view class="member-item">
        <view>当前成员</view>
        <view class="member-value">{{ members ?? '—' }}</view>
      </view>
      <view class="member-item registered">
        <view>当前正式在册</view>
        <view class="member-value">{{ registered ?? '—' }}</view>
      </view>
    </button>
    <view class="metrics">
      <button v-for="metric in metrics" :key="metric.area" class="metric" :class="{money: metric.area==='fees'}" @click="emit('move',metric.area)">
        <view class="metric-label">{{ metric.label }}</view>
        <view class="metric-value" :class="{compact:metric.value.length>8, long:metric.value.length>11}">{{ metric.value }}</view>
      </button>
    </view>
    <view class="heading graph-heading">
      <text class="graph-title">每日活跃人数</text>
      <button class="link active-link" @click="emit('move', 'active')">活跃分析<image class="arrow" src="/static/self-ui/right.png" /></button>
    </view>
    <view v-if="graph" class="chart">
      <view class="grid ceiling"><text class="axis">{{ graph.half * 2 }}</text></view>
      <view class="grid midpoint"><text class="axis">{{ graph.half }}</text></view>
      <view class="grid baseline"><text class="axis">0</text></view>
      <view v-if="graph.segments.length" class="fill" :style="{clipPath:graph.fill}"></view>
      <view v-for="(line,i) in graph.segments" :key="i" class="segment" :style="line"></view>
      <view v-for="(tick,i) in graph.ticks" :key="i" class="tick" :style="{left:tick.left}">
        <view class="dot" :style="{top:tick.top}"></view>
        <text v-if="!graph.segments.length" class="single" :style="{top:tick.top}">{{ tick.value }} 人</text>
        <text class="date">{{ tick.date }}</text>
      </view>
    </view>
    <view v-else class="empty-chart">所选时间暂无活跃统计</view>
  </view>
  <button class="quota" @click="emit('move', 'service')">
    <image class="package" src="/static/self-ui/package.png" />
    <view class="quota-data">
      <template v-if="remaining != null && capacity != null">
        <view class="quota-title">正式会员名额还剩 <text class="quota-number">{{ remaining }}</text> 个</view>
        <view class="quota-hint">当前已用 {{ registered ?? '—' }} / {{ capacity }}</view>
      </template>
      <template v-else>
        <view class="quota-title">正式会员名额</view>
        <view class="quota-hint">查看当前套餐和服务状态</view>
      </template>
    </view>
    <view class="service">社群服务<image class="arrow" src="/static/self-ui/right.png" /></view>
  </button>
</template>
<style scoped>
.overview, .quota { background: #fff; border-radius: 22rpx; color: #172832; box-shadow: 0 6rpx 20rpx rgba(21,83,63,.035) }
.overview { padding: 20rpx 26rpx 26rpx; font-size: 26rpx; line-height: 1.45 }
.heading, .link, .members, .metrics, .quota, .service { display: flex; align-items: center; justify-content: space-between }
.heading { padding-left: 4rpx; margin-bottom: 14rpx }
.heading-label { font-size: 34rpx; font-weight: 700 }
.link, .members, .metric, .quota { margin: 0; text-align: left; padding: 0; line-height: 1.45; font-size: 26rpx; font-weight: 400 }
.link::after, .members::after, .metric::after, .quota::after { border: 0 }
.link { gap: 8rpx; min-height: 52rpx; background: transparent; color: #616d7d }
.arrow { width: 24rpx; height: 24rpx }
.members { background: #edf5f1; border-radius: 14rpx; padding: 18rpx 0; color: #172832 }
.member-item { flex: 1; padding-left: 26rpx }
.registered { border-left: 1rpx solid #d9e0dd; padding-left: 34rpx }
.member-value, .metric-value { font-size: 44rpx; line-height: 1.14; font-weight: 700; margin-top: 4rpx; overflow-wrap: anywhere }
.member-value { color: #15533f; font-size: 46rpx }
.metrics { margin: 22rpx 4rpx 0; align-items: flex-start }
.metric { flex: 1; color: #172832; background: transparent; min-width: 0; border-radius: 0 }
.metric-label { color: #172832 }
.money { flex: 1.15 }
.compact { font-size: 34rpx }
.long { font-size: 28rpx }
.graph-heading { margin: 26rpx 0 18rpx }
.graph-title { font-size: 26rpx; font-weight: 650 }
.active-link { color: #15533f }
.chart { position: relative; width: 538rpx; height: 126rpx; margin: 0 0 42rpx 52rpx; font-size: 22rpx; color: #616d7d }
.grid, .fill, .segment, .axis, .tick, .dot, .date, .single { position: absolute }
.grid { width: 100%; left: 0; border-top: 1rpx dashed #d9e0dd }
.ceiling { top: 0 }
.midpoint { top: 50% }
.baseline { top: 100%; border-top-style: solid }
.axis { right: calc(100% + 16rpx); transform: translateY(-50%) }
.fill { top: 0; left: 0; width: 100%; height: 100%; background: linear-gradient(rgba(21,83,63,.12), rgba(21,83,63,.025)) }
.segment { background: #15533f; height: 3rpx; border-radius: 2rpx; margin-top: -1.5rpx; transform-origin: left center }
.tick { height: 100%; top: 0 }
.dot { width: 16rpx; height: 16rpx; border: 3rpx solid #15533f; background: #fff; border-radius: 50%; transform: translate(-50%,-50%); box-sizing: border-box }
.date { top: calc(100% + 12rpx); transform: translateX(-50%); white-space: nowrap }
.single { left: 20rpx; transform: translateY(-50%); color: #15533f; white-space: nowrap }
.empty-chart { text-align: center; color: #616d7d; padding: 40rpx 0 }
.quota { margin-top: 26rpx; gap: 20rpx; padding: 22rpx 26rpx; min-height: 122rpx }
.package { width: 46rpx; height: 46rpx; flex-shrink: 0 }
.quota-data { flex: 1; min-width: 0 }
.quota-title { font-size: 28rpx; font-weight: 650 }
.quota-number { font-size: 32rpx; color: #15533f }
.quota-hint { font-size: 24rpx; color: #616d7d; margin-top: 4rpx }
.service { color: #15533f; white-space: nowrap; gap: 8rpx }
</style>
