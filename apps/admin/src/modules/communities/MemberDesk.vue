<script setup lang="ts">
import { computed,ref } from 'vue'
import AdmissionPanel from './AdmissionPanel.vue'
import DeskIcon from './DeskIcon.vue'
import MemberRoster from './MemberRoster.vue'
import WorkPanel from './WorkPanel.vue'
import { rosterSources } from './member-roster'

const props=defineProps<{readOnly?:boolean;group:string;name:string;token:string;actor:string;permissions:string[];initial?:string;initialTarget?:string;returnLabel?:string}>()
const emit=defineEmits<{denied:[status:number];back:[]}>()
const scope=computed(()=>({readOnly:props.readOnly,group:props.group,token:props.token,actor:props.actor,name:props.name,permissions:props.permissions}))
const stats=['members.stats','members.active','members.rank','members.links','members.actions']
const can=(key:string)=>props.permissions.includes(key)
const hasRoster=rosterSources(props.permissions).length>0
const reviewKeys=['members.join','members.free','fees.review'].filter(can)
const sections=[
  {key:'list',label:'会员名单',show:hasRoster},
  {key:'review',label:'入群与在册审核',show:reviewKeys.length>0},
  {key:'stats',label:'会员统计与人脉',show:stats.some(can)},
].filter(t=>t.show)
const statsAccess=[...stats,'members.export'].filter(can)
const tab=ref(reviewKeys.includes(props.initial??'')?'review':sections[0]?.key)
const review=ref<{section?:string;target?:string}>({section:props.initial,target:props.initialTarget})
const total=ref<number>(), admissions=ref<InstanceType<typeof AdmissionPanel>>()
const roster=ref<InstanceType<typeof MemberRoster>>(), insights=ref<InstanceType<typeof WorkPanel>>()
const visited=ref(tab.value==='list')
function choose(key:string,section?:string,target?:string) {
  if (!sections.some(t=>t.key===key) || tab.value===key) return
  if (key==='review') review.value={section,target}
  if (key==='list') {
    if (visited.value) void roster.value?.reload()
    visited.value=true
  }
  tab.value=key
}
function refresh() {
  admissions.value?.refresh()
  if (tab.value==='list') void roster.value?.reload(true)
  if (tab.value==='stats') void insights.value?.refresh()
}
</script>
<template>
  <section class="members-desk">
    <header>
      <h1>会员管理</h1>
      <button v-if="initial" class="desk-link" type="button" @click="emit('back')">‹ {{ returnLabel || '返回看板并刷新' }}</button>
      <button type="button" class="refresh" @click="refresh"><DeskIcon name="refresh"/>刷新</button>
    </header>
    <nav class="desk-tabs" aria-label="会员管理">
      <button v-for="t in sections" :key="t.key" type="button" :class="{chosen:tab===t.key}" :aria-pressed="tab===t.key" @click="choose(t.key)">
        {{ t.label }}<span v-if="t.key==='review' && total!=null" class="count">{{ total }}</span>
      </button>
    </nav>
    <MemberRoster v-if="visited" v-show="tab==='list'" ref="roster" v-bind="scope"
      @denied="emit('denied',$event)" @review="(section,target)=>choose('review',section,target)" />
    <AdmissionPanel v-if="reviewKeys.length" ref="admissions" v-bind="scope" :visible="tab==='review'" :has-members="hasRoster"
      :initial="review.section" :target="review.target" @total="total=$event" @members="choose('list')" @denied="emit('denied',$event)"/>
    <section v-if="tab==='stats'" class="desk-card member-topics">
      <WorkPanel
        ref="insights"
        :read-only="readOnly"
        :group="group"
        :token="token"
        area="会员"
        initial="first"
        :permissions="statsAccess"
        @denied="emit('denied',$event)"
      />
    </section>
  </section>
</template>
<style scoped>
.members-desk>header { display:flex; align-items:center; gap:16px; flex-wrap:wrap; margin:1px 0 20px }
.refresh { margin-left:auto; color:var(--pine); display:flex; align-items:center; gap:8px; height:42px; padding:0 18px; background:white; border:1px solid #cdded8; font:inherit; border-radius:7px }
.refresh:hover { background:var(--mint) }
.desk-tabs { margin-bottom:22px; gap:34px }
.desk-tabs button { font-size:17px; padding-bottom:14px }
.desk-tabs .chosen { color:var(--pine) }
.count { display:inline-block; min-width:22px; border-radius:12px; background:#dff2e9; color:#095e42; font:600 14px/22px Arial,sans-serif; margin-left:8px; padding-inline:5px; }
.member-topics { padding:16px 22px }
@media(max-width:700px) {
  .members-desk>header {gap:8px;margin-bottom:12px}
  .desk-tabs {gap:16px; margin-bottom:14px}
  .desk-tabs button {font-size:15px}
  .refresh {height:36px;padding-inline:10px}
  .members-desk header .desk-link {order:3; flex-basis:100%}
}
</style>
