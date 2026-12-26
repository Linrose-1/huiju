<script setup lang="ts">
import { computed } from 'vue'
import type { OfficeTypes } from '../../services/office'
import { coreMetrics } from './chair-summary'
import BoardTasks from './BoardTasks.vue'
import BoardTrend from './BoardTrend.vue'
import DeskIcon from './DeskIcon.vue'

type Period=OfficeTypes['BoardInput']['period']
const props=defineProps<{view:OfficeTypes['BoardResult'];permissions:string[];period:Period}>()
const emit=defineEmits<{move:[key:string];task:[key:string]}>()
const periodNames:Record<Exclude<Period,'custom'>,string>={
  today:'今日',yesterday:'昨日',week:'近 7 天 · 含今天',rolling:'近 30 天 · 含今天',
  month:'本月',last:'上月',quarter:'本季度',year:'本年度',
}
const can=(key:string)=>props.permissions.includes(key)
const metrics=computed(()=>coreMetrics(props.view.metrics,props.permissions))
const get=(name:string)=>props.view.current.find(m=>m.label===name)?.value
const showMembers=computed(()=>can('members.stats') || can('members.list'))
</script>

<template>
  <div class="ops-summary">
    <BoardTasks v-if="can('board.tasks')" :tasks="view.tasks" :permissions="permissions"
      @task="emit('task',$event)" @more="emit('move','tasks')" />
    <section v-if="can('board.summary')" class="ops-data">
      <header><h2>运营数据</h2><span>{{ period==='custom'?view.range:periodNames[period] }}</span></header>
      <div class="ops-columns">
        <section v-if="metrics.length" class="desk-card indicators">
          <div class="metric-row">
            <h3>关键指标</h3><span>本期</span><span>环比</span>
          </div>
          <button v-for="m in metrics" :key="m.source" type="button" class="metric-row" :title="m.source" @click="emit('move',m.area)">
            <span>{{ m.label }}</span>
            <strong>{{ m.value }}</strong>
            <span :class="{change:m.previous && m.previous!=='—'}">{{ m.previous || '—' }}</span>
            <DeskIcon name="right" />
          </button>
        </section>
        <component :is="can('members.active')?BoardTrend:'section'" v-if="can('members.active') || showMembers"
          class="members" v-bind="can('members.active')?{ view,ops:true }:{ class:'desk-card' }"
          @open="emit('move','active')">
          <div v-if="showMembers" class="counts">
            <template v-if="can('members.stats')">
              <span>当前成员 <strong>{{ get('社群成员') ?? '—' }}</strong></span>
              <span>正式在册 <strong>{{ get('正式在册') ?? '—' }}</strong></span>
            </template>
            <button v-if="can('members.list')" type="button" class="desk-link" @click="emit('task','members.list')">会员名单<DeskIcon name="right" /></button>
          </div>
        </component>
        <p v-if="!metrics.length && !can('members.active') && !showMembers" class="desk-card empty">暂无获授权的统计模块。</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ops-summary { display:grid; gap:26px; font-size:16px; font-variant-numeric:tabular-nums; }
.ops-data { min-width:0; }
header { display:flex; gap:18px; flex-wrap:wrap; align-items:center; margin-bottom:13px; color:var(--secondary); }
h2,h3 { color:var(--ink); margin:0; font-weight:700; }
h2 { font-size:22px; }
h3 { font-size:19px; }
.ops-columns { display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,1fr); gap:20px; align-items:stretch; }
.members { grid-column:1; grid-row:1; }
.members:not(.trend) { align-self:start; }
.ops-columns>:only-child { grid-column:1/-1; }
.indicators { padding:17px 22px; display:flex; flex-direction:column; }
.metric-row { display:grid; grid-template-columns:1fr minmax(0,.9fr) minmax(0,1.1fr) 20px; align-items:center; gap:5px; color:var(--secondary); padding:0; text-align:right; min-height:39px; overflow-wrap:anywhere; }
.metric-row:first-child { padding-bottom:10px; }
.metric-row>:first-child { text-align:left; }
button.metric-row { flex:1; width:100%; border:0; border-top:1px solid var(--edge); color:var(--ink); background:none; }
button.metric-row:hover { background:#eff8f5; }
.metric-row strong { font:700 18px/1.35 'Segoe UI',sans-serif; }
.metric-row .desk-icon,.change { color:#077046; }
.metric-row .desk-icon { font-size:13px; justify-self:end; }
.counts { display:flex; align-items:center; flex-wrap:wrap; gap:14px 26px; color:var(--secondary); }
.trend .counts { padding-top:20px; margin-top:14px; border-top:1px solid var(--edge); }
.counts span { display:flex; gap:14px; align-items:center; }
.counts span + span { border-left:1px solid #d7e2df; padding-left:26px; }
.counts strong { color:var(--ink); font:700 23px/1.3 'Segoe UI',sans-serif; }
.counts button { margin-left:auto; font-size:16px; }
.empty { color:var(--secondary); margin:0; }
@media(max-width:1240px) {
  .ops-summary,.counts button { font-size:14px; }
  .ops-columns { gap:16px; }
  .counts { gap:10px; }
  .counts span { gap:8px; }
  .counts span + span { padding-left:10px; }
  .counts strong { font-size:19px; }
  .indicators { padding-inline:16px; }
  .metric-row strong { font-size:16px; }
  h2 { font-size:20px; }
  h3 { font-size:17px; }
}
@media(max-width:790px) {
  .ops-columns { grid-template-columns:minmax(0,1fr); }
  .ops-summary { gap:16px; }
  .metric-row { grid-template-columns:1.25fr 1fr 1fr 14px; }
}
</style>
