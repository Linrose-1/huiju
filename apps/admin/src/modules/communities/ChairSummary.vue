<script setup lang="ts">
import { computed } from 'vue'
import type { OfficeTypes } from '../../services/office'
import { coreMetrics, quota } from './chair-summary'
import DeskIcon from './DeskIcon.vue'
import BoardTrend from './BoardTrend.vue'
import BoardTasks from './BoardTasks.vue'

const props=defineProps<{
  view:OfficeTypes['BoardResult']
  compare:'previous'|'annual'
}>()
const emit=defineEmits<{
  move:[key:string]
  task:[key:string]
  navigate:[key:'ops'|'service']
}>()
const overview=computed(()=>coreMetrics(props.view.metrics))
const get=(name:string)=>props.view.current.find(m=>m.label===name)?.value
const seats=computed(()=>quota(props.view.current))
const deadline=computed(()=>props.view.current.find(m=>['试用至','保留至','宽限至'].includes(m.label)))
</script>

<template>
  <div class="summary">
    <div class="desk-card metrics">
      <button class="kpi" type="button" @click="emit('move','all')">
        <span><i><DeskIcon name="members" /></i>社群成员<small>当前</small><DeskIcon name="right" /></span>
        <strong>{{ get('社群成员') ?? '—' }}</strong>
        <span>普通成员 {{ get('普通成员') ?? '—' }} 人</span>
      </button>
      <button class="kpi" type="button" @click="emit('move','formal')">
        <span><i><DeskIcon name="badge" /></i>正式在册<small>当前</small><DeskIcon name="right" /></span>
        <strong>{{ get('正式在册') ?? '—' }}</strong>
        <span v-if="seats.over>0">已超额 {{ seats.over }} 人</span>
        <span v-else-if="seats.remaining!==undefined">剩余名额 {{ seats.remaining }} 人</span>
        <span v-else>{{ seats.status==='未订阅' ? '暂未订阅套餐' : '暂无名额信息' }}</span>
      </button>
      <button v-for="metric in overview" :key="metric.label" class="kpi" type="button" :title="metric.source" @click="emit('move',metric.area)">
        <span><i v-if="metric.icon"><DeskIcon :name="metric.icon" /></i>{{ metric.label }}<DeskIcon name="right" /></span>
        <strong>{{ metric.value }}</strong>
        <span v-if="!metric[compare] || metric[compare]==='—'">暂无可比数据</span>
        <span v-else class="comparison">{{ compare==='previous'?'环比':'同比' }} {{ metric[compare] }}</span>
      </button>
    </div>
    <div class="paired">
      <BoardTrend :view="view" @open="emit('move','active')"/>
      <section class="desk-card service">
        <header>
          <h2>社群服务概况 <small>当前</small></h2>
          <button class="desk-link" type="button" @click="emit('move','service')">额度详情<DeskIcon name="right" /></button>
        </header>
        <div v-if="seats.total===undefined" class="amount">当前正式会员 <strong>{{ seats.used===undefined ? '暂无数据' : seats.used+' 人' }}</strong></div>
        <template v-else>
          <div class="amount">正式会员名额 <strong>{{ seats.used ?? '—' }} / {{ seats.total }}</strong></div>
          <div class="track"><div :style="{width:seats.percent+'%'}" /></div>
        </template>
        <div class="remaining">
          <template v-if="seats.over>0">已超额 <b>{{ seats.over }}</b> 人</template>
          <template v-else-if="seats.remaining!==undefined">还可新增 <b>{{ seats.remaining }}</b> 名正式会员</template>
          <template v-else-if="seats.status==='保留期'">服务已结束，暂不可新增正式会员</template>
          <template v-else-if="seats.status==='未订阅'">开通套餐后可查看剩余名额</template>
          <template v-else>暂无套餐名额信息</template>
        </div>
        <div class="entry">服务状态<strong>{{ seats.status ?? '—' }}</strong></div>
        <div class="entry">{{ deadline?.label ?? '服务到期日' }}<strong>{{ deadline?.value ?? seats.end ?? '暂无' }}</strong></div>
        <button class="desk-link renewal" type="button" @click="emit('navigate','service')">查看套餐及续费<DeskIcon name="right" /></button>
      </section>
    </div>
    <BoardTasks :tasks="view.tasks" @task="emit('task',$event)" @more="emit('navigate','ops')" />
    <button v-for="n in seats.notices" :key="n.label" type="button" class="desk-link notice" @click="emit('move','service')">{{ n.label }}&emsp;查看订阅<DeskIcon name="right" /></button>
  </div>
</template>

<style scoped>
.summary { display:grid; gap:18px; font-size:16px; font-variant-numeric:tabular-nums; }
.metrics { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); padding:15px 0 18px; min-height:140px; }
.kpi { display:flex; flex-direction:column; gap:5px; text-align:left; border:none; background:none; padding:0 clamp(12px,1.5vw,24px); position:relative; color:var(--ink); min-width:0; }
.kpi + .kpi::before { content:''; position:absolute; top:5px; bottom:3px; left:0; width:1px; background:#d7e2df; }
.kpi strong { font:700 clamp(23px,2.4vw,38px)/1.25 'Segoe UI',sans-serif; overflow-wrap:anywhere; max-width:100%; }
.kpi span:first-child { display:flex; align-items:center; width:100%; font-weight:500; }
.kpi i { display:grid; place-content:center; width:29px; height:29px; background:#e5f6ee; border-radius:50%; margin:0 8px 0 -5px; color:var(--pine); font-size:15px; }
.kpi span>.desk-icon { margin-left:auto; color:var(--secondary); font-size:13px; }
.kpi span:last-child { font-size:14px; color:var(--secondary); }
.kpi span.comparison { font-size:15px; color:#007344; font-weight:500; }
.kpi:hover { background:#eff8f5; }
small { font-size:14px; padding:2px 9px; background:#e1f5ed; color:var(--pine); font-weight:500; margin-left:11px; border-radius:5px; vertical-align:2px; }
.kpi small { font-size:13px; padding:2px 7px; }
.paired { display:grid; grid-template-columns:minmax(0,1.78fr) minmax(330px,1fr); gap:18px; }
header,.entry,.amount { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
h2 { font-size:19px; line-height:1.35; font-weight:700; margin:0; }
.service { min-height:302px; display:flex; flex-direction:column; padding:20px 23px 22px; }
.entry,.amount { color:var(--secondary); overflow-wrap:anywhere; }
.amount { margin-top:23px; }
.amount strong { font:700 24px/1.25 'Segoe UI',sans-serif; color:var(--ink); }
.track { background:#e8efed; height:10px; border-radius:6px; margin:12px 0; }
.track div { height:100%; background:var(--pine); border-radius:6px; }
.remaining { padding-bottom:14px; border-bottom:1px solid var(--edge); font-weight:500; }
.remaining b { color:#ce5a08; font-size:18px; }
.entry { margin-top:11px; }
.entry strong { color:var(--ink); }
.renewal { margin:auto 0 0 auto; padding-top:10px; }
.notice { color:#8d531e; }
@media(max-width:1240px) {
  .summary,.kpi span.comparison { font-size:14px; }
  h2 { font-size:17px; }
  small,.kpi small { margin-left:5px; font-size:12px; padding:2px 5px; }
  .service { padding:18px 16px; }
  .paired { grid-template-columns:minmax(0,1fr) 310px; }
  .desk-link { font-size:14px; }
  .kpi { padding-inline:12px; }
  .kpi i { width:24px; height:24px; font-size:13px; margin:0 5px 0 0; }
  .kpi span:first-child { flex-wrap:wrap; }
  .metrics { min-height:auto; }
}
@media(max-width:1050px) {
  .paired { grid-template-columns:minmax(0,1fr) 290px; }
  .kpi i { display:none; }
}
@media(max-width:760px) {
  .summary,.paired { gap:12px; }
  .paired { grid-template-columns:1fr; }
  .metrics { grid-auto-flow:row; grid-template-columns:repeat(6,minmax(0,1fr)); gap:18px 0; padding:16px 0; }
  .kpi { grid-column:span 2; padding-inline:10px; }
  .kpi:nth-child(-n+2) { grid-column:span 3; }
  .kpi:nth-child(3)::before { display:none; }
  .kpi span:last-child { font-size:12px; }
  .kpi strong { font-size:21px; }
  .service { min-height:260px; }
}
@media(max-width:360px) {
  .kpi { font-size:13px; padding-inline:6px; }
  .kpi .desk-icon { display:none; }
}
</style>
