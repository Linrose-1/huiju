<script setup lang="ts">
import { computed, ref } from 'vue'
import DailyTable from './DailyTable.vue'
import DailyExport from './DailyExport.vue'
import DeskIcon from './DeskIcon.vue'
import ModerationDialog from './ModerationDialog.vue'
import { filters, moderationFor, rosterCells, rosterFields, timeSpan, useWorkList,
  type DailyRow, type DailyScope, type Moderation, type WorkQuery } from './daily-work'

const props=defineProps<{scope:DailyScope; activity:string; section:WorkQuery['section']}>()
const emit=defineEmits<{back:[];denied:[status:number];changed:[]}>()
const can=(key:string)=>props.scope.permissions.includes(key)
const details=can('activity.list'), roster=can('activity.roster')
const denied=(status:number)=>emit('denied',status)
const info=useWorkList(props.scope,1,denied)
const list=useWorkList(props.scope,5,denied)
const event=computed(()=>info.data.value?.items.find(row=>row.id===props.activity))
const action=computed(()=>event.value && moderationFor(event.value,props.section,props.scope.permissions))
const decision=ref<Moderation>(), person=ref<DailyRow>()
const message=ref(''), warning=ref('')
const status=ref<(typeof filters)[number]['key']>('active')
const query=computed<WorkQuery>(()=>({section:'registrations',status:status.value,activity:props.activity}))
const shown=computed(()=>list.data.value?.items.map(row=>({row,...rosterCells(row)})))
const privateFields=computed(()=>person.value && list.data.value?rosterFields(list.data.value,person.value):[])
const exportLabel=computed(()=>event.value?.cells[0]+' · '+filters.find(f=>f.key===status.value)?.label)
const showMore=computed(()=>(list.data.value?.columns.length??0)>7)
function filter(value:typeof status.value) {
  if (value===status.value) return
  person.value=undefined
  status.value=value
  void list.load(query.value,1)
}
async function refresh() {
  if (info.busy.value) return
  person.value=undefined
  warning.value=''
  info.reset()
  list.reset()
  await info.load({section:props.section,activity:props.activity})
  if (roster && event.value) await list.load(query.value,1)
}
function update(text='') {
  message.value=text
  decision.value=undefined
  emit('changed')
  void refresh()
}
void refresh()
</script>

<template>
  <section class="activity-detail">
    <header class="daily-head">
      <button class="desk-link" @click="emit('back')">活动管理<DeskIcon name="right"/></button>
      <h1>{{details || !roster?'活动详情':'报名与到场'}}</h1>
      <div class="daily-buttons">
        <button class="daily-button" @click="emit('back')">← 返回活动列表</button>
        <button class="daily-button" :disabled="info.busy.value || list.busy.value" @click="refresh"><DeskIcon name="refresh"/>刷新</button>
      </div>
    </header>
    <el-alert v-if="message" :title="message" type="success" show-icon @close="message=''"/>
    <p v-if="info.busy.value" class="daily-empty" role="status">正在加载活动…</p>
    <div v-else-if="!event" class="daily-failure" role="alert">
      {{info.error.value || '找不到这场活动，请返回列表重新选择。'}}
      <button class="desk-link" @click="refresh">重新加载</button>
    </div>
    <template v-else>
      <article class="desk-card event-intro">
        <header>
          <h2>{{event.cells[0]}}</h2>
          <span class="daily-status" :class="{muted:event.cells[2]==='已下架'}">{{event.cells[2]}}</span>
          <button
            v-if="action"
            :disabled="scope.readOnly"
            class="daily-button"
            :class="{danger:action.action==='unpublish'}"
            @click="decision=action"
          >
            {{action.action==='unpublish'?'下架活动':'恢复活动'}}
          </button>
        </header>
        <div class="event-meta">
          <span><DeskIcon name="schedule"/>{{timeSpan(event)}}</span>
          <span v-if="details"><DeskIcon name="office"/>{{event.cells[4]}}</span>
        </div>
        <p v-if="details && event.cells[5] && event.cells[5]!=='—'">{{event.cells[5]}}</p>
      </article>
      <template v-if="roster">
        <DailyTable :list="list" unit="人" :empty="status==='cancelled'?'暂无已取消的报名':'暂无符合条件的报名记录'">
          <template #tools>
            <h3>报名与到场</h3>
            <div class="daily-switch" role="group" aria-label="报名状态">
              <button v-for="item in filters" :key="item.key" :aria-pressed="item.key===status" @click="filter(item.key)">{{item.label}}</button>
            </div>
            <DailyExport v-if="can('activity.export') && list.data.value?.items.length && !list.busy.value && !list.error.value"
              :scope="scope" :query="query" :title="exportLabel" :columns="list.data.value.columns" @denied="denied"
              @stale="warning='授权或字段已变化，请刷新后再导出。'"/>
          </template>
          <table class="roster-grid">
            <thead><tr>
              <th>报名人 / 用户编号</th><th>主要身份</th><th>报名状态</th><th>报名时间</th>
              <th>到场情况</th><th>到场时间</th><th v-if="showMore">操作</th>
            </tr></thead>
            <tbody><tr v-for="r in shown" :key="r.row.id" :class="{clickable:showMore}" @click="showMore && (person=r.row)">
              <td><div class="daily-person">
                <span>{{Array.from(r.name||'会')[0]}}</span><div><b>{{r.name}}</b><small>{{r.number}}</small></div>
              </div></td>
              <td>{{r.title}}</td><td>{{r.status}}</td>
              <td><time :title="r.time">{{r.time?.slice(5)}}</time></td>
              <td><span :class="r.attendance==='已到场'?'daily-status':'secondary'">{{r.attendance}}</span></td>
              <td><time :title="r.arrival">{{r.arrival.length>10 && r.arrival.slice(0,10)===event.cells[1]?.slice(0,10)?r.arrival.slice(11):r.arrival}}</time></td>
              <td v-if="showMore"><button class="desk-link" @click.stop="person=r.row">详情<DeskIcon name="right"/></button></td>
            </tr></tbody>
          </table>
        </DailyTable>
        <p v-if="warning" role="alert" class="daily-failure">{{warning}}</p>
        <p class="daily-help"><DeskIcon name="info"/>主要身份仅在名单中展示。报名电话、自定义答案和名单导出权限分别设置。</p>
      </template>
      <p v-else class="daily-help"><DeskIcon name="lock"/>当前账号未获报名名单查看权限。</p>
      <el-drawer v-if="person && showMore" :model-value="true" title="报名详情" size="min(480px,96vw)" @close="person=undefined">
        <div class="daily-dialog">
          <div class="daily-person">
            <span>{{Array.from(person.cells[1]||'会')[0]}}</span><div><b>{{person.cells[1]}}</b><small>{{person.cells[0]}}</small></div>
          </div>
          <dl>
            <dt>活动名称</dt><dd>{{event.cells[0]}}</dd>
            <dt>主要身份</dt><dd>{{person.cells[3]}}</dd>
            <dt>报名状态</dt><dd>{{rosterCells(person).status}}</dd>
            <dt>报名时间</dt><dd>{{rosterCells(person).time}}</dd>
            <dt>到场情况</dt><dd>{{person.cells[2]}} {{rosterCells(person).arrival}}</dd>
          </dl>
          <h3>报名资料</h3>
          <dl><template v-for="(field,i) in privateFields" :key="i"><dt>{{field.label}}</dt><dd>{{field.value}}</dd></template></dl>
          <p class="daily-help"><DeskIcon name="info"/>联系方式和报名答案仅限本场活动管理使用。</p>
        </div>
        <template #footer><el-button @click="person=undefined">关闭</el-button></template>
      </el-drawer>
    </template>
    <ModerationDialog v-if="decision" :target="decision" :scope="scope" @close="decision=undefined"
      @done="update" @refresh="update()" @denied="denied"/>
  </section>
</template>
<style scoped>
.activity-detail .daily-head h1 {font-size:22px}
.event-intro {padding:18px 22px;margin:0 0 20px;overflow-wrap:anywhere}
.event-intro header,.event-meta,.event-meta span {display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.event-intro h2 {font-size:23px;margin:0}
.event-intro header button {margin-left:auto}
.event-meta {margin-top:12px;gap:22px;font-size:16px}
.event-meta span {gap:8px}
.event-meta .desk-icon {width:18px;height:18px;flex-shrink:0}
.event-intro p {line-height:1.7;margin:10px 0 0;white-space:pre-wrap;color:var(--secondary);max-height:28vh;overflow:auto}
.roster-grid {min-width:846px}
.roster-grid th:first-child {width:21%}
.roster-grid th:nth-child(2) {width:16%}
.roster-grid th:nth-child(4) {width:17%}
.roster-grid th:last-child {width:112px}
.roster-grid time {white-space:nowrap}
</style>
