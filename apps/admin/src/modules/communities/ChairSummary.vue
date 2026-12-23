<script setup lang="ts">
import { computed,ref } from 'vue'
import type { OfficeTypes } from '../../services/office'
import { coreMetrics, quota, trendPoints } from './chair-summary'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<{
  view:OfficeTypes['BoardResult']
  compare:'previous'|'annual'
}>()
const emit=defineEmits<{
  move:[key:string]
  task:[key:string]
  navigate:[key:'ops'|'service']
}>()
const tasks=[
  {key:'members.join', label:'普通入群申请', icon:'members', action:'去审核'},
  {key:'members.free', label:'免费入会申请', icon:'gift', action:'去审核'},
  {key:'fees.review', label:'收费入会凭证', icon:'coins', action:'去核对'},
] as const
const queue=computed(()=>tasks.flatMap(t=>{
  const row=props.view.tasks.find(row=>row.key===t.key)
  return row ? [{...t,count:row.count}] : []
}))
const overview=computed(()=>coreMetrics(props.view.metrics))
const get=(name:string)=>props.view.current.find(m=>m.label===name)?.value
const seats=computed(()=>quota(props.view.current))
const trend=computed(()=>trendPoints(props.view.charts.find(c=>c.label==='活跃会员')?.points??[]))
const point=ref<number>()
const focus=computed(()=>point.value===undefined ? undefined : trend.value.line[point.value])
function hover(event:globalThis.PointerEvent) {
  const box=(event.currentTarget as globalThis.SVGElement).getBoundingClientRect()
  point.value=Math.round((event.clientX-box.left)/box.width*(trend.value.line.length-1))
}
</script>

<template>
  <div class="summary">
    <div class="desk-card metrics">
      <div class="kpi">
        <span>社群成员 <small>当前</small></span><strong>{{ get('社群成员') ?? '—' }}</strong>
        <span>含普通成员 {{ get('普通成员') ?? '—' }} 人</span>
      </div>
      <div class="kpi">
        <span>正式在册 <small>当前</small></span><strong>{{ get('正式在册') ?? '—' }}</strong>
        <span>{{ seats.remaining===undefined ? '可用名额 —' : '可用名额 '+seats.remaining+' 个' }}</span>
      </div>
      <button v-for="metric in overview" :key="metric.label" class="kpi" type="button" :title="metric.source" @click="emit('move',metric.area!)">
        <span>{{ metric.label }}<DeskIcon name="right" /></span><strong>{{ metric.value }}</strong>
        <span v-if="!metric[compare] || metric[compare]==='—'">暂无可比数据</span>
        <span v-else class="comparison">{{ compare==='previous'?'环比':'同比' }} {{ metric[compare] }}</span>
      </button>
    </div>
    <div class="paired">
      <section class="desk-card plot">
        <header>
          <h2>每日活跃人数 <em>单位 人</em></h2>
          <button class="desk-link" @click="emit('move','active')">查看活跃分析<DeskIcon name="right" /></button>
        </header>
        <div v-if="trend.line.length" class="chart">
          <div v-for="(level,i) in trend.levels" :key="level" class="line" :style="{top:i*50+'%'}"><span>{{ level }}</span></div>
          <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" :aria-label="view.range+' 每日活跃人数'"
            @pointermove="hover" @pointerleave="point=undefined">
            <defs>
              <linearGradient id="active-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#56d6ab" stop-opacity=".32" />
                <stop offset="1" stop-color="#56d6ab" stop-opacity=".03" />
              </linearGradient>
            </defs>
            <polygon v-if="trend.line.length>1" :points="'0,160 '+trend.coords+' 600,160'" fill="url(#active-area)" />
            <polyline :points="trend.coords" fill="none" stroke="#00a76d" stroke-width="2" vector-effect="non-scaling-stroke" />
          </svg>
          <template v-for="p in trend.line.filter(p=>p.tick)" :key="p.label">
            <span class="point" :style="{left:p.x/6+'%',top:p.y/1.6+'%'}" />
            <span class="date" :style="{left:p.x/6+'%'}">{{ p.date }}</span>
            <span v-if="trend.line.length===1" class="single-day" :style="{top:p.y>80?'26%':'64%'}">
              {{ p.date }} 活跃 {{ p.value }} 人
              <span>本期仅有 1 天的统计</span>
            </span>
          </template>
          <span v-if="trend.line.length>1 && focus" class="tooltip" :style="{left:Math.min(80,Math.max(20,focus.x/6))+'%',top:focus.y/1.6+'%'}">{{ focus.label }}&emsp;{{ focus.value }} 人</span>
        </div>
        <p v-else class="no-trend">本期暂无活跃记录</p>
      </section>
      <section class="desk-card service">
        <header>
          <h2>社群服务概况 <small>当前</small></h2>
          <button class="desk-link" @click="emit('move','service')">额度详情<DeskIcon name="right" /></button>
        </header>
        <div class="amount">正式会员名额 <strong>{{ seats.used ?? '—' }} / {{ seats.total ?? '—' }}</strong></div>
        <div class="track"><div :style="{width:seats.percent+'%'}" /></div>
        <div class="remaining">
          <template v-if="seats.over>0">已超额 <b>{{ seats.over }}</b> 人</template>
          <template v-else-if="seats.remaining!==undefined">还可新增 <b>{{ seats.remaining }}</b> 名正式会员</template>
          <template v-else-if="seats.status==='保留期'">服务已结束，暂不可新增正式会员</template>
          <template v-else>暂无套餐名额信息</template>
        </div>
        <div class="entry">服务状态<strong>{{ seats.status ?? '—' }}</strong></div>
        <div class="entry">服务到期日<strong>{{ seats.end ?? '—' }}</strong></div>
        <button class="desk-link renewal" @click="emit('navigate','service')">查看套餐及续费<DeskIcon name="right" /></button>
      </section>
    </div>
    <section v-if="queue.length" class="desk-card tasks">
      <header>
        <h2>待处理事项 <small>当前</small></h2>
        <button class="desk-link" @click="emit('navigate','ops')">进入运营看板<DeskIcon name="right" /></button>
      </header>
      <div class="task-grid">
        <button v-for="item in queue" :key="item.key" type="button" @click="emit('task',item.key)">
          {{ item.label }}
          <span class="quantity"><DeskIcon :name="item.icon" /><strong>{{ item.count }}</strong> 件
            <span class="desk-link">{{ item.action }}<DeskIcon name="right" /></span>
          </span>
        </button>
      </div>
    </section>
    <button v-for="n in seats.notices" :key="n.label" class="desk-link notice" @click="emit('move','service')">{{ n.label }}&emsp;查看订阅<DeskIcon name="right" /></button>
  </div>
</template>

<style scoped>
.summary { display:grid; gap:18px; font-size:16px; font-variant-numeric:tabular-nums; }
.metrics { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); padding:20px 0; }
.kpi { display:flex; flex-direction:column; gap:6px; text-align:left; border:none; background:none; padding:0 clamp(12px,1.55vw,24px); position:relative; font-size:16px; color:var(--ink); min-width:0; }
.kpi + .kpi::before { content:''; position:absolute; top:4px; bottom:4px; left:0; width:1px; background:#d7e2df; }
.kpi strong { font:700 clamp(23px,2.4vw,38px)/1.25 Arial,sans-serif; overflow-wrap:anywhere; max-width:100%; }
.kpi span:first-child { display:flex; align-items:center; justify-content:space-between; width:100%; }
.kpi small { margin-right:auto; }
.kpi span:last-child { font-size:14px; color:var(--secondary); }
.kpi span.comparison { font-size:15px; color:#007d49; font-weight:600; }
button.kpi:hover,.task-grid button:hover { background:#e3f5ee; }
.kpi .desk-icon { font-size:13px; }
small { font-size:14px; padding:2px 9px; background:#dcf7eb; color:var(--pine); font-weight:500; margin-left:11px; border-radius:5px; vertical-align:2px; }
.paired { display:grid; grid-template-columns:minmax(0,1.84fr) minmax(330px,1fr); gap:18px; }
header,.entry,.amount { display:flex; justify-content:space-between; align-items:center; gap:8px; }
h2 { font-size:19px; line-height:1.35; font-weight:700; color:var(--ink); margin:0; }
h2 em { font-size:14px; margin-left:22px; font-style:normal; font-weight:400; color:var(--secondary); }
.plot,.service { min-height:294px; display:flex; flex-direction:column; }
.chart { position:relative; flex:1; margin:34px 32px 32px 42px; color:#516574; font:13px Arial,sans-serif; }
.chart svg { position:absolute; inset:0; height:100%; width:100%; overflow:visible; cursor:crosshair; }
.line { position:absolute; left:0; right:0; border-top:1px dashed #d9e3e6; }
.line:nth-child(3) { border-top-style:solid; }
.line span,.date,.point,.tooltip { position:absolute; pointer-events:none; }
.line span { right:calc(100% + 10px); transform:translateY(-50%); }
.date { top:calc(100% + 10px); transform:translateX(-50%); }
.point { width:9px; height:9px; border:2px solid #018656; background:white; border-radius:50%; transform:translate(-50%,-50%); }
.tooltip { transform:translate(-50%,-115%); white-space:nowrap; border-radius:5px; background:#124736; color:white; padding:7px 10px; }
.single-day { position:absolute; left:50%; transform:translate(-50%,-50%); white-space:nowrap; text-align:center; font:600 16px/1.5 'Microsoft YaHei',sans-serif; color:var(--pine); pointer-events:none; }
.single-day span { display:block; font-size:13px; color:var(--secondary); font-weight:400; }
.no-trend { margin:auto; color:var(--secondary); }
.service header .desk-link,.entry { color:var(--secondary); }
.amount { margin-top:19px; }
.amount strong { font-size:22px; }
.track { background:#e8eef0; height:9px; border-radius:6px; margin:13px 0; }
.track div { height:100%; background:#009867; border-radius:6px; }
.remaining { padding-bottom:13px; border-bottom:1px solid var(--edge); font-weight:600; }
.remaining b { color:#ca670e; font-size:18px; }
.entry { margin-top:11px; }
.entry strong { color:var(--ink); }
.renewal { margin:auto 0 0 auto; padding-top:10px; }
.task-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; margin-top:19px; }
.task-grid button { background:#eff8f5; border:0; padding:14px 19px; border-radius:8px; color:var(--ink); text-align:left; }
.quantity { display:flex; gap:9px; align-items:center; margin-top:7px; }
.quantity > .desk-icon { color:#008952; font-size:21px; }
.task-grid button:nth-child(2) .quantity>.desk-icon { color:#167bfc; }
.task-grid button:nth-child(3) .quantity>.desk-icon { color:#f09516; }
.quantity strong { font-size:29px; }
.quantity .desk-link { margin-left:auto; }
.notice { color:#8d531e; }
@media(max-width:1240px) {
  .kpi,.summary { font-size:14px; }
  .kpi .comparison { font-size:14px; }
  h2 { font-size:17px; }
  h2 em { margin-left:7px; }
  small { margin-left:5px; font-size:12px; padding:3px 6px; }
  .desk-card:not(.metrics) { padding:18px 16px; }
  .paired { grid-template-columns:minmax(0,1fr) 310px; }
  .task-grid button { padding:12px; }
  .desk-link { font-size:14px; }
}
@media(max-width:1050px) {
  .paired { grid-template-columns:minmax(0,1fr) 290px; }
  h2 em { display:none; }
}
@media(max-width:760px) {
  .paired,.task-grid { grid-template-columns:1fr; }
  .metrics { grid-template-columns:repeat(6,minmax(0,1fr)); gap:18px 0; padding:16px 0; }
  .kpi { grid-column:span 2; padding-inline:10px; }
  .kpi:nth-child(-n+2) { grid-column:span 3; }
  .kpi:nth-child(3)::before { display:none; }
  .kpi span:last-child { font-size:12px; }
  .kpi strong { font-size:21px; }
  .chart { margin:30px 18px 30px 30px; }
  .task-grid button { display:flex; align-items:center; gap:8px; }
  .quantity { flex:1; margin:0; gap:5px; }
  .plot { min-height:246px; }
  .service { min-height:260px; }
}
@media(max-width:360px) {
  .kpi { font-size:13px; padding-inline:6px; }
  .kpi .desk-icon { display:none; }
  .quantity { flex-wrap:wrap; }
  header { flex-wrap:wrap; }
}
</style>
