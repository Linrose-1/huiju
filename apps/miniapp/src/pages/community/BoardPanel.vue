<script setup lang="ts">
import { computed,onMounted,onUnmounted,ref,watch } from 'vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import WorkPanel from './WorkPanel.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import { api as client,errorMessage as message } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
const props=defineProps<{group:string;chair:boolean;permissions:string[];bottom:number}>()
const emit=defineEmits<{picking:[value:boolean]}>()
type Input=OfficeTypes['BoardInput']
type View=OfficeTypes['BoardResult']
type Area=Input['area']
type Detail=OfficeTypes['BoardDetail']
const board=ref<Input['board']>(props.chair?'chair':'ops')
const periods:{key:Input['period'];label:string}[]=[
  {key:'today',label:'今日'},{key:'yesterday',label:'昨日'},{key:'week',label:'近 7 天'},{key:'rolling',label:'近 30 天'},
  {key:'month',label:'本月'},{key:'last',label:'上月'},{key:'quarter',label:'本季度'},{key:'year',label:'本年度'},{key:'custom',label:'自定义'},
]
const period=ref<Input['period']>(props.chair?'month':'week')
const periodLabel=computed(()=>periods.find(p=>p.key===period.value)?.label)
const can=(key:string)=>props.permissions.includes(key)
const tabs=computed(()=>{
  const choices:{key:Area;label:string}[]=[]
  const ops=board.value==='ops'
  function add(key:Area,label:string) {choices.push({key,label})}
  if(can('board.summary')) add('overview',ops?'运营总览':'经营总览')
  if(ops && can('board.tasks')) add('tasks','工作待办')
  if(can('members.stats') || (ops && (can('members.rank') || can('members.links')))) add('growth','会员发展')
  if(!ops) add('rank','贡献榜')
  if(can('members.active')) add('active','会员活跃')
  if(can('activity.stats')) add('activity','活动运营')
  if(can('circle.stats')) add('circle','商友圈')
  if(can('fees.ledger') || can('fees.follow')) add('fees',ops?'会费跟进':'会费分析')
  if(!ops) add('service','社群服务')
  return choices
})
const area=ref<Area>(tabs.value[0]?.key??'overview')
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
const from=ref(today()),to=ref(today())
const view=ref<View>(),detail=ref<Detail>(),page=ref<View>(),error=ref(''),busy=ref(false)
const task=ref(''),search=ref(''),term=ref(''),chart=ref(0),liveTime=ref('')
const chartData=computed(()=>{
  const items=view.value?.charts[chart.value]?.points??[]
  const max=items.reduce((n,r)=>Math.max(n,r.value),1)
  return items.map(p=>({...p,width:Math.max(0,p.value/max*100)+'%',date:p.label.length===10 && p.label[4]==='-'?p.label.slice(5):p.label}))
})
let generation=0,alive=true,polling=false
function params():Input {
  return {board:board.value,area:area.value,period:period.value,from:from.value,to:to.value,offset:0,limit:20}
}
function leaveRows() {
  generation++
  detail.value=page.value=undefined
  term.value=search.value=error.value=''
  busy.value=false
}
async function load() {
  leaveRows()
  const id=generation
  task.value='';view.value=undefined;chart.value=0
  if(!tabs.value.length || area.value==='service') return
  if(period.value==='custom' && (!from.value || !to.value || from.value>to.value || to.value>today())) {
    error.value='请选好起止日期，结束日期不能晚于今天';return
  }
  busy.value=true
  try {
    const result=await client.board(props.group,params())
    if(id!==generation) return
    view.value=result;liveTime.value=result.updated
  } catch(e) { if(id===generation) error.value=message(e) }
  finally { if(id===generation) busy.value=false }
}
function switchBoard(next:Input['board']) {
  if(board.value===next) return
  board.value=next;period.value=next==='ops'?'week':'month'
  area.value=tabs.value[0]?.key??'overview'
  void load()
}
function changePeriod(next:Input['period']) {
  period.value=next
  if(next==='custom') {leaveRows();task.value='';view.value=undefined}
  else void load()
}
function move(key:string) {
  const next=tabs.value.find(t=>t.key===key)
  if(!next) return
  area.value=next.key
  void load()
}
function inspect(metric:OfficeTypes['BoardMetric']) {
  if(metric.area) {move(metric.area);return}
  const selected=view.value?.details.find(d=>d.key===metric.detail)
  if(selected) openDetail(selected)
}
function openDetail(next:Detail) {leaveRows();detail.value=next;void details()}
function rowParams():Input {
  return {...params(),mode:'rows',detail:detail.value!.key,asOf:view.value!.asOf,search:term.value}
}
async function details(append=false) {
  if(busy.value || !detail.value || (append && !page.value?.hasMore)) return
  const id=++generation
  if(!append) {page.value=undefined;term.value=search.value.trim()}
  busy.value=true;error.value=''
  try {
    const result=await client.board(props.group,{...rowParams(),offset:page.value?.rows.length??0})
    if(id!==generation) return
    if(append && page.value) {
      page.value.rows.push(...result.rows)
      page.value.hasMore=result.hasMore
    } else page.value=result
  } catch(e) { if(id===generation) error.value=message(e) }
  finally { if(id===generation) busy.value=false }
}
watch(()=>props.bottom,()=>{if(page.value?.hasMore && !error.value) void details(true)})
function handleTask(key:string) {generation++;task.value=key}
async function pulse() {
  if(!alive || polling || !view.value || task.value || detail.value || busy.value) return
  if(Date.now()-view.value.asOf>=300000 || today()!==view.value.updated.slice(0,10)) return load()
  const id=generation
  polling=true
  try {
    const result=await client.board(props.group,{...params(),mode:'pulse'})
    if(id!==generation || !view.value) return
    view.value.tasks=result.tasks;view.value.current=result.current;liveTime.value=result.updated;error.value=''
  } catch(e) {
    if(id===generation) {
      error.value=message(e)
      if([401,403].includes((e as {status?:number}).status??0)) view.value=undefined
    }
  } finally {polling=false}
}
let timer:ReturnType<typeof globalThis.setInterval>
onMounted(()=>{void load();timer=globalThis.setInterval(pulse,5000)})
onUnmounted(()=>{generation++;alive=false;globalThis.clearInterval(timer)})
</script>
<template>
  <view class="board">
    <view class="switches">
      <button class="board-btn" v-if="chair" :class="{on:board==='chair'}" @click="switchBoard('chair')">会长看板</button>
      <button class="board-btn" :class="{on:board==='ops'}" @click="switchBoard('ops')">运营看板</button>
    </view>
    <view v-if="!tabs.length" class="hint">暂未分配可查看的看板模块。</view>
    <template v-else-if="task">
      <button class="board-btn back" @click="load()">‹ 返回看板并刷新</button>
      <AdmissionPanel v-if="task==='members.join'" :group="group" :bottom="bottom" />
      <WorkPanel v-else :group="group" :permissions="permissions" @picking="emit('picking',$event)" :initial="task" :upcoming="task==='activity.list'" :bottom="bottom" />
    </template>
    <template v-else>
      <view class="topics">
        <button class="board-btn" v-for="t in tabs" :key="t.key" :class="{chosen:t.key===area}" @click="move(t.key)">{{t.label}}</button>
      </view>
      <SubscriptionPanel v-if="area==='service' && chair" :group="group" :bottom="bottom" />
      <view v-else-if="!detail" class="filters">
        <picker mode="selector" :range="periods" range-key="label" @change="changePeriod(periods[Number($event.detail.value)].key)">
          <view class="picker">{{periodLabel}} ﹀</view>
        </picker>
        <template v-if="period==='custom'">
          <picker mode="date" :value="from" :end="today()" @change="from=$event.detail.value;view=undefined"><view class="picker">{{from}}</view></picker>
          <text class="board-value">至</text>
          <picker mode="date" :value="to" :end="today()" @change="to=$event.detail.value;view=undefined"><view class="picker">{{to}}</view></picker>
        </template>
        <button class="board-btn primary" :disabled="busy" @click="load()">{{ period==='custom'?'查询并刷新':'刷新数据' }}</button>
      </view>
      <view v-if="view" class="hint">{{view.range}} · 北京时间 {{view.updated}} {{view.range.endsWith(view.updated.slice(0,10))?' · 实时更新中':''}}</view>
      <view v-if="detail" class="detail">
        <view class="filters">
          <button class="board-btn back" @click="leaveRows">‹ 返回专题</button>
          <text class="board-value">{{detail.label}}</text>
          <input class="board-input" v-model="search" placeholder="搜索前两列" :maxlength="60" @confirm="details()"/>
          <button class="board-btn" :disabled="busy" @click="details()">查询</button>
        </view>
        <view v-if="page">
          <view v-for="(r,i) in page.rows" :key="i" class="record">
            <view v-for="(cell,j) in r.cells" :key="j">{{page.columns[j]}} · {{cell}}</view>
          </view>
        </view>
        <button class="board-btn" v-if="page?.hasMore && !busy && !error" @click="details(true)">加载更多明细</button>
        <view v-if="page && !page.hasMore" class="hint">{{page.rows.length?'已显示全部 '+page.rows.length+' 条':'暂无匹配记录'}}</view>
      </view>
      <template v-else-if="view">
        <view v-if="view.tasks.length || area==='tasks' || (area==='overview' && can('board.tasks') && can('circle.review'))" class="queue">
          <view class="caption">{{board==='chair'?'经营提醒':'工作待办'}} · 当前</view>
          <view class="items">
            <button class="board-btn" v-for="t in view.tasks" :key="t.key" @click="handleTask(t.key)">{{t.label}} <text class="board-value">{{t.count}}</text> ›</button>
            <button class="board-btn" v-if="can('circle.review') && can('board.tasks')" @click="handleTask('circle.review')">内容审核 ›</button>
          </view>
          <view v-if="!view.tasks.length && !can('circle.review')" class="hint">暂无可处理的待办</view>
        </view>
        <view v-if="view.current.length || view.tasks.length" class="live">
          <view class="hint">当前 · {{liveTime}} 更新，不随周期变化</view>
          <view class="items">
            <button class="board-btn" v-for="c in view.current" :key="c.label" :disabled="!c.detail && !c.area" @click="inspect(c)">{{c.label}} <text class="board-value">{{c.value}}</text>{{c.detail||c.area?' ›':''}}</button>
          </view>
        </view>
        <view v-if="view.metrics.length" class="cards">
          <button v-for="m in view.metrics" :key="m.label" class="board-btn metric" :disabled="!m.area && !m.detail" @click="inspect(m)">
            <view class="label">{{m.label}}{{m.area||m.detail?' ›':''}}</view>
            <view class="number">{{m.value}}</view>
            <view class="diff">环比 {{m.previous}} · 同比 {{m.annual}}</view>
          </button>
        </view>
        <view v-if="view.details.length || (area==='fees' && can('fees.follow')) || (area==='activity' && can('activity.roster'))" class="links">
          <view class="caption">数据明细</view>
          <view class="items">
            <button class="board-btn" v-for="d in view.details" :key="d.key" @click="openDetail(d)">{{d.label}} ›</button>
            <button class="board-btn" v-if="area==='fees' && can('fees.follow')" @click="handleTask('fees.follow')">会费跟进名单 ›</button>
            <button class="board-btn" v-if="area==='activity' && can('activity.roster')" @click="handleTask('activity.roster')">按场次查看报名与到场 ›</button>
          </view>
        </view>
        <view v-if="view.charts.length" class="plot">
          <view class="caption">趋势与分布</view>
          <view class="items">
            <button class="board-btn" v-for="(s,i) in view.charts" :key="s.label" :class="{chosen:chart===i}" @click="chart=i">{{s.label}}</button>
          </view>
          <scroll-view class="plotbox" scroll-y>
            <view v-for="(p,i) in chartData" :key="i" class="barrow">
              <view class="day">{{p.date}}</view><view class="track"><view class="bar" :style="{width:p.width}"></view></view>
              <view class="amount">{{p.value}}</view>
            </view>
          </scroll-view>
        </view>
        <view v-for="note in view.notes" :key="note" class="hint">{{note}}</view>
      </template>
      <view v-if="busy" class="hint">{{page?'正在追加明细…':'正在加载…'}}</view>
      <view v-if="error" class="error">{{error}} <button class="board-btn" @click="detail?details(!!page):load()">重试</button></view>
    </template>
  </view>
</template>
<style scoped>
.board{margin:40rpx 0;border-top:2rpx solid #dde9e3;color:#163e34;line-height:1.5;font-size:28rpx}
.switches,.topics,.filters,.items{display:flex;gap:16rpx;align-items:center;flex-wrap:wrap}
.board .board-btn{border:2rpx solid transparent;line-height:1.55;min-height:80rpx;padding:12rpx 24rpx;margin:0;font-size:28rpx;background:#f0f6f3;color:#19674e;border-radius:16rpx;white-space:normal}
.board .board-btn::after{border:0}
.switches{margin:40rpx 0 24rpx}.switches .board-btn{font-size:36rpx;font-weight:600;padding:16rpx 36rpx;background:none}
.board .on,.board .primary{background:#126b50;color:white}
.board .chosen{background:#e2f2ea;color:#105a42;font-weight:600;box-shadow:inset 0 -4rpx #146c50}
.board .back{color:#14674e;background:#eef6f2}
.topics{padding-bottom:20rpx;border-bottom:2rpx solid #dfebe6}
.topics .board-btn{padding:12rpx 18rpx;background:transparent;color:#4a625c}
.filters{margin:28rpx 0 16rpx}.filters .board-input{border:2rpx solid #cdded6;border-radius:16rpx;background:white;color:#25493e;padding:16rpx;font:inherit}
.caption{font-size:32rpx;font-weight:600;margin-bottom:20rpx}
.live,.links,.plot,.queue{margin:32rpx 0}.live .board-btn{background:none;padding:8rpx 12rpx;color:#39594e}
.live .board-value,.queue .board-value{font-size:36rpx;color:#103f30;margin-left:8rpx}
.queue{padding:28rpx;border-radius:24rpx;background:#f8f5ec}.queue .board-btn{background:#fff;color:#78531f}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24rpx;margin:28rpx 0}
.board .metric{padding:28rpx;text-align:left;background:#f4f8f6;color:#315349;border-radius:24rpx;min-width:0}
.number{font-size:56rpx;font-weight:650;font-variant-numeric:tabular-nums;margin:8rpx 0;color:#103f32;overflow-wrap:anywhere}
.hint,.diff{font-size:26rpx;color:#536c63;line-height:1.6}
.plot{border:2rpx solid #dfeae6;border-radius:28rpx;padding:32rpx}
.plotbox{height:450rpx;overflow:auto;margin-top:28rpx}
.barrow{display:flex;align-items:center;gap:24rpx;min-height:60rpx;font-size:26rpx}
.day{width:188rpx;overflow-wrap:anywhere}.track{height:20rpx;background:#f0f4f2;flex:1;border-radius:12rpx}.bar{background:#248362;border-radius:12rpx;height:100%}
.amount{min-width:96rpx;text-align:right;padding-right:16rpx}
.error{color:#a23223;margin-top:24rpx}.picker,.record{padding:18rpx 22rpx;border-radius:12rpx;background:#f3f8f6;line-height:1.65}.record{margin-bottom:16rpx;overflow-wrap:anywhere}.board .metric{padding:20rpx}.number{font-size:46rpx}.filters .board-input{flex:1;min-width:260rpx;height:56rpx}.board{padding:0 12rpx}
</style>
