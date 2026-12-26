<script setup lang="ts">
import { computed } from 'vue'
import type { OfficeTypes } from '../../services/office'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<{tasks:OfficeTypes['BoardTask'][]; permissions?:string[]}>()
const emit=defineEmits<{task:[key:string];more:[]}>()
const definitions=[
  {key:'members.join', label:'普通入群申请', icon:'join', action:'去审核'},
  {key:'members.free', label:'免费在册申请', icon:'gift', action:'去审核'},
  {key:'fees.review', label:'缴费凭证核对', icon:'coins', action:'去核对'},
  {key:'activity.list', label:'24 小时内开始', icon:'schedule', action:'看场次'},
  {key:'circle.review', label:'商友圈内容', icon:'circle', action:'去核查'},
] as const
const queue=computed(()=>definitions.flatMap((t,i)=>{
  if (props.permissions) {
    if (!props.permissions.includes('board.tasks') || !props.permissions.includes(t.key)) return []
  } else if (i>=3) return []
  const count=props.tasks.find(row=>row.key===t.key)?.count
  // Content is checked after publication and does not have a pending count.
  return count===undefined && t.key!=='circle.review' ? [] : [{...t,count}]
}))
</script>

<template>
  <section v-if="queue.length" class="desk-card tasks" :class="{ops:permissions}">
    <header>
      <h2>{{ permissions?'工作待办':'待处理事项' }}<small>当前</small></h2>
      <button class="desk-link" type="button" @click="emit('more')">
        {{ permissions?'查看全部待办':'进入运营看板' }}<DeskIcon name="right" />
      </button>
    </header>
    <div class="task-grid">
      <button v-for="item in queue" :key="item.key" type="button" @click="emit('task',item.key)">
        <span class="task-title"><DeskIcon :name="item.icon" />{{ item.label }}</span>
        <span class="quantity">
          <template v-if="item.key==='circle.review'">已发布</template>
          <template v-else><strong>{{ item.count }}</strong>{{ item.key==='activity.list'?'场':'件' }}</template>
          <span class="desk-link">{{ item.action }}<DeskIcon name="right" /></span>
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.tasks { padding:17px 22px 23px; min-height:176px; font-size:16px; }
.tasks.ops { min-height:171px; padding-bottom:20px; }
header { display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; padding-bottom:13px; border-bottom:1px solid var(--edge); }
h2 { margin:0; font-size:19px; font-weight:700; line-height:1.35; }
small { display:inline-block; margin-left:16px; padding:3px 9px; font-size:14px; font-weight:500; background:#e1f5ed; color:var(--pine); border-radius:5px; vertical-align:2px; }
.task-grid { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); margin-top:19px; }
.task-grid button { border:0; padding:0 19px; text-align:left; background:none; color:var(--ink); display:flex; flex-direction:column; justify-content:space-between; gap:11px; }
.task-grid button + button { border-left:1px solid #d7e2df; }
.task-grid button:first-child { padding-left:0; }
.task-grid button:last-child { padding-right:0; }
.task-grid button:hover { background:#eff8f5; }
.task-title,.quantity { display:flex; align-items:center; gap:10px; width:100%; }
.task-title { font-weight:500; }
.task-title .desk-icon { font-size:18px; }
.ops .task-title .desk-icon { color:var(--pine); }
.quantity { min-height:39px; color:var(--secondary); gap:8px; flex-wrap:wrap; }
.quantity strong { font:700 32px/1.2 'Segoe UI',sans-serif; color:var(--ink); overflow-wrap:anywhere; max-width:100%; }
.quantity .desk-link { margin-left:auto; font-size:16px; }
@media(max-width:1280px) {
  .tasks { padding-inline:16px; font-size:14px; }
  .task-grid button { padding-inline:12px; }
  .task-title { gap:6px; }
  .quantity .desk-link,.desk-link { font-size:14px; }
  h2 { font-size:17px; }
  .quantity strong { font-size:27px; }
}
@media(max-width:1120px) {
  .ops .task-grid { grid-auto-flow:row; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:16px; }
  .ops .task-grid button { padding:0; border:0; }
}
@media(max-width:760px) {
  .tasks { min-height:auto; padding:14px; }
  .task-grid,.ops .task-grid { grid-auto-flow:row; grid-template-columns:1fr; margin-top:4px; gap:0; }
  .task-grid button,.ops .task-grid button { border:none; padding:8px 0; flex-direction:row; align-items:center; flex-wrap:wrap; gap:5px; }
  .task-grid button + button,.ops .task-grid button + button { border-top:1px solid var(--edge); }
  .task-title { flex:1 0 130px; }
  .quantity { flex:1 0 125px; min-height:30px; gap:4px; }
  .quantity strong { font-size:21px; }
  small { margin-left:8px; font-size:12px; }
}
</style>
