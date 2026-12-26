<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'

type Handover = OfficeTypes['HandoverDto']
type Action = OfficeTypes['HandoverReply']['action']
const props = defineProps<{ token: string }>()
const emit = defineEmits<{ changed: [] }>()
const api = officeApi(props.token)
const states = { invited:'等待接收', review:'待平台审核', accepted:'已完成', rejected:'未通过或已拒绝', withdrawn:'已撤回', expired:'已过期', invalid:'已失效' }
const items = ref<Handover[]>([])
const loading = ref(false), submitting = ref(false), more = ref(false)
const error = ref(''), needsRefresh = ref(false), now = ref(Date.now())
let offset = 0, alive = true
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
const locked = computed(() => loading.value || submitting.value || needsRefresh.value)
const date = (value: string) => new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0,16).replace('T',' ')
const expired = (row: Handover, time: number) => row.state === 'invited' && Date.parse(row.expiresAt) <= time
const sections = computed(() => {
  const groups = [
    { label:'待我接收', rows:[] as Handover[] },
    { label:'我发出的交接', rows:[] as Handover[] },
    { label:'平台协助交接', rows:[] as Handover[] },
    { label:'历史记录', rows:[] as Handover[], history:true },
  ]
  for (const row of items.value) {
    if (expired(row, now.value)) groups[3]!.rows.push({ ...row, state:'expired' })
    else if (row.state === 'invited' && row.recipient) groups[0]!.rows.push(row)
    else if (row.state === 'review' || (row.state === 'invited' && row.manual)) groups[2]!.rows.push(row)
    else if (row.state === 'invited') groups[1]!.rows.push(row)
    else groups[3]!.rows.push(row)
  }
  return groups.filter(group => group.rows.length)
})

function updateTime() {
  globalThis.clearTimeout(timer)
  now.value = Date.now()
  const next = Math.min(...items.value.filter(row => row.state === 'invited').map(row => Date.parse(row.expiresAt)).filter(end => end > now.value))
  if (Number.isFinite(next)) timer = globalThis.setTimeout(updateTime, next - now.value)
}
function fail(e: unknown, writing = false) {
  const denied = e instanceof OfficeError && (e.status === 401 || e.status === 403)
  if (denied) items.value = []
  needsRefresh.value = writing || denied
  error.value = writing && !(e instanceof OfficeError) ? '暂时无法确认处理结果，请刷新交接记录后核对。' : officeError(e)
}
async function load(append = false) {
  if (loading.value || submitting.value || (append && !more.value)) return
  loading.value = true
  error.value = ''
  const start = append ? offset : 0
  try {
    const data = await api.handovers(start)
    if (!alive) return
    if (data.hasMore && !data.items.length) throw new Error('未返回后续交接记录')
    const unique = new Map(append ? items.value.map(row => [row.id, row]) : [])
    for (const row of data.items) unique.set(row.id, row)
    items.value = Array.from(unique.values())
    offset = start + data.items.length
    more.value = data.hasMore
    needsRefresh.value = false
    updateTime()
  } catch (e) { if (alive) fail(e, needsRefresh.value) }
  finally { loading.value = false }
}
async function reply(row: Handover, action: Action) {
  if (locked.value || row.state !== 'invited') return
  if (action === 'withdraw' ? row.manual || row.recipient : !row.recipient) return
  submitting.value = true
  const text = action === 'withdraw' ? '撤回向' + row.next + '发出的交接'
    : action === 'decline' ? '拒绝接收负责人职务'
    : row.manual ? '同意接收负责人职务，并提交平台审核' : '接任负责人并立即生效'
  try {
    const ok = await ElMessageBox.confirm('确认' + text + '？', row.community, {
      type:'warning', confirmButtonText:'确认', cancelButtonText:'取消',
    }).then(() => true, () => false)
    if (!ok || !alive) return
    if (expired(row, Date.now())) {
      updateTime()
      ElMessage.warning('交接已过期')
      return
    }
    await api.replyHandover(row.communityId, { id:row.id, action })
    if (!alive) return
    ElMessage.success(action === 'withdraw' ? '已撤回交接' : action === 'decline' ? '已拒绝接收' : row.manual ? '已提交平台审核' : '已接任负责人')
    emit('changed')
  } catch (e) { if (alive) fail(e, true) }
  finally { submitting.value = false }
}
onMounted(() => load())
onUnmounted(() => { alive = false; globalThis.clearTimeout(timer) })
</script>

<template>
  <div class="handover-list">
    <p class="scope">全部社群 · 与我相关的负责人交接</p>
    <div v-if="error && needsRefresh" class="warning" role="alert">
      {{ error }} <el-button text type="primary" :disabled="loading" @click="load()">刷新记录</el-button>
    </div>
    <section v-for="group in sections" :key="group.label" :class="{ history:group.history }">
      <h3>{{ group.label }}</h3>
      <article v-for="row in group.rows" :key="row.id">
        <header>
          <strong>{{ row.community }}</strong>
          <span>{{ row.recipient && row.state === 'invited' ? '待确认' : states[row.state] }}</span>
        </header>
        <template v-if="group.history">
          <div class="past">
            <span>{{ row.manual ? '人工交接 · ' : '' }}{{ row.previous }} → {{ row.next }}</span>
            <time :datetime="row.createdAt" :title="'发起于 ' + date(row.createdAt) + '（北京时间）'">{{ date(row.createdAt).slice(0,10) }}</time>
          </div>
          <p v-if="row.decision">审核意见&emsp;{{ row.decision }}</p>
        </template>
        <template v-else>
          <dl>
            <dt>当前负责人</dt><dd>{{ row.previous }}{{ !row.recipient ? '（本人）' : '' }}</dd>
            <dt>接收人</dt><dd>{{ row.next }}{{ row.recipient ? '（本人）' : '' }}</dd>
            <dt>{{ row.state === 'invited' ? '确认截止' : '发起时间' }}</dt>
            <dd>{{ date(row.state === 'invited' ? row.expiresAt : row.createdAt) }}</dd>
          </dl>
          <footer>
            <span v-if="row.state === 'review'">接收人已确认，等待平台审核</span>
            <template v-else-if="row.recipient">
              <span>{{ row.manual ? '人工交接，确认后提交平台审核' : '确认后立即接任负责人' }}</span>
              <div>
                <el-button :disabled="locked" @click="reply(row,'decline')">拒绝</el-button>
                <el-button type="primary" :disabled="locked" @click="reply(row,'accept')">确认接收</el-button>
              </div>
            </template>
            <template v-else>
              <span>等待对方确认</span>
              <el-button v-if="!row.manual" :disabled="locked" @click="reply(row,'withdraw')">撤回交接</el-button>
            </template>
          </footer>
        </template>
      </article>
    </section>
    <div class="pagination" role="status">
      <template v-if="loading">{{ items.length ? '正在加载记录…' : '正在加载交接通知…' }}</template>
      <template v-else-if="error && !needsRefresh">
        {{ error }} <el-button text type="primary" :disabled="submitting" @click="load(!!offset)">重试</el-button>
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
  --el-color-primary:#086945; --rule:#dce7e4; --muted:#526574;
  color:#101f24; font-size:14px; line-height:1.55; overflow-wrap:anywhere;
}
.scope { color:var(--muted); margin:0; padding-bottom:18px; border-bottom:1px solid var(--rule) }
h3 { margin:26px 0 12px; font-size:17px }
article { border:1px solid var(--rule); border-radius:10px; padding:20px; margin-bottom:12px }
header,footer,.past { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap }
header strong { font-size:17px; flex:1; min-width:7em }
header span { background:#eaf6f2; color:#086945; padding:3px 9px; border-radius:4px; font-size:13px }
dl { display:grid; grid-template-columns:auto 1fr; gap:12px; margin:22px 0 }
dt,.past,footer,.history p,.pagination { color:var(--muted) }
dd { margin:0; text-align:right; font-weight:500 }
footer { padding-top:16px; border-top:1px solid var(--rule) }
footer div { margin-left:auto }
footer :deep(.el-button) { min-height:36px }
.history article { border:none; border-top:1px solid var(--rule); border-radius:0; margin:0; padding:17px 0 }
.history header strong { font-size:15px }
.history header span { color:var(--muted); background:#f0f4f5 }
.past,.history p { margin:8px 0 0 }
.past span { flex:1; min-width:10em }
.pagination { text-align:center; padding:16px 0 }
.warning { color:#9d410c; margin-top:16px }
@media(max-width:540px) { article { padding:14px } dl { gap:8px } }
</style>
