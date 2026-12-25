<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { reviews } from './work-menu'
import { planReminder, summaryTiles } from './office-summary'

const props=defineProps<{group:string;permissions:string[];chair:boolean;tasksOnly?:boolean}>()
const emit=defineEmits<{open:[panel:string,target?:string,section?:string];deadline:[text:string]}>()
type View=OfficeTypes['BoardResult']
const view=ref<View>(),error=ref(''),loading=ref(false)
const can=(key:string)=>props.permissions.includes(key)
const summary=computed(()=>!props.tasksOnly && can('board.summary'))
const tiles=computed(()=>view.value && summary.value ?summaryTiles(view.value,props.chair):[])
const queue=computed(()=>reviews.filter(r=>can(r.key)))
const counts=computed(()=>Object.fromEntries((view.value?.tasks??[]).map(row=>[row.key,row.count])))
const hasTasks=computed(()=>can('board.tasks') && (queue.value.length || can('activity.list') || can('circle.review')))
const panels=computed(()=>{
  const result:string[]=[]
  if(hasTasks.value) result.push('tasks')
  if(!props.tasksOnly) {
    if(props.chair) result.unshift('summary')
    else result.push('summary')
  }
  return result
})
function jump(key:string) {
  if(!can(key)) return
  if(key==='activity.list') emit('open','events','upcoming',key)
  else if(key==='circle.review') emit('open','posts','',key)
  else emit('open','review','',key)
}
let alive=true
let timer:ReturnType<typeof globalThis.setInterval>|undefined
async function load(full=true) {
  if(!alive || loading.value || (!summary.value && !hasTasks.value)) return
  loading.value=true
  const now=Date.now()
  const pulse=!full && view.value && now-view.value.asOf<300000 &&
    new Date(now+8*3600000).toISOString().slice(0,10)===view.value.updated.slice(0,10)
  try{
    // A chair's queue is part of overview. The standalone tasks report is operations-only.
    const data=await api.board(props.group,{board:props.chair && summary.value?'chair':'ops',
      area:summary.value?'overview':'tasks',period:props.chair?'month':'week',
      mode:pulse?'pulse':'full',offset:0,limit:20})
    if(!alive) return
    if(pulse && view.value){view.value.tasks=data.tasks;view.value.current=data.current}
    else view.value=data
    if(props.chair && summary.value) emit('deadline',planReminder(data))
    error.value=''
  }catch(e){
    if(alive){view.value=undefined;error.value=errorMessage(e);emit('deadline','')}
  }finally{if(alive)loading.value=false}
}
onMounted(()=>{
  void load()
  timer=globalThis.setInterval(()=>{if(!error.value) void load(false)},5000)
})
onUnmounted(()=>{alive=false;globalThis.clearInterval(timer)})
</script>
<template>
  <view>
    <view v-if="error" class="warn">{{error}}<button class="link" @click="load()">重新加载</button></view>
    <template v-if="tasksOnly">
      <template v-if="queue.length">
        <view class="heading">待处理申请</view>
        <view class="block divided inset">
          <button v-for="r in queue" :key="r.key" class="jump" @click="jump(r.key)">
            <view class="main"><view class="strong">{{r.name}}</view><view class="sub">{{r.hint}}</view></view>
            <text class="count">{{counts[r.key] ?? '—'}}</text><image class="arrow" src="/static/self-ui/right.png"/>
          </button>
        </view>
      </template>
      <template v-if="can('activity.list')">
        <view class="heading">近期活动</view>
        <view class="block inset">
          <button class="jump" @click="jump('activity.list')">
            <view class="main"><view class="strong">24 小时内开始</view><view class="sub">查看场次、报名与到场情况</view></view>
            <text class="count">{{counts['activity.list'] ?? '—'}} 场</text><image class="arrow" src="/static/self-ui/right.png"/>
          </button>
        </view>
      </template>
      <template v-if="can('circle.review')">
        <view class="heading">内容管理</view>
        <view class="block inset">
          <button class="jump" @click="jump('circle.review')">
            <image class="icon" src="/static/self-ui/circle.png"/>
            <view class="main"><view class="strong">商友圈内容审核</view><view class="sub">查看本群已发布的帖子</view></view>
            <image class="arrow" src="/static/self-ui/right.png"/>
          </button>
        </view>
      </template>
      <view v-if="!hasTasks" class="hint">暂无可处理的待办</view>
    </template>
    <template v-else>
      <view v-for="kind in panels" :key="kind" class="block inset summary-block">
        <template v-if="kind==='summary'">
          <button class="jump top" @click="emit('open','board')">
            <text class="strong">{{summary?(chair?'本月经营':'近 7 天运营'):'社群数据'}}</text>
            <view class="cluster more">{{chair?'会长看板':'运营看板'}}<image class="arrow" src="/static/self-ui/right.png"/></view>
          </button>
          <view v-if="tiles.length" class="measure ruled">
            <view v-for="tile in tiles" :key="tile.label" class="metric">
              <view>{{tile.label}}</view><text class="figure amount" :class="{long:tile.value.length>7}">{{tile.value}}</text>
            </view>
          </view>
          <view v-else-if="summary && loading && !view" class="loading">正在读取经营数据…</view>
        </template>
        <template v-else>
          <button class="jump top" @click="emit('open','tasks')">
            <text class="strong">当前待办</text>
            <view class="cluster more">全部待办<image class="arrow" src="/static/self-ui/right.png"/></view>
          </button>
          <view v-if="queue.length" class="measure task-columns">
            <button class="action metric" v-for="r in queue" :key="r.key" @click="jump(r.key)">
              <text class="figure">{{counts[r.key] ?? '—'}}</text><view class="task-name">{{r.short}}</view>
            </button>
          </view>
          <button v-if="can('activity.list')" class="jump ruled upcoming" @click="jump('activity.list')">
            <image class="clock" src="/static/self-ui/clock.png"/><text class="main">24 小时内开始的活动</text>
            <text class="count">{{counts['activity.list'] ?? '—'}} 场</text><image class="arrow" src="/static/self-ui/right.png"/>
          </button>
        </template>
      </view>
    </template>
  </view>
</template>
<style scoped>
@import './office-scenes.css';
.inset{padding:0 24rpx}
.summary-block+.summary-block{margin-top:20rpx}
.top,.upcoming{min-height:78rpx;padding:10rpx 0}
.more{color:#15533f;font-size:26rpx}
.amount{margin-top:6rpx;font-size:39rpx}
.long{font-size:30rpx;line-height:49rpx}
.ruled{border-top:1rpx solid #edf0ee}
.loading{color:#616d7d;font-size:25rpx;padding:15rpx 0 26rpx;text-align:center}
.task-columns{padding:2rpx 0 21rpx}
.task-name{font-size:26rpx;color:#172832;margin-top:6rpx}
.upcoming{font-size:26rpx}
.clock{width:32rpx;height:32rpx}
</style>
