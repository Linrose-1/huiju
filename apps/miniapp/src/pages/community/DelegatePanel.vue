<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { api as client, errorMessage as message } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { dateTime } from '@/services/presentation'
import AdminMemberPicker from './AdminMemberPicker.vue'
const props = defineProps<{readOnly?:boolean; group:string;name:string;bottom:number}>()
async function confirmAction(title:string,content:string) {
  return (await uni.showModal({title,content,confirmText:'确认',cancelText:'取消'})).confirm
}
type Row = OfficeTypes['DelegateDto'] & {communityNumber?:string}
type Change = OfficeTypes['DelegateChange']
const rows = ref<Row[]>([]), events = ref<OfficeTypes['GrantEvent'][]>([])
const catalog = ref<OfficeTypes['OfficePermissionDto'][]>([])
const busy = ref(false), history = ref(false), more = ref(false), error = ref(''), notice = ref('')
const target = ref<Row>(), role = ref<Row['role']>('assistant'), checked = ref<string[]>([]), expanded = ref('')
const showSelected = ref(false)
const groups = computed(()=>Array.from(new Set(catalog.value.map(r=>r.group))).map(name=>{
  const items = catalog.value.filter(r=>r.group===name)
  const selected = items.filter(r=>checked.value.includes(r.key))
  return {name,items,count:selected.length,summary:selected.map(r=>r.label+(r.sensitive?'（敏感）':'')).join('、')}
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
  if (!active || busy.value) return
  target.value=row; checked.value=[...row.permissions]; role.value=row.role
  showSelected.value=false
  expanded.value=''; error.value=notice.value=''
  uni.pageScrollTo({scrollTop:0,duration:0})
}
function select(next:Row['role']) {
  if (props.readOnly || next===role.value) return
  role.value=next
  checked.value=next==='operator' && !target.value?.revision ? catalog.value.filter(r=>r.preset).map(r=>r.key) : []
}
function toggle(key:string) {
  if (props.readOnly) return
  checked.value=checked.value.includes(key)?checked.value.filter(v=>v!==key):[...checked.value,key]
}
function batch(group:string,enable:boolean) {
  if (props.readOnly) return
  const keys = catalog.value.filter(r=>r.group===group && !r.sensitive).map(r=>r.key)
  checked.value=checked.value.filter(v=>!keys.includes(v))
  if (enable) checked.value.push(...keys)
}
async function save(action:Change['action']) {
  if (props.readOnly) return
  const row = target.value
  if (!row || busy.value) return
  const group=props.group
  const current=()=>active && group===props.group && target.value===row
  const drop = action==='clear' || action==='remove'
  const permissions = drop?[]:[...checked.value]
  const next = drop?row.role:role.value
  const sensitive = catalog.value.filter(r=>r.sensitive && permissions.includes(r.key)
    && (next!==row.role || !row.permissions.includes(r.key)))
  busy.value=true
  error.value=''
  try {
    const job = next==='operator'?'运营管理员':'助理管理员'
    const summary = action==='remove'?'解除任命，原权限立即失效':action==='clear'?'保留任命，清空所有管理权限':
      '设为'+job+'，'+(permissions.length?'开放 '+permissions.length+' 项权限':row.permissions.length?'清空原有管理权限':'暂不授予管理权限')
    const code = row.communityNumber ? '会员编号 '+row.communityNumber : '平台用户编号 '+row.number
    const identity = props.name+' · '+row.name+'（'+code+'）'
    if (!await confirmAction('确认调整管理员',identity+'\n'+summary) || !current()) return
    if (sensitive.length && (!await confirmAction('再次确认新增敏感权限',row.name+' · '+sensitive.map(r=>r.label).join('、')) || !current())) return
    await client.changeDelegate(group,{action,number:row.number,role:next,revision:row.revision,permissions,confirmed:sensitive.map(r=>r.key)})
    if (!current()) return
    target.value=undefined; notice.value='已保存，权限即时生效'
    rows.value=[]; more.value=false
    uni.pageScrollTo({scrollTop:0,duration:0})
  } catch(e) { error.value=message(e); return }
  finally { busy.value=false }
  await load()
}
watch(()=>props.bottom,()=>{ if (!target.value && !error.value) void load(true) })
void load()
</script>
<template>
  <view class="office-card">
    <view class="title">运营与助理管理员</view>
    <template v-if="target">
      <view class="desc">
        <view class="person-name">{{ target.name }}</view>
        <view v-if="target.communityNumber">会员编号 {{ target.communityNumber }}</view>
        <view>平台用户编号 {{ target.number }}</view>
      </view>
      <view v-if="readOnly">{{ role==='operator' ? '运营管理员' : '助理管理员' }} · 已授权 {{ checked.length }} 项</view>
      <view
        v-else
        class="bar"
      >
        <button class="office-btn" :disabled="readOnly || busy" :class="{primary:role==='operator'}" @click="select('operator')">运营管理员</button>
        <button class="office-btn" :disabled="readOnly || busy" :class="{primary:role==='assistant'}" @click="select('assistant')">助理管理员</button>
      </view>
      <view
        v-if="!readOnly"
        class="desc"
      >
        已选 {{ checked.length }} 项。全选只包含常规权限。设置会员身份不含改名权限。查看运营数据需勾选「进入运营看板」和对应的统计权限。
      </view>
      <view v-for="g in groups" :key="g.name" class="entry">
        <view class="bar">
          <button class="office-btn" :disabled="busy" @click="expanded=expanded===g.name?'':g.name">{{ expanded===g.name?'收起':'展开' }} {{ g.name }} · {{ g.count }}</button>
          <template v-if="!readOnly">
            <button class="office-btn" :disabled="busy" @click="batch(g.name,true)">全选常规</button>
            <button class="office-btn" :disabled="busy" @click="batch(g.name,false)">取消常规</button>
          </template>
        </view>
        <view v-if="expanded===g.name" class="checks">
          <label v-for="item in g.items" :key="item.key" :class="{risk:item.sensitive}">
            <checkbox-group @change="toggle(item.key)"><checkbox :disabled="readOnly || busy" color="#14684a" :value="item.key" :checked="checked.includes(item.key)" />{{ item.sensitive?'敏感 · ':'' }}{{ item.label }}</checkbox-group>
          </label>
        </view>
      </view>
      <button
        v-if="checked.length"
        class="office-btn"
        @click="showSelected=!showSelected"
      >{{ showSelected ? '收起' : '查看' }}已选 {{ checked.length }} 项</button>
      <view
        v-if="showSelected && checked.length"
        class="desc"
      >
        <view
          v-for="item in groups"
          :key="item.name"
        >
          <view v-if="item.count">{{ item.name }} · {{ item.summary }}</view>
        </view>
      </view>
      <view class="bar">
        <button
          v-if="!readOnly"
          :disabled="busy"
          class="office-btn primary"
          @click="save(target.revision?'edit':'appoint')"
        >
          保存授权
        </button>
        <button class="office-btn" :disabled="busy" @click="target=undefined;error=''">{{ readOnly ? '返回' : '取消' }}</button>
        <template v-if="target.revision && !readOnly">
          <button :disabled="busy" class="office-btn danger" @click="save('clear')">清空权限</button>
          <button :disabled="busy" class="office-btn danger" @click="save('remove')">解除任命</button>
        </template>
      </view>
    </template>
    <template v-else>
      <view class="bar">
        <button class="office-btn" :disabled="busy" @click="switchList">{{ history?'返回管理员':'权限变更记录' }}</button>
        <button class="office-btn" :disabled="busy" @click="load()">刷新</button>
      </view>
      <view v-if="notice" class="desc">{{ notice }}</view>
      <template v-if="history">
        <view v-for="event in events" :key="event.id" class="entry">
          <view>{{ event.action }} · {{ event.target }}</view>
          <view class="desc">{{ dateTime(event.time) }} · 操作人 {{ event.actor }}</view>
          <view>原权限 · {{ event.before }}</view><view>现权限 · {{ event.after }}</view>
        </view>
      </template>
      <template v-else>
        <AdminMemberPicker
          v-if="!readOnly"
          :group="group"
          :bottom="bottom"
          :disabled="busy || !catalog.length"
          @pick="edit"
        />
        <view v-for="row in rows" :key="row.number" class="bar entry">
          <view class="member-summary">
            <view class="person-name">{{ row.name }} · {{ row.role==='operator'?'运营':'助理' }}管理员</view>
            <view class="meta">平台用户编号 {{ row.number }}</view>
            <view class="meta">已授权 {{ row.permissions.length }} 项</view>
          </view>
          <button class="office-btn" :disabled="busy" @click="edit(row)">{{ readOnly ? '查看权限' : '调整权限' }}</button>
        </view>
      </template>
      <view v-if="busy" class="desc">正在加载…</view>
      <button class="office-btn" v-else-if="error || more" @click="load(more)">{{ error?'重试':'加载更多' }}</button>
      <view v-else class="desc">{{ (history?events.length:rows.length)?'已显示全部':'暂无记录' }}</view>
    </template>
    <view v-if="error" class="note">{{ error }}</view>
  </view>
</template>
<style scoped>
@import "./office.css";
.person-name{font-size:30rpx;font-weight:650;color:#172832}
.member-summary{flex:1;min-width:280rpx}
.meta{font-size:25rpx;color:#616d7d;overflow-wrap:anywhere}
.office-card{overflow-wrap:anywhere;line-height:1.6}.bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0}
.entry{border-top:1px solid #e4ede7;padding:12px 0}.office-card .office-btn{margin:0;padding:6px 12px;font-size:14px;line-height:1.65;background:#f0f6f3;border:0;border-radius:8px;color:#186849}
.office-card .office-btn::after{border:0}.office-card .office-btn.primary{background:#14684a;color:white}.office-card .office-btn.danger{background:#fff2ef;color:#9f3424}
.checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.risk{color:#a54a21}
</style>
