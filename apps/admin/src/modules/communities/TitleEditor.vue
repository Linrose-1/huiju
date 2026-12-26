<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { officeApi } from '../../services/office'
import { useTitlePages, type Person } from './title-tools'
import TitleChoices from './TitleChoices.vue'
import DeskIcon from './DeskIcon.vue'
import './title-desk.css'

// The member drawer provides a member ID. The assignment table already holds
// versioned snapshots and must not replace them before the final confirmation.
const props=defineProps<{
  group:string; token:string; actor:string; name?:string; memberId?:string; members?:Person[]; version?:number
}>()
const emit=defineEmits<{cancel:[];saved:[];denied:[status:number];busy:[value:boolean]}>()
const client=officeApi(props.token)
const saving=ref(false)
const {data,busy,error,load}=useTitlePages(async ()=>{
  const [roster,catalog]=await Promise.all([
    props.memberId ? client.titleRoster(props.group,0,1,props.memberId) : {items:props.members??[],version:props.version},
    client.titleCatalog(props.group,0,100),
  ])
  const missing=!roster.items.length || (props.memberId && roster.items[0]?.memberId!==props.memberId)
  const stale=missing || roster.version!==catalog.settings.version
  return {...catalog,stale,people:roster.items}
},status=>emit('denied',status))
onMounted(()=>load())
</script>

<template>
  <section class="td-editor">
    <div class="td-editor-head">
      <h2>{{ members && members.length>1?'批量设置职务':'设置职务' }}</h2>
      <button type="button" class="desk-link" :disabled="saving" aria-label="关闭职务设置" @click="emit('cancel')"><DeskIcon name="close" /></button>
    </div>
    <div v-if="busy" class="td-empty" role="status">正在加载职务…</div>
    <div v-else-if="error" class="td-error" role="alert">{{ error }} <button class="desk-link" @click="load()">重试</button></div>
    <div v-else-if="data?.stale" class="td-error" role="alert">
      会员资格或职务目录已更新，请返回刷新后重试。<button class="desk-link" @click="emit('cancel')">返回</button>
    </div>
    <TitleChoices v-else-if="data" :people="data.people" :catalog="data" :name="name || '本社群'"
      :token="token" :actor="actor" :group="group" @saved="emit('saved')" @cancel="emit('cancel')"
      @denied="emit('denied',$event)" @busy="saving=$event;emit('busy',$event)" />
  </section>
</template>

<style scoped>
.td-editor {height:100%;min-height:0;display:flex;flex-direction:column;background:white;color:var(--ink);font-size:16px}
.td-editor-head {display:flex;align-items:center;justify-content:space-between;min-height:68px;padding:14px 26px;border-bottom:1px solid var(--edge)}
.td-editor-head .desk-link {font-size:22px;padding:4px;color:var(--secondary)}
.td-editor h2 {font-size:22px;margin:0}
</style>
