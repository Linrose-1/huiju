<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { officeApi } from '../../services/office'
import { assignmentLimit, pageSize, toggleTarget, useTitlePages, type Person, type TitleScope } from './title-tools'
import DeskIcon from './DeskIcon.vue'
import TitlePager from './TitlePager.vue'
import TitleEditor from './TitleEditor.vue'

const props = defineProps<TitleScope>()
const emit = defineEmits<{denied:[status:number];busy:[value:boolean]}>()
const client = officeApi(props.token)
const picked = ref<Person[]>([]), editing = ref<Person[]>([])
const notice = ref(''), search = ref(''), saving = ref(false)
const term = ref('')
const {data,page,busy,error,load,retry}=useTitlePages(
  (offset,query)=>client.titleRoster(props.group,offset,pageSize,undefined,query || undefined),
  status=>emit('denied',status)
)
const waiting=computed(()=>busy.value || term.value!==search.value.trim())
watch(()=>busy.value||saving.value,value=>emit('busy',value))
let lastVersion:number|undefined
watch(data,next=>{
  if (!next) return
  const changed=next.items.some(r=>picked.value.some(p=>p.memberId===r.memberId && p.revision!==r.revision))
  if (picked.value.length && (next.version!==lastVersion || changed)) {
    picked.value=[]
    notice.value='职务已变更，请重新选择。'
  }
  lastVersion=next.version
})
let delay:number|undefined
function find() {
  globalThis.clearTimeout(delay)
  delay=undefined
  notice.value=''
  term.value=search.value.trim()
  void load(1,term.value)
}
watch(search,()=>{
  globalThis.clearTimeout(delay)
  delay=globalThis.setTimeout(find,300)
})
onScopeDispose(()=>globalThis.clearTimeout(delay))
function selected(row:Person) {
  return picked.value.some(person=>person.memberId===row.memberId)
}
function choose(row:Person) {
  if (!props.readOnly && !waiting.value) picked.value=toggleTarget(picked.value,row)
}
function start(people:Person[]) {
  if (props.readOnly || waiting.value || !people.length || saving.value) return
  globalThis.clearTimeout(delay)
  notice.value=''
  editing.value=[...people]
}
function saved() {
  notice.value='已更新 '+editing.value.length+' 人的职务'
  editing.value=[]
  picked.value=[]
  data.value=undefined
  void load(page.value)
}
onMounted(()=>load())
</script>

<template>
  <div class="td-bar">
    <div class="td-meta">
      <h2>正式在册会员</h2>
      <span>已选 {{ picked.length }} / {{ assignmentLimit }} 人</span>
      <button v-if="picked.length" class="desk-link" @click="picked=[]">取消选择</button>
    </div>
    <div class="td-meta td-tools">
      <label class="td-search">
        <DeskIcon name="search" />
        <input v-model="search" aria-label="搜索姓名或会员编号" type="search" maxlength="60" placeholder="搜索姓名或会员编号" @keydown.enter.prevent="find">
      </label>
      <button class="td-btn primary" :disabled="readOnly || waiting || !picked.length" @click="start(picked)">
        批量设置{{ picked.length?'（'+picked.length+'）':'' }}
      </button>
    </div>
  </div>
  <div v-if="notice" role="status" class="td-result">{{ notice }}</div>
  <div v-if="error" role="alert" class="td-error">{{ error }} <button class="desk-link" @click="retry">重试</button></div>
  <div v-if="busy && !data" class="td-empty" role="status">正在加载…</div>
  <template v-if="data">
    <div class="td-scroll">
      <table class="td-table td-roster" aria-label="正式在册会员" :aria-busy="busy">
        <thead>
          <tr><th>选择</th><th>姓名</th><th>会员编号</th><th>主职务</th><th>兼任职务</th><th>操作</th></tr>
        </thead>
        <tbody>
          <tr v-for="person in data.items" :key="person.memberId" :class="{picked:selected(person)}" @click="choose(person)">
            <td>
              <input type="checkbox" :aria-label="'选择'+person.name+' '+person.number" :checked="selected(person)"
                :disabled="readOnly || waiting || (picked.length>=assignmentLimit && !selected(person))" @click.stop @change="choose(person)">
            </td>
            <td><div class="td-person"><span class="td-avatar">{{ Array.from(person.name)[0] }}</span><b>{{ person.name }}</b></div></td>
            <td>{{ person.number }}</td>
            <td>{{ person.titles[0]?.name || '未设置' }}</td>
            <td>{{ person.titles.slice(1).map(t=>t.name).join('、') || '—' }}</td>
            <td><button :disabled="readOnly || waiting" class="desk-link" @click.stop="start([person])">设置职务</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!data.items.length" class="td-empty">
      {{ search.trim()?'没有匹配的会员':'暂无正式在册会员' }}
      <button v-if="search.trim()" class="desk-link" @click="search=''">清空搜索</button>
    </div>
    <TitlePager :page="page" :busy="waiting" :total="data.total" :more="data.hasMore" unit="人" @change="load($event)" />
    <el-drawer v-if="editing.length" :model-value="true" :with-header="false" title="设置职务" size="min(580px,100vw)"
      class="td-drawer" modal-class="td-overlay" :close-on-click-modal="false" :close-on-press-escape="!saving" @close="editing=[]">
      <TitleEditor :group="group" :token="token" :name="name" :actor="actor" :members="editing" :version="data.version"
        @cancel="editing=[]" @busy="saving=$event" @saved="saved" @denied="emit('denied',$event)" />
    </el-drawer>
  </template>
</template>

<style scoped>
.td-search {display:flex;align-items:center;gap:9px;padding:0 12px;height:41px;border:1px solid #cddfd8;border-radius:7px;max-width:100%}
.td-search:focus-within {outline:2px solid var(--pine)}
.td-search input {border:none;outline:none;font:inherit;width:clamp(150px,16vw,250px);min-width:0;font-size:15px;color:var(--ink)}
.td-roster th:first-child,.td-roster td:first-child {width:70px;padding-inline:14px 8px;text-align:center}
.td-roster th:nth-child(3){width:21%}
.td-roster th:last-child {width:134px}
.td-roster td{height:54px}
.td-roster .picked {background:var(--mint);box-shadow:inset 4px 0 var(--pine)}
.td-person {display:flex;align-items:center;gap:10px}
</style>
