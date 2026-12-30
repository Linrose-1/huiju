<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import ActivityDetail from './ActivityDetail.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import ContentTable from './ContentTable.vue'
import DeskIcon from './DeskIcon.vue'
import FeeList from './FeeList.vue'
import FeeSettings from './FeeSettings.vue'
import MemberDesk from './MemberDesk.vue'
import { dailyTabs, useWorkList, type DailyScope, type DailyArea, type WorkQuery } from './daily-work'
import { feeText } from './fee-form'
import './daily.css'

const props=defineProps<{scope:DailyScope; area:DailyArea; initial?:string}>()
const emit=defineEmits<{denied:[status:number]; back:[]; context:[key:DailyArea|'members']}>()
const denied=(status:number)=>emit('denied',status)
const can=(key:string)=>props.scope.permissions.includes(key)
const areaName={activity:'活动管理',circle:'商友圈管理',fees:'会费管理'}[props.area]
const tabs=dailyTabs(props.area,props.scope.permissions)
const section=ref(tabs.find(t=>t.section===props.initial)?.section??tabs[0]?.section)
const upcoming=ref(props.initial==='activity.list')
const activity=ref(''),memberView=ref(false),target=ref<string>(),pending=ref<number>()
const content=ref<InstanceType<typeof ContentTable>>(), bills=ref<InstanceType<typeof FeeList>>()
const review=ref<InstanceType<typeof AdmissionPanel>>()
const summary=useWorkList(props.scope,1,denied)
const key={activity:'activity.stats',circle:'circle.stats',fees:'fees.settings'}[props.area] as WorkQuery['section']
const settings=props.area==='fees'
const count=computed(()=>summary.data.value?.items[0]?.cells[0]??'—')
const summaryText=computed(()=>{
  const page=summary.data.value
  if (!page) return ''
  if (settings) return feeText(page)
  return props.area==='activity'?'场活动':'篇帖子'
})
const notice=ref('')
function loadSummary() {
  if (!can(key)) return
  return summary.load({section:key},1)
}
function loadSettings(saved=false) {
  summary.reset()
  notice.value=saved?'会费与收款设置已更新。':''
  void loadSummary()
}
function refresh() {
  if (section.value==='fees.settings') return loadSettings()
  void loadSummary()
  void content.value?.refresh(true)
  void bills.value?.refresh(true)
  review.value?.refresh()
}
function choose(value:WorkQuery['section'],id?:string) {
  if (section.value===value || !tabs.some(t=>t.section===value)) return
  section.value=value
  target.value=id
  notice.value=''
  if (value==='fees.settings') loadSettings()
}
function openMember(id?:string) {
  target.value=id
  memberView.value=true
  emit('context','members')
  globalThis.window.scrollTo({top:0})
}
function backToFees() {
  if (!memberView.value) return
  target.value=undefined
  memberView.value=false
  emit('context','fees')
  void loadSummary()
  globalThis.window.scrollTo({top:0})
}
let scroll=0
const changed=ref(false)
function openActivity(id:string) {
  scroll=globalThis.window.scrollY
  activity.value=id
  globalThis.window.scrollTo({top:0})
}
async function closeActivity() {
  activity.value=''
  if (changed.value) { changed.value=false; await content.value?.refresh() }
  await nextTick()
  globalThis.window.scrollTo({top:scroll})
}
defineExpose({backToFees})
void loadSummary()
</script>
<template>
  <MemberDesk v-if="memberView" v-bind="scope" initial="fees.review" :initial-target="target" return-label="返回会费管理"
    @back="backToFees" @denied="denied"/>
  <section v-else class="daily-desk">
    <ActivityDetail v-if="activity && section" :scope="scope" :activity="activity" :section="section"
      @back="closeActivity" @denied="denied" @changed="changed=true"/>
    <div v-show="!activity">
      <header class="daily-head">
        <h1>{{areaName}}</h1>
        <span v-if="can(key)" class="daily-summary">
          <button v-if="summary.error.value" class="desk-link" @click="loadSummary">加载失败，重试</button>
          <template v-else-if="summaryText"><b v-if="!settings">{{count}}</b>{{summaryText}}</template>
          <template v-else>正在加载…</template>
        </span>
        <button v-if="initial" class="desk-link" @click="emit('back')">‹ 返回看板并刷新</button>
        <button class="daily-button refresh" :disabled="summary.busy.value" @click="refresh"><DeskIcon name="refresh"/>刷新</button>
      </header>
      <nav v-if="tabs.length" class="desk-tabs" :aria-label="areaName">
        <button v-for="item in tabs" :key="item.section" :class="{chosen:section===item.section}" :aria-pressed="section===item.section"
          @click="choose(item.section)">
          {{item.label}}<span v-if="item.section==='fees.review' && pending!=null" class="count">{{pending}}</span>
        </button>
      </nav>
      <div v-if="!section" class="desk-card daily-stat">
        <h3>{{area==='activity'?'非草稿场次':'帖子总数'}}</h3>
        <strong>{{count}} {{summaryText}}</strong>
        <p>包含已下架记录。当前仅可查看统计。</p>
      </div>
      <ContentTable v-else-if="!settings" :key="section" ref="content" :scope="scope" :section="section"
        :upcoming="upcoming" @open="openActivity" @filter="upcoming=$event" @denied="denied" />
      <template v-else>
        <AdmissionPanel
          v-if="can('fees.review')"
          ref="review"
          :read-only="scope.readOnly"
          :group="scope.group"
          :name="scope.name"
          :token="scope.token"
          :actor="scope.actor"
          :permissions="['fees.review']"
          fees
          :visible="section==='fees.review'"
          :has-members="false"
          initial="fees.review"
          :target="target"
          @total="pending=$event"
          @view-member="openMember"
          @denied="denied"
        />
        <FeeList v-if="section==='fees.follow' || section==='fees.ledger'" :key="section" ref="bills" :scope="scope"
          :section="section" @review="choose('fees.review',$event)" @denied="denied" />
        <template v-if="section==='fees.settings'">
          <el-alert v-if="notice" :title="notice" type="success" show-icon @close="notice=''"/>
          <FeeSettings v-if="summary.data.value" :scope="scope" :page="summary.data.value" @denied="denied"
            @refresh="loadSettings()" @saved="loadSettings(true)" />
          <p v-else-if="summary.error.value" class="daily-failure" role="alert">{{summary.error.value}}<button class="desk-link" @click="loadSummary">重新加载</button></p>
          <p v-else class="daily-empty">正在读取会费设置…</p>
        </template>
      </template>
    </div>
  </section>
</template>
