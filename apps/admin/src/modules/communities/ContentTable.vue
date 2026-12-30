<script setup lang="ts">
import { computed, ref } from 'vue'
import DeskIcon from './DeskIcon.vue'
import DailyTable from './DailyTable.vue'
import ModerationDialog from './ModerationDialog.vue'
import { moderationFor, timeSpan, useWorkList, type DailyRow, type DailyScope, type Moderation, type WorkQuery } from './daily-work'

const props=defineProps<{scope:DailyScope; section:WorkQuery['section']; upcoming:boolean}>()
const emit=defineEmits<{open:[id:string]; denied:[status:number]; filter:[value:boolean]}>()
const posts=props.section.startsWith('circle.')
const checking=props.section==='circle.review', enforcing=props.section==='circle.moderate'
const kind=posts?'帖子':props.section==='reviews'?'点评':'评论'
const activity=!posts && props.section!=='reviews' && props.section!=='activity.feedback'
const details=props.section==='activity.list'
const rosterOnly=!details && props.scope.permissions.includes('activity.roster')
const list=useWorkList(props.scope,6,status=>emit('denied',status))
const reading=ref<DailyRow>(), notice=ref(''), decision=ref<Moderation>()
const action=computed(()=>reading.value && moderationFor(reading.value,props.section,props.scope.permissions))
const heading=posts?(checking?'展示中的帖子':enforcing?'下架与恢复':'本社群帖子'):'本社群全部活动的'+kind
const hint=computed(()=>{
  if (activity) {
    if (props.upcoming) return '仅显示未来 24 小时内开始的已发布场次。'
    if (rosterOnly) return '你可以查看场次的报名与到场名单。'
    return '统计不含草稿，包含已下架的场次。'+(props.scope.permissions.includes('activity.roster')?'进入详情可查看报名和到场记录。':'')
  }
  if (props.scope.readOnly) return '保留期内可查阅历史内容，重新开通后可继续处理。'
  if (checking) return '核查已经发布的内容，无需逐条审批。'+(props.scope.permissions.includes('circle.moderate')?'':'当前账号没有帖子处置权限。')
  if (enforcing) return '先查看原文，再填写下架或恢复原因。'
  if (posts) return '总数包含已下架的帖子。'+(props.scope.permissions.includes('circle.review')?'进入「内容核查」只看展示中的内容。':'')
  return '核实内容后可填写原因并隐藏，隐藏后将从当前列表移除。'
})
const restore=computed(()=>action.value?.action==='restorePost')
const readTip=computed(()=>{
  if (props.scope.readOnly) return '社群处于保留期，仅可查看内容。'
  if (!posts) return '隐藏后，该条'+kind+'将不再展示。社群后台不提供恢复操作。'
  if (!action.value) return '当前账号仅可查看内容。'
  if (restore.value) return '恢复后按原有可见范围展示。'
  return '下架后成员无法查看此帖。可从「违规处置」恢复。'
})
function filter(value:boolean) {
  if (value===props.upcoming) return
  emit('filter',value)
  void list.load({section:props.section,upcoming:value},1)
}
function refresh(first=false) {
  reading.value=decision.value=undefined
  return list.load({section:props.section,...activity?{upcoming:props.upcoming}:{}},first?1:list.page.value)
}
function update(message='') {
  notice.value=message
  list.reset()
  void refresh()
}
defineExpose({refresh})
void refresh()
</script>
<template>
  <el-alert v-if="notice" :title="notice" type="success" show-icon @close="notice=''"/>
  <DailyTable :list="list" :unit="activity?'场':posts?'篇':'条'" :empty="activity?(upcoming?'未来 24 小时内没有开始的活动':'还没有已发布的活动'):'当前没有可查看的'+kind">
    <template #tools>
      <template v-if="activity">
        <div class="daily-switch" role="group" aria-label="活动时间">
          <button :aria-pressed="!upcoming" @click="filter(false)">全部场次</button>
          <button :aria-pressed="upcoming" @click="filter(true)">24 小时内开始</button>
        </div>
        <small>按开始时间从晚到早排列</small>
      </template>
      <template v-else>
        <h3>{{heading}}</h3><small>{{posts?'按发布时间排序 · 最新在前':'仅显示未隐藏的内容'}}</small>
      </template>
    </template>
    <table v-if="activity" class="activity-list">
      <thead><tr>
        <th>活动名称</th><th>{{details?'活动时间':'开始时间'}}</th><th v-if="details">地点</th><th>展示状态</th><th>操作</th>
      </tr></thead>
      <tbody>
        <tr v-for="row in list.data.value?.items" :key="row.id" class="clickable" @click="emit('open',row.id)">
          <td><b>{{row.cells[0]}}</b></td>
          <td><time>{{timeSpan(row)}}</time></td>
          <td v-if="details">{{row.cells[4]}}</td>
          <td><span class="daily-status" :class="{muted:row.cells[2]==='已下架'}">{{row.cells[2]}}</span></td>
          <td><button class="desk-link" @click.stop="emit('open',row.id)">{{rosterOnly?'查看名单':'查看详情'}}<DeskIcon name="right"/></button></td>
        </tr>
      </tbody>
    </table>
    <table v-else class="content-list">
      <thead><tr>
        <th>{{posts?'帖子标题':'所属活动'}}</th><th>{{posts?'正文摘要':kind+'内容'}}</th>
        <th v-if="posts">展示状态</th><th>操作</th>
      </tr></thead>
      <tbody>
        <tr v-for="row in list.data.value?.items" :key="row.id" class="clickable" @click="reading=row">
          <td><b class="summary">{{row.cells[0]}}</b></td>
          <td><span class="summary">{{row.cells[1]}}</span></td>
          <td v-if="posts"><span class="daily-status" :class="{muted:row.cells[2]==='已下架'}">{{row.cells[2]}}</span></td>
          <td><button class="desk-link" @click.stop="reading=row">{{posts?(enforcing && !scope.readOnly?'查看处置':'查看全文'):'查看内容'}}<DeskIcon name="right"/></button></td>
        </tr>
      </tbody>
    </table>
  </DailyTable>
  <p class="daily-help"><DeskIcon name="info"/>{{hint}}</p>
  <el-drawer v-if="reading" :model-value="true" :title="kind+'详情'" size="min(532px,96vw)"
    :close-on-click-modal="!decision" :close-on-press-escape="!decision" @close="reading=undefined">
    <div class="daily-dialog">
      <span class="secondary">{{posts?'商友圈 · '+scope.name:'所属活动'}}</span>
      <span v-if="posts" class="daily-status post-state" :class="{muted:reading.cells[2]==='已下架'}">{{reading.cells[2]}}</span>
      <h2>{{reading.cells[0]}}</h2>
      <h3>{{kind}}原文</h3>
      <p class="original">{{reading.cells[1]}}</p>
      <p class="daily-help"><DeskIcon name="info"/>{{readTip}}</p>
    </div>
    <template #footer>
      <el-button size="large" @click="reading=undefined">关闭</el-button>
      <el-button
        v-if="action"
        :disabled="scope.readOnly"
        size="large"
        :type="restore?'primary':'danger'"
        @click="decision=action"
      >
        {{posts?(restore?'恢复帖子':'下架帖子'):'隐藏'+kind}}
      </el-button>
    </template>
  </el-drawer>
  <ModerationDialog v-if="decision" :target="decision" :scope="scope" @close="decision=undefined"
    @done="update" @refresh="update()" @denied="emit('denied',$event)"/>
</template>
<style scoped>
.activity-list {min-width:810px}
.activity-list th:first-child,.content-list th:first-child {width:29%}
.activity-list th:nth-child(2) {width:26%}
.activity-list th:nth-last-child(2),.content-list th:nth-child(3):not(:last-child) {width:125px}
.activity-list th:last-child,.content-list th:last-child {width:136px}
.content-list {min-width:720px}
.summary {display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden}
.original {white-space:pre-wrap;line-height:1.85;user-select:text}
.post-state {float:right}
.daily-dialog h2 {padding-bottom:20px;border-bottom:1px solid var(--edge)}
</style>
