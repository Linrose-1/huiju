<script setup lang="ts">
import { ref } from 'vue'
import { useWorkList, type DailyScope } from './daily-work'
import DailyTable from './DailyTable.vue'
import DailyExport from './DailyExport.vue'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<{scope:DailyScope;section:'fees.follow'|'fees.ledger'}>()
const emit=defineEmits<{denied:[status:number];review:[id:string]}>()
const query={section:props.section}
const list=useWorkList(props.scope,6,status=>emit('denied',status))
const ledger=props.section==='fees.ledger'
const review=!ledger && props.scope.permissions.includes('fees.review')
const download=ledger && props.scope.permissions.includes('fees.export')
const stale=ref(false)
function refresh(first=false) {
  stale.value=false
  return list.load(query,first?1:list.page.value)
}
defineExpose({refresh})
void refresh()
</script>
<template>
  <DailyTable :list="list" unit="条" empty="暂无收费申请">
    <template #tools>
      <h3>{{ledger?'历次收费申请':'当前收费申请'}}</h3>
      <DailyExport v-if="download && list.data.value?.items.length" :query="query" :scope="scope" title="会费明细"
        :columns="list.data.value.columns" @denied="emit('denied',$event)" @stale="stale=true" />
      <small v-else>按申请时间排序 · 最新在前</small>
    </template>
    <table class="fee-list">
      <thead><tr>
        <th>申请人</th><th>用户编号</th><th>申请时间</th><th>申请状态</th>
        <th v-if="ledger">申请金额（元）</th><th v-else-if="review">操作</th>
      </tr></thead>
      <tbody>
        <tr v-for="row in list.data.value?.items" :key="row.id">
          <td><b>{{row.cells[1]}}</b></td><td>{{row.cells[0]}}</td><td>{{row.cells[2]?.slice(0,16)}}</td>
          <td><span class="daily-status" :class="{muted:row.cells[3]==='未通过',pending:row.cells[3]==='待核对'}">{{row.cells[3]}}</span></td>
          <td v-if="ledger" class="amount">{{row.cells[4]}}</td>
          <td v-else-if="review">
            <button v-if="row.cells[3]==='待核对'" class="desk-link" @click="emit('review',row.id)">去核对<DeskIcon name="right"/></button>
            <span v-else>—</span>
          </td>
        </tr>
      </tbody>
    </table>
  </DailyTable>
  <p v-if="stale" class="daily-failure" role="alert">记录有变化，请刷新明细后重新导出。<button class="desk-link" @click="refresh(true)">刷新</button></p>
  <p class="daily-help"><DeskIcon name="info"/>{{ledger?'申请金额不代表实际到账。重新申请后，历次记录仍在此保留。':'仅显示当前收费申请的进度，金额及历次申请另按权限查看。'}}</p>
</template>
<style scoped>
.fee-list {min-width:760px}
.fee-list th:nth-child(3) {width:24%}
.fee-list .amount {font-weight:600; font-variant-numeric:tabular-nums}
</style>
