<script setup lang="ts">
import { ref, computed, onUnmounted } from 'vue'
import { ElMessageBox } from 'element-plus'
import { officeApi, officeError as message, type OfficeTypes } from '../../services/office'
const props = defineProps<{group:string;token:string}>()
const client = officeApi(props.token)
async function confirmAction(title:string,content:string) {
  return ElMessageBox.confirm(content,title,{type:'warning',confirmButtonText:'确认',cancelButtonText:'取消'}).then(()=>true,()=>false)
}
type Row = OfficeTypes['DelegateDto']
type Change = OfficeTypes['DelegateChange']
const number = ref(''), rows = ref<Row[]>([]), events = ref<OfficeTypes['GrantEvent'][]>([])
const catalog = ref<OfficeTypes['OfficePermissionDto'][]>([])
const busy = ref(false), history = ref(false), more = ref(false), error = ref(''), notice = ref('')
const target = ref<Row>(), role = ref<Row['role']>('assistant'), checked = ref<string[]>([]), expanded = ref('')
const groups = computed(()=>Array.from(new Set(catalog.value.map(r=>r.group))).map(name=>{
  const items = catalog.value.filter(r=>r.group===name)
  return {name,items,count:items.filter(r=>checked.value.includes(r.key)).length}
}))
let active = true
onUnmounted(()=>{active=false})
async function load(append=false) {
  if (busy.value || (append && !more.value)) return
  busy.value=true
  error.value=''
  try {
    if (history.value) {
      const page = await client.grantHistory(props.group,append?events.value.length:0)
      events.value = append ? events.value.concat(page.items) : page.items
      more.value=page.hasMore
    } else {
      const page = await client.delegates(props.group,append?rows.value.length:0)
      rows.value = append ? rows.value.concat(page.items) : page.items
      more.value=page.hasMore
      catalog.value=page.catalog
    }
  } catch (e) { error.value=message(e) }
  finally { busy.value=false }
}
function switchList() {
  history.value=!history.value
  rows.value=[]; events.value=[]; more.value=false; notice.value=''
  void load()
}
function edit(row:Row) {
  target.value=row; checked.value=[...row.permissions]; role.value=row.role
  expanded.value=''; error.value=notice.value=''
}
async function find() {
  if (busy.value || !number.value.trim()) return
  busy.value=true
  try { edit(await client.candidate(props.group,number.value.trim())) }
  catch(e) { error.value=message(e) }
  finally { busy.value=false }
}
function select(next:Row['role']) {
  if (next===role.value) return
  role.value=next
  checked.value=next==='operator' && !target.value?.revision ? catalog.value.filter(r=>r.preset).map(r=>r.key) : []
}
function toggle(key:string) {
  checked.value=checked.value.includes(key)?checked.value.filter(v=>v!==key):[...checked.value,key]
}
function batch(group:string,enable:boolean) {
  const keys = catalog.value.filter(r=>r.group===group && !r.sensitive).map(r=>r.key)
  checked.value=checked.value.filter(v=>!keys.includes(v))
  if (enable) checked.value.push(...keys)
}
async function save(action:Change['action']) {
  const row = target.value
  if (!row || busy.value) return
  const drop = action==='clear' || action==='remove'
  const permissions = drop?[]:[...checked.value]
  const next = drop?row.role:role.value
  const sensitive = catalog.value.filter(r=>r.sensitive && permissions.includes(r.key)
    && (next!==row.role || !row.permissions.includes(r.key)))
  busy.value=true
  error.value=''
  try {
    const summary = action==='remove'?'解除任命，原权限立即失效':!permissions.length?'保留管理员任命，清空所有管理权限':
      '设为'+(next==='operator'?'运营':'助理')+'管理员，开放 '+permissions.length+' 项权限'
    if (!await confirmAction('确认调整管理员',row.name+'（'+row.number+'）'+summary) || !active) return
    if (sensitive.length && (!await confirmAction('再次确认新增敏感权限',row.name+' · '+sensitive.map(r=>r.label).join('、')) || !active)) return
    await client.changeDelegate(props.group,{action,number:row.number,role:next,revision:row.revision,permissions,confirmed:sensitive.map(r=>r.key)})
    target.value=undefined; number.value=''; notice.value='已保存，权限即时生效'
    rows.value=[]; more.value=false
  } catch(e) { error.value=message(e); return }
  finally { busy.value=false }
  await load()
}

void load()
</script>
<template>
  <div class="sheet">
    <div class="title">运营与助理管理员</div>
    <template v-if="target">
      <div class="desc">{{ target.name }} · {{ target.number }}</div>
      <div class="bar">
        <button :disabled="busy" :class="{primary:role==='operator'}" @click="select('operator')">运营管理员</button>
        <button :disabled="busy" :class="{primary:role==='assistant'}" @click="select('assistant')">助理管理员</button>
      </div>
      <div class="desc">已选 {{ checked.length }} 项。全选只包含常规权限。设置会员身份不含改名权限。查看运营数据需勾选「进入运营看板」和对应的统计权限。</div>
      <div v-for="g in groups" :key="g.name" class="entry">
        <div class="bar">
          <button :disabled="busy" @click="expanded=expanded===g.name?'':g.name">{{ expanded===g.name?'收起':'展开' }} {{ g.name }} · {{ g.count }}</button>
          <button :disabled="busy" @click="batch(g.name,true)">全选常规</button>
          <button :disabled="busy" @click="batch(g.name,false)">取消常规</button>
        </div>
        <div v-if="expanded===g.name" class="checks">
          <label v-for="item in g.items" :key="item.key" :class="{risk:item.sensitive}">
            <input type="checkbox" :checked="checked.includes(item.key)" :disabled="busy" @change="toggle(item.key)" />{{ item.sensitive?'敏感 · ':'' }}{{ item.label }}
          </label>
        </div>
      </div>
      <div class="bar">
        <button :disabled="busy" class="primary" @click="save(target.revision?'edit':'appoint')">保存授权</button>
        <button :disabled="busy" @click="target=undefined;error=''">取消</button>
        <button v-if="target.revision" :disabled="busy" class="danger" @click="save('clear')">清空权限</button>
        <button v-if="target.revision" :disabled="busy" class="danger" @click="save('remove')">解除任命</button>
      </div>
    </template>
    <template v-else>
      <div class="bar">
        <button :disabled="busy" @click="switchList">{{ history?'返回管理员':'权限变更记录' }}</button>
        <button :disabled="busy" @click="load()">刷新</button>
      </div>
      <div v-if="notice" class="desc">{{ notice }}</div>
      <template v-if="history">
        <div v-for="event in events" :key="event.id" class="entry">
          <div>{{ event.action }} · {{ event.target }}</div>
          <div class="desc">{{ event.time }} · 操作人 {{ event.actor }}</div>
          <div>原权限 · {{ event.before }}</div><div>现权限 · {{ event.after }}</div>
        </div>
      </template>
      <template v-else>
        <div class="bar"><input v-model="number" placeholder="本社群成员的用户编号" :maxlength="32" />
          <button class="primary" :disabled="busy || !number || !catalog.length" @click="find">核对并任命</button>
        </div>
        <div v-for="row in rows" :key="row.number" class="bar entry">
          <span>{{ row.name }} · {{ row.number }} · {{ row.role==='operator'?'运营':'助理' }} · {{ row.permissions.length }} 项</span>
          <button :disabled="busy" @click="edit(row)">调整权限</button>
        </div>
      </template>
      <div v-if="busy" class="desc">正在加载…</div>
      <button v-else-if="error || more" @click="load(more)">{{ error?'重试':'加载更多' }}</button>
      <div v-else class="desc">{{ (history?events.length:rows.length)?'已显示全部':'暂无记录' }}</div>
    </template>
    <div v-if="error" class="note">{{ error }}</div>
  </div>
</template>
<style scoped>
.sheet{border-top:1px solid #e1ebe5;padding:20px 0}.title{font-size:18px;font-weight:600}.desc,.note{font-size:14px;color:#597168;margin:10px 0}.note{color:#a54a21}input,textarea{padding:9px;border:1px solid #cddbd5;border-radius:6px;width:240px;max-width:100%;box-sizing:border-box}
.sheet{overflow-wrap:anywhere;line-height:1.6}.bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0}
.entry{border-top:1px solid #e4ede7;padding:12px 0}.sheet button{cursor:pointer;margin:0;padding:6px 12px;font-size:14px;line-height:1.65;background:#f0f6f3;border:0;border-radius:8px;color:#186849}
.sheet button::after{border:0}.sheet button.primary{background:#14684a;color:white}.sheet button.danger{background:#fff2ef;color:#9f3424}
.sheet button[disabled]{opacity:.5}.sheet button:hover{filter:brightness(.96)}
.checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.risk{color:#a54a21}.checks input{width:auto;margin-right:8px}.checks label{cursor:pointer}
</style>
