<script setup lang="ts">
import { computed,onMounted,onUnmounted,ref } from 'vue'
import ChairSummary from './ChairSummary.vue'
import OpsSummary from './OpsSummary.vue'
import { boardTabs, tabs as workTabs } from './office-menu'
import DeskIcon from './DeskIcon.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import WorkPanel from './WorkPanel.vue'
import MemberDesk from './MemberDesk.vue'
import { officeApi,officeError as message,type OfficeTypes } from '../../services/office'
import TableDownload from './TableDownload.vue'
const props=defineProps<{group:string;chair:boolean;permissions:string[];token:string;actor:string;name:string}>()
const emit=defineEmits<{navigate:[key:'ops'|'service']; denied:[status:number]; people:[active:boolean]}>()
const compare=ref<'previous'|'annual'>('previous')
const client=officeApi(props.token)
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
const can=(key:string)=>props.permissions.includes(key)
const tabs=computed(()=>boardTabs(props.permissions,props.chair))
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
function failed(e:unknown) {
  const status=(e as {status?:number})?.status
  if(status===401 || status===403) {
    view.value=page.value=detail.value=undefined
    emit('denied',status)
  }
  error.value=message(e)
}
async function load(open?:'all'|'formal') {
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
    const target=open && result.details.find(d=>d.key===open)
    if(target) openDetail(target)
  } catch(e) { if(id===generation) failed(e) }
  finally { if(id===generation) busy.value=false }
}
const rangeLabel=computed(()=>view.value?.range.split(' 至 ').map(d=>d.slice(5).replace('-','/')).join(' – ') ?? '选择起止日期')
const showSummary=computed(()=>area.value==='overview')
const updated=computed(()=>{
  const stamp=view.value?.updated
  return stamp ? Number(stamp.slice(5,7))+' 月 '+Number(stamp.slice(8,10))+' 日 '+stamp.slice(11,16) : ''
})
const isPeople=(key:string)=>key.startsWith('members.') || key==='fees.review'
function back() {
  emit('people',false)
  globalThis.window.scrollTo({top:0})
  return load()
}
defineExpose({back})
const taskLabel=computed(()=>workTabs.find(t=>t.section===task.value)?.label)
const taskArea=computed(()=>workTabs.find(t=>t.section===task.value)?.area)
function beginCustom() {
  const dates=view.value?.range.split(' 至 ')
  if (dates?.[0] && dates[1]) {from.value=dates[0];to.value=dates[1]}
  changePeriod('custom')
}
function changePeriod(next:Input['period']) {
  period.value=next
  if(next==='custom') {leaveRows();task.value='';view.value=undefined}
  else void load()
}
function move(key:string) {
  const members=key==='all' || key==='formal'
  const next=tabs.value.find(t=>t.key===(members?'growth':key))
  if(!next) return
  area.value=next.key
  void load(members && can('members.list') ? key : undefined)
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
  } catch(e) { if(id===generation) failed(e) }
  finally { if(id===generation) busy.value=false }
}
async function download(mode:'image'|'excel',fields:number[]) {
  const result=await client.board(props.group,{...rowParams(),mode,fields})
  return {columns:result.columns,cells:result.rows.map(r=>r.cells),file:result.file}
}
function handleTask(key:string) {
  if(!can(key)) return
  leaveRows()
  task.value=key
  if(isPeople(key)) emit('people',true)
  globalThis.window.scrollTo({top:0})
}
async function pulse() {
  if(!alive || polling || !view.value || task.value || detail.value || busy.value || globalThis.document.hidden) return
  if(Date.now()-view.value.asOf>=300000 || today()!==view.value.updated.slice(0,10)) return load()
  const id=generation
  polling=true
  try {
    const result=await client.board(props.group,{...params(),mode:'pulse'})
    if(id!==generation || !view.value) return
    view.value.tasks=result.tasks;view.value.current=result.current;liveTime.value=result.updated;error.value=''
  } catch(e) {
    if(id===generation) failed(e)
  } finally {polling=false}
}
let timer:ReturnType<typeof globalThis.setInterval>
onMounted(()=>{void load();timer=globalThis.setInterval(pulse,5000)})
onUnmounted(()=>{generation++;alive=false;globalThis.clearInterval(timer)})
</script>
<template>
  <MemberDesk v-if="isPeople(task)" :group="group" :actor="actor" :token="token" :name="name" :permissions="permissions"
    :initial="task" @back="back" @denied="emit('denied',$event)" />
  <div v-else class="board">
    <div class="board-head">
      <h1>{{ chair ? '会长看板' : '运营看板' }}</h1>
      <span v-if="view && !detail && !task" class="time" :title="'统计截止 '+view.updated+'，当前状态更新于 '+liveTime+'（北京时间）'">
        {{ updated }} 更新 · 北京时间
      </span>
      <div v-if="tabs.length && !detail && !task && area!=='service'" class="board-filters">
        <select v-if="chair && showSummary" v-model="compare" aria-label="数据对比">
          <option value="previous">对比 · 环比</option>
          <option value="annual">对比 · 同比</option>
        </select>
        <select aria-label="统计周期" :value="period" @change="changePeriod(($event.target as HTMLSelectElement).value as Input['period'])">
          <option v-for="p in periods" :key="p.key" :value="p.key">{{p.label}}</option>
        </select>
        <template v-if="period==='custom'">
          <input v-model="from" type="date" aria-label="开始日期" :max="today()" @change="changePeriod('custom')">
          <span>至</span>
          <input v-model="to" type="date" aria-label="结束日期" :max="today()" @change="changePeriod('custom')">
        </template>
        <button v-else class="range" :title="view?.range" aria-label="自定义统计日期" @click="beginCustom">{{rangeLabel}}<DeskIcon name="down"/></button>
        <button class="refresh" :disabled="busy" @click="load()"><DeskIcon name="refresh"/>{{period==='custom'?'查询并刷新':'刷新'}}</button>
      </div>
    </div>
    <div v-if="!tabs.length" class="hint">暂未分配可查看的看板模块。</div>
    <template v-else-if="task">
      <section class="desk-card task-page">
        <header><button type="button" class="back" @click="load()">‹ 返回看板并刷新</button><h2>{{ taskLabel }}</h2></header>
        <WorkPanel :group="group" :permissions="permissions" :initial="task" :area="taskArea" :upcoming="task==='activity.list'" :token="token" />
      </section>
    </template>
    <template v-else>
      <div class="desk-tabs">
        <button v-for="t in tabs" :key="t.key" :class="{chosen:t.key===area}" :aria-pressed="t.key===area" @click="move(t.key)">{{t.label}}</button>
      </div>
      <SubscriptionPanel v-if="area==='service' && chair" :group="group" :token="token" />
      <ChairSummary v-else-if="chair && showSummary && view && !detail" :view="view" :compare="compare"
        @move="move" @task="handleTask" @navigate="emit('navigate',$event)" />
      <OpsSummary v-else-if="showSummary && view && !detail" :view="view" :permissions="permissions" :period="period"
        @move="move" @task="handleTask" />
      <div v-if="view && !showSummary" class="hint">{{view.range}} · 北京时间 {{view.updated}}</div>
      <div v-if="detail" class="detail desk-card">
        <div class="filters">
          <button class="back" @click="leaveRows">‹ 返回专题</button>
          <strong>{{detail.label}}</strong>
          <input v-model="search" placeholder="搜索前两列" maxlength="60" @keyup.enter="details()" />
          <button :disabled="busy" @click="details()">查询</button>
          <TableDownload v-if="detail.downloadable && page?.rows.length && !busy" :columns="page.columns" :title="detail.label+' '+view?.range" :request="download" />
        </div>
        <div class="tablebox" v-if="page?.rows.length">
          <table><thead><tr><th v-for="(c,i) in page.columns" :key="i">{{c}}</th></tr></thead>
            <tbody><tr v-for="(r,i) in page.rows" :key="i"><td v-for="(cell,j) in r.cells" :key="j">{{cell}}</td></tr></tbody>
          </table>
        </div>
        <button v-if="page?.hasMore && !busy && !error" @click="details(true)">加载更多明细</button>
        <div v-if="page && !page.hasMore" class="hint">{{page.rows.length?'已显示全部 '+page.rows.length+' 条':'暂无匹配记录'}}</div>
      </div>
      <component :is="showSummary?'details':'section'" v-else-if="view" class="desk-card more-data">
        <summary v-if="showSummary">更多指标、待办与统计说明</summary>
        <div v-if="showSummary" class="hint">统计截止 {{ view.updated }} · 北京时间{{ view.range.endsWith(today()) ? ' · 今日数据实时更新中' : '' }}</div>
        <div v-if="view.tasks.length || area==='tasks' || (area==='overview' && can('board.tasks') && can('circle.review'))" class="queue">
          <div class="caption">{{board==='chair'?'经营提醒':'工作待办'}} · 当前</div>
          <div class="items">
            <button v-for="t in view.tasks" :key="t.key" @click="handleTask(t.key)">{{t.label}} <strong>{{t.count}}</strong> ›</button>
            <button v-if="can('circle.review') && can('board.tasks')" @click="handleTask('circle.review')">内容审核 ›</button>
          </div>
          <div v-if="!view.tasks.length && !can('circle.review')" class="hint">暂无可处理的待办</div>
        </div>
        <div v-if="view.current.length || view.tasks.length" class="live">
          <div class="hint">当前 · {{liveTime}} 更新，不随周期变化</div>
          <div class="items">
            <button v-for="c in view.current" :key="c.label" :disabled="!c.detail && !c.area" @click="inspect(c)">{{c.label}} <strong>{{c.value}}</strong>{{c.detail||c.area?' ›':''}}</button>
          </div>
        </div>
        <div v-if="view.metrics.length" class="cards">
          <button v-for="m in view.metrics" :key="m.label" class="metric" :disabled="!m.area && !m.detail" @click="inspect(m)">
            <div class="label">{{m.label}}{{m.area||m.detail?' ›':''}}</div>
            <div class="number">{{m.value}}</div>
            <div v-if="(!m.previous || m.previous === '—') && (!m.annual || m.annual === '—')" class="diff">暂无可比数据</div>
            <div v-else class="diff">环比 {{m.previous || '—'}} · 同比 {{m.annual || '—'}}</div>
          </button>
        </div>
        <div v-if="view.details.length || (area==='fees' && can('fees.follow')) || (area==='activity' && can('activity.roster'))" class="links">
          <div class="caption">数据明细</div>
          <div class="items">
            <button v-for="d in view.details" :key="d.key" @click="openDetail(d)">{{d.label}} ›</button>
            <button v-if="area==='fees' && can('fees.follow')" @click="handleTask('fees.follow')">会费跟进名单 ›</button>
            <button v-if="area==='activity' && can('activity.roster')" @click="handleTask('activity.roster')">按场次查看报名与到场 ›</button>
          </div>
        </div>
        <div v-if="view.charts.length" class="plot">
          <div class="caption">趋势与分布</div>
          <div class="items">
            <button v-for="(s,i) in view.charts" :key="s.label" :class="{chosen:chart===i}" @click="chart=i">{{s.label}}</button>
          </div>
          <div class="plotbox">
            <div v-for="(p,i) in chartData" :key="i" class="barrow">
              <div class="day">{{p.date}}</div><div class="track"><div class="bar" :style="{width:p.width}"></div></div>
              <div class="amount">{{p.value}}</div>
            </div>
          </div>
        </div>
        <div v-for="note in view.notes" :key="note" class="hint">{{note}}</div>
      </component>
      <div v-if="busy" class="hint">{{page?'正在追加明细…':'正在加载…'}}</div>
      <div v-if="error" class="error" role="alert">{{error}} <button @click="detail?details(!!page):load()">重试</button></div>
    </template>
  </div>
</template>
<style scoped>
.board { color:var(--ink); line-height:1.5; font-size:14px; }
.board-head { display:flex; align-items:center; gap:20px; margin-bottom:22px; flex-wrap:wrap; }
.board-head h1 { font-size:30px; line-height:42px; color:var(--ink); }
.time { font-size:15px; color:var(--secondary); padding-top:4px; }
.board-filters { display:flex; align-items:center; gap:12px; margin-left:auto; flex-wrap:wrap; }
.board-filters select,.board-filters input,.board .board-filters button {
  display:flex; align-items:center; justify-content:space-between; background:white; border:1px solid #d2dfdf; min-height:41px;
  color:var(--ink); padding:6px 14px; border-radius:7px; font:inherit; font-size:16px; box-shadow:0 2px 4px #274e4004;
}
.board-filters select {
  min-width:110px; cursor:pointer; appearance:none; padding-right:38px;
  background: white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='M5 8l5 5 5-5' fill='none' stroke='%23101f24' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E") right 12px center / 20px 20px no-repeat;
}
.board-filters select[aria-label="数据对比"] { min-width:128px; }
.board-filters .range { min-width:180px; }
.board-filters .range .desk-icon { width:18px; }
.board .board-filters .refresh { min-width:104px; gap:11px; justify-content:center; }
.refresh .desk-icon { color:var(--pine); }
.board .board-filters :is(button,select,input):hover { border-color:var(--pine); }
.board-filters button:disabled { opacity:.6; }
.desk-tabs { margin-bottom:21px; }
.task-page header { display:flex; align-items:center; gap:18px; }
.task-page h2 { margin:0; font-size:19px; }
.more-data { margin-top:22px; }
.more-data summary { cursor:pointer; font-size:15px; }
@media(max-width:1270px) {
  .board-head { gap:12px; }
  .board-filters { gap:7px; }
  .board-filters select,.board-filters input,.board .board-filters button,.time { min-width:auto; font-size:14px; padding-inline:8px; }
  .board-filters select,.board-filters select[aria-label="数据对比"] { min-width:94px; padding-right:30px; background-position:right 6px center; }
  .board-head h1 { font-size:25px; }
  .board-filters .range { gap:12px; }
}
@media(max-width:1130px) {
  .board-filters { margin-left:0; }
}
@media(max-width:620px) {
  .board-head { margin-bottom:14px; }
  .board-filters { display:grid; width:100%; grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
  .board-filters select,.board-filters select[aria-label="数据对比"],.board-filters input,.board .board-filters button { width:100%; min-width:0; }
  .board-filters span { display:none; }
  .board-filters input:first-of-type { grid-column:1; }
  .board-filters input + .refresh { grid-column:1/-1; }
}
.filters,.items{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.board :is(.items,.filters,.detail,.error) button{border:1px solid transparent;line-height:1.55;min-height:36px;padding:6px 12px;margin:0;font-size:14px;background:#f0f6f3;color:#19674e;border-radius:8px;white-space:normal}
.board :is(.items,.filters,.detail,.error) button:not(:disabled){cursor:pointer}.board :is(.items,.filters,.detail,.error) button:not(:disabled):hover{border-color:#459475}
.board :is(.items,.filters,.detail,.error) button:disabled{cursor:default;opacity:1}
.board :is(.items,.filters,.detail,.error) button::after{border:0}
.board .on,.board .primary{background:#126b50;color:white}
.board .items .chosen{background:#e2f2ea;color:#105a42;font-weight:600;box-shadow:inset 0 -2px #146c50}
.board .back{border:0;padding:9px 14px;border-radius:6px;color:#14674e;background:#eef6f2}
.topics button{padding:6px 9px;background:transparent;color:#4a625c}
.filters{margin:14px 0 8px}.filters select,.filters input{border:1px solid #cdded6;border-radius:8px;background:white;color:#25493e;padding:8px;font:inherit}
.caption{font-size:16px;font-weight:600;margin-bottom:10px}
.live,.links,.plot,.queue{margin:16px 0}.live button{background:none;padding:4px 6px;color:#39594e}
.live strong,.queue strong{font-size:18px;color:#103f30;margin-left:4px}
.queue{padding:18px 20px;border-radius:12px;background:#edf5f1}
.board .queue .items button{background:white;color:#15533f;border-radius:8px;padding:8px 14px}
.live .items {margin-top:8px}
.board .items button {border-radius:7px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(max(178px,calc(25% - 12px)),1fr));gap:12px;margin:20px 0}
.board .metric{padding:16px 18px;text-align:left;background:#fff;border:1px solid #d9e5df;color:var(--ink);border-radius:10px;min-width:0;font:inherit}
.board .metric:enabled{cursor:pointer}
.board .metric:enabled:hover,.board .metric:focus-visible{background:#f5f8f7;border-color:#74a995}
.number{font-size:28px;font-weight:650;font-variant-numeric:tabular-nums;margin:4px 0;color:#103f32;overflow-wrap:anywhere}
.hint,.diff{font-size:13px;color:#536c63;line-height:1.6}
.plot{border:1px solid #dfeae6;border-radius:14px;padding:16px}
.plotbox{max-height:310px;overflow:auto;margin-top:14px}
.barrow{display:flex;align-items:center;gap:12px;min-height:30px;font-size:13px}
.day{width:94px;overflow-wrap:anywhere}.track{height:10px;background:#f0f4f2;flex:1;border-radius:6px}.bar{background:#248362;border-radius:6px;height:100%}
.amount{min-width:48px;text-align:right;padding-right:8px}
.error{color:#a23223;margin-top:12px}.tablebox{overflow-x:auto;margin:16px 0}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:12px 8px;border-bottom:1px solid #dfe9e3;min-width:80px;overflow-wrap:anywhere}th{background:#f4f8f6}
</style>
