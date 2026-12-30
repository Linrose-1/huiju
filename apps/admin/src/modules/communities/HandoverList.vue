<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'
import { canReply, inboxSections } from './chair-tools'
import DeskIcon from './DeskIcon.vue'

type Handover = OfficeTypes['HandoverDto']
type Action = OfficeTypes['HandoverReply']['action']
const props = defineProps<{ token:string }>()
const emit = defineEmits<{ changed:[group:string,action:Action]; denied:[status:number]; busy:[value:boolean] }>()
const states = { invited:'等待接收', review:'待平台审核', accepted:'已完成', rejected:'未通过或已拒绝', withdrawn:'已撤回', expired:'已过期', invalid:'已失效' }
const items = ref<Handover[]>([])
const loading = ref(false), submitting = ref(false), more = ref(false)
const error = ref(''), needsRefresh = ref(false), now = ref(Date.now())
let offset = 0, sequence = 0
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
const locked = computed(() => loading.value || submitting.value || needsRefresh.value)
const date = (value:string) => new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16).replace('T',' ')
const sections = computed(() => inboxSections(items.value,now.value))

function updateTime() {
  globalThis.clearTimeout(timer)
  now.value=Date.now()
  const next=Math.min(...items.value.filter(row=>row.state==='invited').map(row=>Date.parse(row.expiresAt)).filter(end=>end>now.value))
  if (Number.isFinite(next)) timer=globalThis.setTimeout(updateTime,next-now.value)
}
function fail(e:unknown,writing=false) {
  if (e instanceof OfficeError && (e.status===401 || e.status===403)) {
    items.value=[]
    needsRefresh.value=true
    emit('denied',e.status)
  }
  if (writing) needsRefresh.value=true
  error.value=writing && (!(e instanceof OfficeError) || e.status>=500)
    ? '暂时无法确认处理结果，请刷新交接记录后核对。' : officeError(e)
}
async function load(append=false) {
  if (loading.value || submitting.value || (append && (!more.value||needsRefresh.value))) return
  loading.value=true
  error.value=''
  const start=append?offset:0,id=sequence
  try {
    const data=await officeApi(props.token).handovers(start)
    if (id!==sequence) return
    if (data.hasMore && !data.items.length) throw new Error('未返回后续交接记录')
    const unique=new Map(append?items.value.map(row=>[row.id,row]):[])
    for (const row of data.items) unique.set(row.id,row)
    items.value=Array.from(unique.values())
    offset=start+data.items.length
    more.value=data.hasMore
    needsRefresh.value=false
    updateTime()
  } catch (e) {
    if (id===sequence) {
      if (!append) needsRefresh.value=true
      fail(e)
    }
  } finally { if (id===sequence) loading.value=false }
}
async function reply(row:Handover,action:Action) {
  if (row.servicePaused) return
  if (locked.value || !canReply(row,action,Date.now())) return
  const id=sequence
  submitting.value=true
  emit('busy',true)
  const text=action==='withdraw'?'撤回向'+row.next+'发出的交接'
    :action==='decline'?'拒绝接收负责人职务'
    :row.manual?'同意接收负责人职务，并提交平台审核':'接任负责人并立即生效'
  try {
    const ok=await ElMessageBox.confirm('确认'+text+'？',row.community,{
      type:'warning',confirmButtonText:'确认',cancelButtonText:'取消',closeOnClickModal:false,
    }).then(()=>true,()=>false)
    if (!ok || id!==sequence) return
    if (!canReply(row,action,Date.now())) {
      updateTime()
      ElMessage.warning('交接已过期')
      return
    }
    await officeApi(props.token).replyHandover(row.communityId,{id:row.id,action})
    if (id!==sequence) return
    needsRefresh.value=true
    ElMessage.success(action==='withdraw'?'已撤回交接':action==='decline'?'已拒绝接收':row.manual?'已提交平台审核':'已接任负责人')
    emit('changed',row.communityId,action)
  } catch(e) { if (id===sequence) fail(e,true) }
  finally {
    if (id===sequence) { submitting.value=false; emit('busy',false) }
  }
}
function reset() {
  sequence++
  globalThis.clearTimeout(timer)
  if (submitting.value) emit('busy',false)
  offset=0
  items.value=[]
  loading.value=submitting.value=more.value=needsRefresh.value=false
}
watch(()=>props.token,()=>{reset();void load()},{immediate:true})
onScopeDispose(reset)
</script>

<template>
  <div class="handover-list">
    <div class="scope">全部社群 · 与我相关的负责人交接
      <button type="button" class="refresh" :disabled="loading||submitting" @click="load()">刷新<DeskIcon name="refresh" /></button>
    </div>
    <div v-if="error && needsRefresh" class="warning" role="alert">
      {{ error }} <el-button text type="primary" :disabled="loading||submitting" @click="load()">刷新记录</el-button>
    </div>
    <section v-for="group in sections" :key="group.label">
      <h3>{{ group.label }}</h3>
      <article v-for="row in group.rows" :key="row.id">
        <header>
          <strong>{{ row.community }}</strong>
          <span :class="{pending:row.state==='invited'}">{{ states[row.state] }}</span>
        </header>
        <p class="parties">{{ row.manual ? '人工交接 · ' : '' }}{{ row.previous }} → {{ row.next }}</p>
        <template v-if="group.history">
          <time :datetime="row.createdAt" :title="'发起于 '+date(row.createdAt)+'（北京时间）'">{{ date(row.createdAt).slice(0,10) }}</time>
          <p v-if="row.decision">审核意见&emsp;{{ row.decision }}</p>
        </template>
        <p v-else-if="row.servicePaused">
          社群服务已暂停，暂不能办理交接。
        </p>
        <p v-else-if="row.state==='review'">接收人已确认，待平台复核通过后生效。发起时间 {{ date(row.createdAt) }}</p>
        <template v-else>
          <p>{{ row.recipient?'请在':'接收人须在' }} {{ date(row.expiresAt) }} 前确认（北京时间）</p>
          <footer v-if="row.recipient">
            <span>{{ row.manual?'确认后提交平台审核':'确认后立即接任负责人' }}</span>
            <div>
              <button type="button" :disabled="locked" @click="reply(row,'decline')">拒绝</button>
              <button type="button" class="primary" :disabled="locked" @click="reply(row,'accept')">接收交接</button>
            </div>
          </footer>
          <footer v-else-if="!row.manual">
            <button type="button" :disabled="locked" @click="reply(row,'withdraw')">撤回交接</button>
          </footer>
        </template>
      </article>
    </section>
    <div class="pagination" role="status">
      <template v-if="loading">{{ items.length ? '正在加载记录…' : '正在加载交接通知…' }}</template>
      <template v-else-if="error && !needsRefresh">
        {{ error }} <el-button text type="primary" :disabled="submitting" @click="load(true)">重试</el-button>
      </template>
      <template v-else-if="!needsRefresh">
        <el-button v-if="more" text type="primary" :disabled="submitting" @click="load(true)">加载更多</el-button>
        <span v-else>{{ items.length ? '已显示全部' : '暂无交接通知' }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.handover-list {
  --el-color-primary:#066844; --rule:#dce7e4; --muted:#526574;
  color:#111f2b;font-size:14px;line-height:1.55;overflow-wrap:anywhere
}
.scope,header,footer,.refresh { display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap }
.scope,p,time,footer,.pagination { color:var(--muted) }
button.refresh { background:none;border:0;padding:0;color:#066844;font-size:15px;cursor:pointer }
h3 { margin:14px 0 7px;font-size:17px }
article { border:1px solid var(--rule);border-radius:7px;padding:10px 17px;margin-bottom:8px }
header strong { font-size:16px;flex:1;min-width:7em }
header span { background:#f0f4f5;color:var(--muted);padding:2px 9px;border-radius:5px }
header span.pending { background:#e7f5ee;color:#066844 }
p { margin:0 }
p.parties { margin:5px 0 2px;font-size:15px;color:#111f2b }
footer { margin-top:5px }
footer>button,footer>div { margin-left:auto }
footer button { color:#066844;min-height:34px;background:white;border:1px solid #ceded7;border-radius:6px;padding:0 16px;font-size:15px;cursor:pointer }
footer .primary { background:#066844;color:white;border-color:#066844;margin-left:10px }
button:disabled { cursor:not-allowed;opacity:.55 }
button:hover:enabled { filter:brightness(.93) }
.pagination { text-align:center;padding:10px 0 }
.warning { color:#9d410c;margin-top:16px }
@media(max-width:540px){ article { padding:12px } }
</style>
