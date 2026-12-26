<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { officeApi, type OfficeTypes } from '../../services/office'
import { useOfficeDraft } from './office-draft'
import { appointmentKey, assignment, assignmentLimit, selectTitle, useOptions, useTitleSave, type Person, type TitleScope } from './title-tools'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<TitleScope & {people:Person[]; catalog:OfficeTypes['TitlePage']}>()
const emit=defineEmits<{saved:[];cancel:[];denied:[status:number];busy:[value:boolean]}>()
const single=props.people.length===1 ? props.people[0] : undefined
const ids=ref(single?.titles.map(t=>t.id)??[])
const version=props.catalog.settings.version
const {ready,warning,clear}=useOfficeDraft(props,appointmentKey(props.people,version),ids)
const {all,more,loading,failed,next}=useOptions(props,status=>emit('denied',status))
const {saving,error,uncertain,save}=useTitleSave(status=>emit('denied',status),()=>{clear();emit('saved')})
const options=computed(()=>all.value.filter(t=>t.active))
const names=computed(()=>new Map([...(single?.titles??[]), ...options.value].map(t=>[t.id,t.name])))
const confirm=ref(false)
const missing=computed(()=>ids.value.some(id=>!names.value.has(id)))
const locked=computed(()=>!ready.value || saving.value || confirm.value || uncertain.value)
watch(saving,value=>emit('busy',value),{flush:'sync'})
function change(id:string,primary=false) {
  if (locked.value) return
  ids.value=selectTitle(ids.value,id,primary)
}
async function submit() {
  if (!ready.value || saving.value || !confirm.value || missing.value || loading.value) return
  const payload=assignment(version,props.people,ids.value)
  await save(()=>officeApi(props.token).titleAssign(props.group,payload))
  confirm.value=false
}
</script>

<template>
  <div class="td-choices">
    <section v-if="single" class="td-bio">
      <span class="td-avatar">{{ Array.from(single.name)[0] }}</span>
      <div><b>{{ single.name }}</b> <span class="td-tag">正式在册</span><small>会员编号 {{ single.number }}</small></div>
    </section>
    <section v-else>
      <h3>已选 {{ people.length }} 名正式在册会员</h3>
      <div class="td-selected">{{ people.map(person=>person.name).join('、') }}</div>
    </section>
    <section>
      <div class="td-line">
        <h3>已选职务</h3>
        <button v-if="ids.length" class="desk-link" :disabled="locked" @click="ids=[]">清空职务</button>
      </div>
      <div v-for="(id,index) in ids" :key="id" class="td-line td-chosen">
        <span class="td-tag" :class="{off:index>0}">{{ index?'兼任':'主职' }}</span>
        <b>{{ names.get(id) || '未找到职务' }}</b>
        <button v-if="index" class="desk-link" :disabled="locked" @click="change(id,true)">设为主职</button>
        <button class="desk-link" :disabled="locked" @click="change(id)">移除</button>
      </div>
      <p v-if="ready && !ids.length">没有选中职务。保存后将清空现任职务。</p>
      <p v-if="missing" role="alert">{{ more?'请继续加载职务，核对草稿中的选择。':'草稿中的职务已变更，请移除未找到的职务。' }}</p>
    </section>
    <section>
      <h3>可选职务</h3>
      <div class="td-opts">
        <label v-for="item in options" :key="item.id" class="td-check" :class="{chosen:ids.includes(item.id)}">
          <input type="checkbox" :checked="ids.includes(item.id)" :disabled="locked || (ids.length>=assignmentLimit && !ids.includes(item.id))"
            @change="change(item.id)">{{ item.name }}
        </label>
      </div>
      <button v-if="more" class="desk-link" :disabled="loading || locked" @click="next">
        {{ loading?'正在加载…':failed?'重试':'加载更多职务' }}
      </button>
      <p v-else-if="!options.length">没有可分配的职务，请联系会长管理员。</p>
      <div class="td-tip">
        <DeskIcon name="info" />
        {{ single?'第一项为主职。改选主职后，原主职会保留为兼任。移除主职时，下一项递补。':'将替换每位会员原有的全部职务，保存前请核对变更名单。' }}
      </div>
    </section>
  </div>
  <div v-if="error || failed || warning" class="td-error" role="alert">{{ warning }} {{ error }} {{ failed }}</div>
  <div class="td-actions">
    <button class="td-btn" :disabled="saving" @click="emit('cancel')">取消</button>
    <button class="td-btn primary" :disabled="locked || loading || missing" @click="confirm=true">核对变更</button>
  </div>
  <el-dialog v-model="confirm" class="td-modal" modal-class="td-overlay" append-to-body :title="ids.length?'确认职务变更':'确认清空当前职务'"
    align-center width="min(536px,94vw)" :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving">
    <b>{{ name }} · {{ people.length }} 名正式在册会员</b>
    <div class="td-original">
      <div v-for="person in people" :key="person.memberId" class="td-line">
        <div><b>{{ person.name }}</b><small>{{ person.number }}</small></div>
        <small>原职务 {{ person.titles.map(t=>t.name).join('、') || '未设置' }}</small>
      </div>
    </div>
    <dl v-if="ids.length">
      <dt>新主职务</dt><dd><b>{{ names.get(ids[0]) }}</b></dd>
      <dt>兼任职务</dt><dd>{{ ids.slice(1).map(id=>names.get(id)).join('、') || '—' }}</dd>
    </dl>
    <div class="td-tip" :class="{danger:!ids.length}">
      <DeskIcon name="info" />
      {{ ids.length?'将替换所选人员的整组职务。会员资格、会费和管理权限保持不变。':'将清空所选会员的全部现任职务，历史记录保留。' }}
    </div>
    <div class="td-actions">
      <button class="td-btn" :disabled="saving" @click="confirm=false">取消</button>
      <button class="td-btn primary" :class="{danger:!ids.length}" :disabled="saving" @click="submit">
        {{ saving?'正在保存…':ids.length?'确认保存':'确认清空' }}
      </button>
    </div>
  </el-dialog>
</template>

<style scoped>
.td-choices {padding:0 26px;flex:1;overflow-y:auto;overflow-wrap:anywhere}
.td-choices section {padding:23px 0}
.td-choices section+section {border-top:1px solid var(--edge)}
.td-bio,.td-line {display:flex;align-items:center;gap:14px}
.td-line {justify-content:space-between}
.td-line button {flex:none}
.td-choices .td-avatar {width:56px;height:56px;font-size:22px}
.td-bio b {font-size:22px;margin-right:10px}
.td-bio small,.td-original small {display:block;color:#415363;margin-top:5px}
.td-choices h3 {margin:0;font-size:17px}
.td-choices p,.td-selected {font-size:15px;margin:14px 0 0;color:var(--secondary)}
.td-selected {max-height:104px;overflow:auto}
.td-chosen {padding:12px 0;border-bottom:1px solid var(--edge)}
.td-chosen b {flex:1}
.td-opts {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(183px,100%),1fr));gap:10px;margin:17px 0}
.td-opts .td-check {border:1px solid var(--edge);border-radius:6px;min-height:44px;padding:9px 13px}
.td-opts .chosen {border-color:#80ac9b;background:var(--mint)}
.td-original {margin:15px 0;max-height:26vh;overflow:auto;border:1px solid #dce7e4;border-radius:8px}
.td-original .td-line {padding:12px 16px}
.td-original .td-line+.td-line {border-top:1px solid #dce7e4}
.td-original .td-line>div {min-width:35%}
.td-original small {font-size:14px}
dl {display:grid;grid-template-columns:120px 1fr;gap:13px}
dt {color:#415363}
dd {margin:0}
</style>
