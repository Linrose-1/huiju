<script setup lang="ts">
import { computed,inject,onMounted,onUnmounted,ref,watch,type Ref } from 'vue'
import ChairOverview from './ChairOverview.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import WorkPanel from './WorkPanel.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import { api as client,errorMessage as message } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import type { BoardSelection } from './work-menu'
const props=defineProps<{readOnly?:boolean; group:string;chair:boolean;permissions:string[];bottom:number}>()
const emit=defineEmits<{picking:[value:boolean];review:[section:string]}>()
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
  if(!ops) add('rank','会员发展贡献榜')
  if(can('members.active')) add('active','会员活跃')
  if(can('activity.stats')) add('activity','活动运营')
  if(can('circle.stats')) add('circle',ops?'商友圈':'商友圈运营')
  if(can('fees.ledger') || can('fees.follow')) add('fees',ops?'会费跟进':'会费分析')
  if(!ops) add('service','社群服务概况')
  return choices
})
const area=ref<Area>(tabs.value[0]?.key??'overview')
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10)
const from=ref(today()),to=ref(today())
const view=ref<View>(),detail=ref<Detail>(),page=ref<View>(),error=ref(''),busy=ref(false)
const task=ref(''),search=ref(''),term=ref(''),chart=ref(0),liveTime=ref('')
const comparing = ref(false)
const boardReturn = inject<Ref<BoardSelection | undefined>>('officeBoardReturn')
const prior = boardReturn?.value
if (boardReturn) boardReturn.value = undefined
if (prior && prior.group === props.group && (prior.board === 'ops' || props.chair)) {
  board.value = prior.board
  period.value = prior.period
  area.value = tabs.value.find(t => t.key === prior.area)?.key ?? tabs.value[0]?.key ?? 'overview'
  from.value = prior.from
  to.value = prior.to
  comparing.value = prior.comparing && board.value === 'chair' && area.value === 'overview'
}
const main = computed(() => board.value === 'chair' && area.value === 'overview' && !comparing.value)
const topics = computed(() => tabs.value.filter(tab => tab.key !== 'overview'))
const periodIndex = computed(() => periods.findIndex(option => option.key === period.value))
const range = computed(() => {
  if (!view.value) return ''
  const dates = view.value.range.split(' 至 ')
  const currentYear = today().slice(0,4)
  const short = dates.every(date => date.startsWith(currentYear + '-'))
  return dates.map(date => date.slice(short ? 5 : 0).replace(/-/g,'/')).join(' – ')
})
const current = computed(() => view.value?.current.filter(item =>
  item.area !== 'service' || item.value === '查看订阅') ?? [])
const alerts = computed(() => current.value.filter(item => item.area === 'service'))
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
  if(board.value===next || (next==='chair' && !props.chair)) return
  comparing.value=false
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
  comparing.value=false
  uni.pageScrollTo({scrollTop:0, duration:0})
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
function handleTask(key:string) {
  if(['members.join','members.free','fees.review'].includes(key)){
    if (!alive || !can(key)) return
    if (boardReturn) boardReturn.value = {
      group:props.group, board:board.value, area:area.value, period:period.value,
      from:from.value, to:to.value, comparing:comparing.value,
    }
    emit('review',key)
    return
  }
  generation++;task.value=key
}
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
      <button v-if="chair" class="board-switch" :class="{on:board==='chair'}" @click="switchBoard('chair')">会长看板</button>
      <button class="board-switch" :class="{on:board==='ops'}" @click="switchBoard('ops')">运营看板</button>
      <picker v-if="tabs.length && !detail && !task && area!=='service'" class="time-control" mode="selector"
        :range="periods" range-key="label" :value="periodIndex" @change="changePeriod(periods[Number($event.detail.value)].key)">
        <view class="period">{{periodLabel}}<image class="down" src="/static/self-ui/down.png" /></view>
      </picker>
    </view>
    <view v-if="!tabs.length" class="hint">暂未分配可查看的看板模块。</view>
    <template v-else-if="task">
      <button class="board-btn back" @click="load()">‹ 返回看板并刷新</button>
      <AdmissionPanel
        v-if="task==='members.join'"
        :read-only="readOnly"
        :group="group"
        :bottom="bottom"
      />
      <WorkPanel
        v-else
        :read-only="readOnly"
        :group="group"
        :permissions="permissions"
        :initial="task"
        :upcoming="task==='activity.list'"
        :bottom="bottom"
        @picking="emit('picking',$event)"
        @review="handleTask"
      />
    </template>
    <template v-else>
      <view v-if="!main && !detail" class="topics">
        <button class="board-btn" v-for="t in tabs" :key="t.key" :class="{chosen:t.key===area}" @click="move(t.key)">{{t.label}}</button>
      </view>
      <SubscriptionPanel v-if="area==='service' && chair" :group="group" :bottom="bottom" @picking="emit('picking',$event)" />
      <view v-else-if="!detail && period==='custom'" class="filters">
        <picker mode="date" :value="from" :end="today()" @change="from=$event.detail.value;changePeriod('custom')"><view class="picker">{{from}}</view></picker>
        <text class="board-value">至</text>
        <picker mode="date" :value="to" :end="today()" @change="to=$event.detail.value;changePeriod('custom')"><view class="picker">{{to}}</view></picker>
        <button class="board-btn primary" :disabled="busy" @click="load()">查询并刷新</button>
      </view>
      <view v-if="view" class="range">
        <text>{{range}}</text>
        <button v-if="!detail" class="refresh" :disabled="busy" @click="load()" aria-label="刷新看板">
          更新于 {{ view.updated.slice(11,16) }}<image class="refresh-icon" src="/static/self-ui/refresh.png" />
        </button>
      </view>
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
      <ChairOverview v-else-if="main && view" :view="view" @compare="comparing=true" @move="move" />
      <template v-else-if="view">
        <view v-if="comparing" class="caption">经营总览 · 环比 / 同比</view>
        <view v-if="view.tasks.length || area==='tasks' || (area==='overview' && can('board.tasks') && can('circle.review'))" class="queue">
          <view class="caption">{{board==='chair'?'经营提醒':'工作待办'}} · 当前</view>
          <view class="items">
            <button class="board-btn" v-for="t in view.tasks" :key="t.key" @click="handleTask(t.key)">{{t.label}} <text class="board-value">{{t.count}}</text> ›</button>
            <button class="board-btn" v-if="can('circle.review') && can('board.tasks')" @click="handleTask('circle.review')">内容审核 ›</button>
          </view>
          <view v-if="!view.tasks.length && !can('circle.review')" class="hint">暂无可处理的待办</view>
        </view>
        <view v-if="current.length || view.tasks.length" class="live">
          <view class="hint">当前 · {{liveTime}} 更新，不随周期变化</view>
          <view class="items">
            <button class="board-btn" v-for="c in current" :key="c.label" :disabled="!c.detail && !c.area" @click="inspect(c)">{{c.label}} <text class="board-value">{{c.value}}</text>{{c.detail||c.area?' ›':''}}</button>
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
      <template v-if="main && !detail">
        <view class="analysis-title">专题分析</view>
        <view class="analysis">
          <button v-for="t in topics" :key="t.key" class="topic" @click="move(t.key)">
            {{ t.label }}<image class="topic-arrow" src="/static/self-ui/right.png" />
          </button>
        </view>
        <button v-for="item in alerts" :key="item.label" class="alert" @click="move('service')">{{ item.label }} ›</button>
      </template>
    </template>
  </view>
</template>
<style scoped>
.board { margin: 32rpx 0 20rpx; color: #172832; line-height: 1.5; font-size: 28rpx }
.switches, .topics, .filters, .items, .range, .period, .refresh, .topic { display: flex; align-items: center }
.switches { gap: 48rpx; margin: 0 0 4rpx 4rpx }
.board-switch, .refresh, .topic { margin: 0; padding: 0; line-height: 1.5; background: transparent; font-weight: 400; border-radius: 0 }
.board-switch { position: relative; font-size: 32rpx; color: #616d7d; line-height: 70rpx; flex-shrink: 0 }
.board-switch::after, .refresh::after, .topic::after, .board .board-btn::after { border: 0 }
.switches .on { color: #15533f; font-weight: 700; font-size: 36rpx }
.switches .on::before { position: absolute; content: ''; background: #15533f; height: 7rpx; left: 0; right: 0; bottom: 0; border-radius: 8rpx }
.time-control { margin-left: auto }
.period { justify-content: space-between; width: 196rpx; height: 68rpx; padding: 0 20rpx 0 24rpx; border: 1rpx solid #d9e0dd; border-radius: 12rpx; color: #172832; background: white; font-size: 29rpx }
.down { width: 28rpx; height: 28rpx }
.range { justify-content: space-between; flex-wrap: wrap; margin: 0 4rpx 10rpx; color: #616d7d; font-size: 24rpx }
.refresh { gap: 18rpx; color: #616d7d; font-size: 24rpx; min-height: 58rpx }
.refresh-icon { width: 32rpx; height: 32rpx }
.analysis-title { font-weight: 700; color: #15533f; margin: 42rpx 4rpx 16rpx; font-size: 32rpx }
.analysis { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); padding: 0 28rpx; background: #fff; border-radius: 22rpx; box-shadow: 0 6rpx 20rpx rgba(21,83,63,.035) }
.topic { justify-content: space-between; font-size: 27rpx; color: #172832; min-height: 88rpx; text-align: left; position: relative }
.topic:nth-child(odd) { padding-right: 32rpx }
.topic:nth-child(even) { padding-left: 32rpx }
.topic:nth-child(even)::before { content: ''; position: absolute; left: 0; top: 22rpx; height: 44rpx; width: 1rpx; background: #d9e0dd }
.topic:nth-child(n+3) { border-top: 1rpx solid #d9e0dd }
.topic:last-child:nth-child(odd) { grid-column: span 2; padding-right: calc(50% + 32rpx) }
.topic-arrow { width: 25rpx; height: 25rpx; flex-shrink: 0 }
.alert { color: #15533f; background: #edf5f1; margin: 16rpx 0 0; padding: 18rpx 24rpx; border-radius: 14rpx; font-size: 26rpx; text-align: left }
.alert::after { border: 0 }
.topics, .filters, .items { gap: 16rpx; flex-wrap: wrap }
.board .board-btn { border: 2rpx solid transparent; line-height: 1.55; min-height: 80rpx; padding: 12rpx 24rpx; margin: 0; font-size: 28rpx; background: #edf5f1; color: #15533f; border-radius: 16rpx; white-space: normal }
.board .primary { background: #15533f; color: white }
.board .chosen { background: #edf5f1; color: #15533f; font-weight: 600; box-shadow: inset 0 -4rpx #15533f }
.topics { margin: 20rpx 0; padding-bottom: 20rpx; border-bottom: 2rpx solid #d9e0dd }
.topics .board-btn { padding: 12rpx 18rpx; background: transparent; color: #15533f }
.filters{margin:28rpx 0 16rpx}.filters .board-input{border:2rpx solid #d9e0dd;border-radius:16rpx;background:white;color:#172832;padding:16rpx;font:inherit}
.caption{font-size:32rpx;font-weight:600;margin-bottom:20rpx}
.live,.links,.plot,.queue{margin:32rpx 0}.live .board-btn{background:none;padding:8rpx 12rpx;color:#172832}
.live .board-value,.queue .board-value{font-size:36rpx;color:#15533f;margin-left:8rpx}
.queue{padding:28rpx;border-radius:24rpx;background:#edf5f1}.queue .board-btn{background:#fff;color:#15533f}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24rpx;margin:28rpx 0}
.board .metric{padding:28rpx;text-align:left;background:#edf5f1;color:#172832;border-radius:24rpx;min-width:0}
.number{font-size:56rpx;font-weight:650;font-variant-numeric:tabular-nums;margin:8rpx 0;color:#15533f;overflow-wrap:anywhere}
.hint,.diff{font-size:26rpx;color:#616d7d;line-height:1.6}
.plot{border:2rpx solid #d9e0dd;border-radius:28rpx;padding:32rpx}
.plotbox{height:450rpx;overflow:auto;margin-top:28rpx}
.barrow{display:flex;align-items:center;gap:24rpx;min-height:60rpx;font-size:26rpx}
.day{width:188rpx;overflow-wrap:anywhere}.track{height:20rpx;background:#edf5f1;flex:1;border-radius:12rpx}.bar{background:#15533f;border-radius:12rpx;height:100%}
.amount{min-width:96rpx;text-align:right;padding-right:16rpx}
.error{color:#b14e32;margin-top:24rpx}.picker,.record{padding:18rpx 22rpx;border-radius:12rpx;background:#edf5f1;line-height:1.65}.record{margin-bottom:16rpx;overflow-wrap:anywhere}.board .metric{padding:20rpx}.number{font-size:46rpx}.filters .board-input{flex:1;min-width:260rpx;height:56rpx}
</style>
