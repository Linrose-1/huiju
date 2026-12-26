<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { OfficeTypes } from '../../services/office'
import { trendPoints } from './chair-summary'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<{view:OfficeTypes['BoardResult']; ops?:boolean}>()
const emit=defineEmits<{open:[]}>()
const gradient=useId()
const trend=computed(()=>trendPoints(props.view.charts.find(c=>c.label==='活跃会员')?.points??[],7))
const point=ref<number>()
const focus=computed(()=>point.value===undefined ? undefined : trend.value.line[point.value])
function hover(event:globalThis.PointerEvent) {
  const box=(event.currentTarget as globalThis.HTMLElement).getBoundingClientRect()
  point.value=Math.round((event.clientX-box.left)/box.width*(trend.value.line.length-1))
}
function step(delta:number) {
  point.value=Math.max(0,Math.min(trend.value.line.length-1,(point.value??0)+delta))
}
</script>

<template>
  <section class="desk-card trend" :class="{ops}">
    <header>
      <h2>每日活跃人数</h2>
      <button type="button" class="desk-link" @click="emit('open')">{{ ops?'活跃分析':'查看活跃分析' }}<DeskIcon name="right" /></button>
    </header>
    <div v-if="trend.line.length" class="chart"
      role="slider" tabindex="0" :aria-label="view.range+' 每日活跃人数'"
      aria-valuemin="1" :aria-valuemax="trend.line.length" :aria-valuenow="(point??0)+1"
      :aria-valuetext="(focus??trend.line[0])?.label+' '+(focus??trend.line[0])?.value+' 人'"
      @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)"
      @keydown.home.prevent="point=0" @keydown.end.prevent="point=trend.line.length-1"
      @focus="point=0" @blur="point=undefined" @pointermove="hover" @pointerleave="point=undefined">
      <div v-for="(level,i) in trend.levels" :key="level" class="line" :style="{top:i*25+'%'}"><span>{{ level }}</span></div>
      <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient :id="gradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#3bb58c" stop-opacity=".18"/>
            <stop offset="1" stop-color="#3bb58c" stop-opacity=".06"/>
          </linearGradient>
        </defs>
        <polygon v-if="trend.line.length>1" :points="'0,160 '+trend.coords+' 600,160'" :fill="'url(#'+gradient+')'" />
        <polyline :points="trend.coords" fill="none" stroke="#087651" stroke-width="2.7" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      </svg>
      <template v-for="p in trend.line.filter(p=>p.tick)" :key="p.label">
        <span class="point" :style="{left:p.x/6+'%',top:p.y/1.6+'%'}" />
        <span class="date" :style="{left:p.x/6+'%'}">{{ p.date }}</span>
        <span v-if="trend.line.length===1" class="single-day" :style="{top:p.y>80?'26%':'64%'}">
          {{ p.date }} 活跃 {{ p.value }} 人
          <span>本期仅有 1 天的统计</span>
        </span>
      </template>
      <template v-if="trend.line.length>1 && focus">
        <span class="point hovered" :style="{left:focus.x/6+'%',top:focus.y/1.6+'%'}" />
        <span class="tooltip" :style="{left:'clamp(90px, '+focus.x/6+'%, 100% - 90px)',top:focus.y/1.6+'%'}">{{ focus.label }}&emsp;{{ focus.value }} 人</span>
      </template>
    </div>
    <p v-else class="no-trend">本期暂无活跃记录</p>
    <slot />
  </section>
</template>

<style scoped>
.trend { display:flex; flex-direction:column; min-height:302px; padding:20px 23px 24px; }
header { display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; }
h2 { font-size:19px; line-height:1.35; margin:0; font-weight:700; }
.chart { position:relative; flex:1; min-height:142px; margin:32px 22px 33px 38px; color:#516574; font:14px Arial,sans-serif; cursor:crosshair; }
.chart:focus-visible { outline:2px solid var(--pine); outline-offset:5px; }
.chart svg { position:absolute; inset:0; height:100%; width:100%; overflow:visible; }
.line { position:absolute; left:0; right:0; border-top:1px dashed #d9e3e6; }
.line:nth-child(5) { border-top-style:solid; }
.line span,.date,.point,.tooltip { position:absolute; pointer-events:none; }
.line span { right:calc(100% + 10px); transform:translateY(-50%); }
.date { top:calc(100% + 11px); transform:translateX(-50%); }
.point { width:10px; height:10px; border:2px solid #087651; background:white; border-radius:50%; transform:translate(-50%,-50%); }
.ops .point { width:11px; height:11px; }
.point.hovered { background:#087651; box-shadow:0 0 0 4px #0d89502b; }
.tooltip { transform:translate(-50%,-128%); border-radius:5px; background:#124736; color:white; padding:7px 10px; white-space:nowrap; }
.single-day { position:absolute; left:50%; transform:translate(-50%,-50%); white-space:nowrap; text-align:center; font:600 16px/1.5 'Microsoft YaHei',sans-serif; color:var(--pine); pointer-events:none; }
.single-day span { display:block; font-size:13px; color:var(--secondary); font-weight:400; }
.no-trend { margin:auto; color:var(--secondary); }
@media(max-width:1240px) {
  .trend { padding:18px 16px; }
  h2 { font-size:17px; }
  .chart { margin:30px 18px 34px 32px; font-size:13px; }
  .desk-link { font-size:14px; }
}
@media(max-width:760px) {
  .trend { min-height:252px; }
}
@media(max-width:465px) {
  .chart { font-size:11px; margin:26px 12px 28px 26px; }
}
@media(max-width:345px) {
  .chart { font-size:10px; margin-inline:22px 10px; }
}
</style>
