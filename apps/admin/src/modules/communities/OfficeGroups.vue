<script setup lang="ts">
import type { OfficeTypes } from '../../services/office'
import { officeMenu, officeRole } from './office-menu'
import DeskIcon from './DeskIcon.vue'

type Row = OfficeTypes['OfficeSummaryDto']
defineProps<{
  rows:Row[]; selected?:Row; name:string; busy:boolean; more:boolean; error:string
}>()
defineEmits<{select:[row:Row];load:[];notifications:[];logout:[]}>()
function icon(name:string) {
  if (/读书|学校|研习/.test(name)) return 'book'
  if (/创享|花艺/.test(name)) return 'leaf'
  if (/创业|俱乐部/.test(name)) return 'service'
  return 'office'
}
</script>
<template>
  <section class="picker" :class="{compact:selected}">
    <header>
      <h1>{{ selected ? '切换社群' : rows.length || busy || error ? '选择要管理的社群' : '暂无可管理的社群' }}</h1>
      <span v-if="selected && !more">{{ rows.length }} 个社群</span>
      <p v-if="!selected && rows.length">{{ name }}，你在以下 {{ more ? '' : rows.length+' 个' }}社群担任管理员。</p>
      <p v-else-if="!selected && !busy && !error">如已获得管理权限，请刷新社群列表。你也可以查看个人交接通知。</p>
    </header>
    <div class="options">
      <button v-for="row in rows" :key="row.communityId" type="button" :disabled="busy"
        :aria-current="row===selected ? 'true' : undefined" @click="$emit('select',row)">
        <i><DeskIcon :name="icon(row.name)" /></i>
        <span class="text"><b>{{ row.name }}</b>
          <small>{{ officeRole(row) }} <em v-if="row.restriction">{{ row.restriction.status }}</em><em v-else-if="!officeMenu(row).length">暂未分配权限</em></small>
        </span>
        <span class="action"><template v-if="!selected">{{ officeMenu(row).length ? '进入社群' : '查看状态' }}</template>
          <DeskIcon :name="row===selected?'check':'right'" />
        </span>
      </button>
      <p v-if="busy" role="status">正在加载社群…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <button v-if="!busy && (more || error || !rows.length)" type="button" class="load" @click="$emit('load')">{{ error?'重试':more?'加载更多社群':'刷新社群' }}</button>
      <p v-else-if="!busy && rows.length>1 && !selected" class="end">已显示全部社群</p>
    </div>
    <footer v-if="!selected">
      <button type="button" @click="$emit('notifications')"><DeskIcon name="bell" />我的交接通知</button>
      <button type="button" @click="$emit('logout')">退出登录<DeskIcon name="logout" /></button>
    </footer>
  </section>
</template>
<style scoped>
.picker { width:min(684px,100%); margin:clamp(16px,5.5vh,72px) auto; padding:36px 42px 27px; background:white; color:#10242c; border:1px solid #d7e4df; border-radius:12px; box-shadow:0 8px 30px #203a3007; }
header { border-bottom:1px solid #dfe8e5; padding-bottom:20px; }
header h1 { font-size:26px; margin:0; }
p,small,header span { color:#465868; font-size:15px; font-weight:400; margin:12px 0 0; display:block; overflow-wrap:anywhere; }
.options { max-height:55vh; overflow:auto; }
button { display:flex; align-items:center; padding:0; text-align:left; gap:10px; background:none; border:none; color:#086945; cursor:pointer; }
.options button { width:100%; padding:21px 0; gap:18px; border-bottom:1px solid #e1eae7; }
button:disabled { opacity:.65; cursor:wait; }
button:hover:not(:disabled),button[aria-current] { background:#e9f5f0; }
button:focus-visible { outline:2px solid #086945; outline-offset:-2px; }
i { display:grid; place-items:center; width:52px; height:52px; background:#edf6f2; border-radius:10px; font-size:22px; flex:none; }
.text { color:#10242c; font-size:18px; overflow-wrap:anywhere; }
small { margin-top:7px; }
em { font-size:13px; font-style:normal; padding:2px 5px; background:#edf2f1; }
.action { display:flex; align-items:center; gap:6px; margin-left:auto; white-space:nowrap; font-size:15px; }
.options .load,.end { justify-content:center; text-align:center; padding:12px 0; margin:0; font-size:14px; }
[role=alert] { color:#9a3d24; }
footer { display:flex; justify-content:space-between; padding-top:20px; font-size:15px; }
.compact { margin:0; border:0; padding:0; box-shadow:none; }
.compact header { display:flex; align-items:center; justify-content:space-between; padding:6px 10px 14px; margin-bottom:6px; }
.compact h1 { font-size:17px; }
.compact header span { margin:0; font-size:14px; }
.compact .options button { padding:12px 10px; border-radius:6px; border:none; gap:12px; }
.compact i { width:auto; background:none; height:auto; font-size:18px; }
.compact .text { font-size:16px; }
.compact small { font-size:14px; }
@media(max-width:650px) { .picker:not(.compact) { padding:20px 14px; margin:10px auto; } .options button { gap:9px; } .text { font-size:16px; } i { width:34px; height:34px; font-size:17px; } .action,small { font-size:13px; } }
</style>
