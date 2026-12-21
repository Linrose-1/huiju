<script setup lang="ts">
import { computed,onMounted,onUnmounted,ref } from 'vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import WorkPanel from './WorkPanel.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import { officeApi,officeError as message,type OfficeTypes } from '../../services/office'
import TableDownload from './TableDownload.vue'
const props=defineProps<{group:string;chair:boolean;permissions:string[];token:string}>()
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
async function download(mode:'image'|'excel',fields:number[]) {
  const result=await client.board(props.group,{...rowParams(),mode,fields})
  return {columns:result.columns,cells:result.rows.map(r=>r.cells),file:result.file}
}
function handleTask(key:string) {generation++;task.value=key}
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
  <div class="board">
    <div class="switches">
      <button v-if="chair" :class="{on:board==='chair'}" @click="switchBoard('chair')">会长看板</button>
      <button :class="{on:board==='ops'}" @click="switchBoard('ops')">运营看板</button>
    </div>
    <div v-if="!tabs.length" class="hint">暂未分配可查看的看板模块。</div>
    <template v-else-if="task">
      <button class="back" @click="load()">‹ 返回看板并刷新</button>
      <AdmissionPanel v-if="task==='members.join'" :group="group" :token="token" />
      <WorkPanel v-else :group="group" :permissions="permissions" :initial="task" :upcoming="task==='activity.list'" :token="token" />
    </template>
    <template v-else>
      <div class="topics">
        <button v-for="t in tabs" :key="t.key" :class="{chosen:t.key===area}" @click="move(t.key)">{{t.label}}</button>
      </div>
      <SubscriptionPanel v-if="area==='service' && chair" :group="group" :token="token" />
      <div v-else-if="!detail" class="filters">
        <select aria-label="统计周期" :value="period" @change="changePeriod(($event.target as HTMLSelectElement).value as Input['period'])">
          <option v-for="p in periods" :key="p.key" :value="p.key">{{p.label}}</option>
        </select>
        <template v-if="period==='custom'">
          <input v-model="from" type="date" aria-label="开始日期" :max="today()" @change="view=undefined"/>
          <span>至</span>
          <input v-model="to" type="date" aria-label="结束日期" :max="today()" @change="view=undefined"/>
        </template>
        <button class="primary" :disabled="busy" @click="load()">{{ period==='custom'?'查询并刷新':'刷新数据' }}</button>
      </div>
      <div v-if="view" class="hint">{{view.range}} · 北京时间 {{view.updated}} {{view.range.endsWith(view.updated.slice(0,10))?' · 实时更新中':''}}</div>
      <div v-if="detail" class="detail">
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
      <template v-else-if="view">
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
            <div class="diff">环比 {{m.previous}} · 同比 {{m.annual}}</div>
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
      </template>
      <div v-if="busy" class="hint">{{page?'正在追加明细…':'正在加载…'}}</div>
      <div v-if="error" class="error">{{error}} <button @click="detail?details(!!page):load()">重试</button></div>
    </template>
  </div>
</template>
<style scoped>
.board{margin:20px 0;border-top:1px solid #dde9e3;color:#163e34;line-height:1.5;font-size:14px}
.switches,.topics,.filters,.items{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.board button{border:1px solid transparent;line-height:1.55;min-height:36px;padding:6px 12px;margin:0;font-size:14px;background:#f0f6f3;color:#19674e;border-radius:8px;white-space:normal}
.board button:not(:disabled){cursor:pointer}.board button:not(:disabled):hover{border-color:#459475}
.board button:disabled{cursor:default;opacity:1}
.board button::after{border:0}
.switches{margin:20px 0 12px}.switches button{font-size:18px;font-weight:600;padding:8px 18px;background:none}
.board .on,.board .primary{background:#126b50;color:white}
.board .chosen{background:#e2f2ea;color:#105a42;font-weight:600;box-shadow:inset 0 -2px #146c50}
.board .back{color:#14674e;background:#eef6f2}
.topics{padding-bottom:10px;border-bottom:1px solid #dfebe6}
.topics button{padding:6px 9px;background:transparent;color:#4a625c}
.filters{margin:14px 0 8px}.filters select,.filters input{border:1px solid #cdded6;border-radius:8px;background:white;color:#25493e;padding:8px;font:inherit}
.caption{font-size:16px;font-weight:600;margin-bottom:10px}
.live,.links,.plot,.queue{margin:16px 0}.live button{background:none;padding:4px 6px;color:#39594e}
.live strong,.queue strong{font-size:18px;color:#103f30;margin-left:4px}
.queue{padding:14px;border-radius:12px;background:#f8f5ec}.queue button{background:#fff;color:#78531f}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px;margin:14px 0}
.board .metric{padding:14px;text-align:left;background:#f4f8f6;color:#315349;border-radius:12px;min-width:0}
.number{font-size:28px;font-weight:650;font-variant-numeric:tabular-nums;margin:4px 0;color:#103f32;overflow-wrap:anywhere}
.hint,.diff{font-size:13px;color:#536c63;line-height:1.6}
.plot{border:1px solid #dfeae6;border-radius:14px;padding:16px}
.plotbox{max-height:310px;overflow:auto;margin-top:14px}
.barrow{display:flex;align-items:center;gap:12px;min-height:30px;font-size:13px}
.day{width:94px;overflow-wrap:anywhere}.track{height:10px;background:#f0f4f2;flex:1;border-radius:6px}.bar{background:#248362;border-radius:6px;height:100%}
.amount{min-width:48px;text-align:right;padding-right:8px}
.error{color:#a23223;margin-top:12px}.tablebox{overflow-x:auto;margin:16px 0}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:12px 8px;border-bottom:1px solid #dfe9e3;min-width:80px;overflow-wrap:anywhere}th{background:#f4f8f6}
</style>
