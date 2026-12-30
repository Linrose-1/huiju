<script setup lang="ts">
import { computed,ref, onUnmounted } from 'vue'
import { officeApi, officeError, OfficeError, type OfficeTypes } from '../../services/office'
import { BoardPanel, MemberDesk, TitleDesk, DelegatePanel, PolicyPanel, DailyDesk, HandoverList, OfficeSubscription } from './office-views'
import OfficeLogin from './OfficeLogin.vue'
import OfficeGroups from './OfficeGroups.vue'

import CommunityShell from './CommunityShell.vue'
import DeskIcon from './DeskIcon.vue'
import { officeMenu, officeRole, type OfficePage } from './office-menu'

const actorId=ref(''), nested=ref<OfficePage>()
const daily=ref<InstanceType<typeof DailyDesk>>()
const boardPanel=ref<InstanceType<typeof BoardPanel>>()
type Row = OfficeTypes['OfficeSummaryDto']
const actor = ref<OfficeTypes['OfficeLoginDto']>(), selected = ref<Row>(), rows = ref<Row[]>([])
const error = ref(''), busy = ref(false), more = ref(false)
const active = ref<OfficePage>()
const menu = computed(() => selected.value ? officeMenu(selected.value) : [])
const current = computed(() => {
  const entries = menu.value.flatMap(g=>g.items)
  return entries.find(i=>i.key===active.value) ?? entries[0]
})
const highlighted=computed(()=>nested.value??current.value?.key)
const role = computed(() => selected.value ? officeRole(selected.value) : '')
const restriction = computed(() => selected.value?.restriction)
const readOnly = computed(() => !!restriction.value)
const archived = computed(() => restriction.value?.status === '已归档')
const historyHint = computed(() => {
  const rights = selected.value?.permissions ?? []
  if (!rights.length) return ''
  return rights.some(key => key.endsWith('.export')) ? '可按原权限查询、导出历史数据。' : '可按原权限查看历史数据。'
})
const groupsOpen = ref(false), notifications = ref(false)
const noticeBusy=ref(false)
const admins=ref<InstanceType<typeof DelegatePanel>>()
function policyLoaded(policy:OfficeTypes['PolicyDto']) {
  const row=selected.value
  if (!row) return
  row.operatingMode=policy.mode
  const stored=rows.value.find(item=>item.communityId===row.communityId)
  if (stored) stored.operatingMode=policy.mode
}
function handoverChanged(group:string,action:OfficeTypes['HandoverReply']['action']){
  notifications.value=false
  noticeBusy.value=false
  if (admins.value && action==='withdraw' && group===selected.value?.communityId) {
    admins.value.refresh(true)
    void checkRights()
  } else void load()
}
// Only the first sign-in may pick a default. Keep the intended ID through failed refreshes.
let groupTarget:string|null|undefined, nextGroupOffset=0
async function select(row:Row) {
  if (!actor.value || busy.value || !rows.value.includes(row)) return
  groupsOpen.value = false
  if (row === selected.value) return
  const id = ++generation
  busy.value = true
  groupTarget = row.communityId
  nested.value=undefined
  active.value = undefined
  selected.value = undefined
  error.value = ''
  if (typeof globalThis.window.scrollTo==='function') globalThis.window.scrollTo({top:0})
  changed.value = ''
  // A community list can outlive a delegation. Never mount a cached privileged view.
  try {
    const rights = await officeApi(actor.value.token).officeAccess(row.communityId)
    if (generation !== id) return
    const fresh = { ...row, ...rights, restriction: rights.restriction }
    rows.value = rows.value.map(item => item === row ? fresh : item)
    selected.value = fresh
  } catch (e) {
    if (generation !== id) return
    if (e instanceof OfficeError && e.status === 401) return onDenied(401)
    if (e instanceof OfficeError && e.status === 403) {
      changed.value = '「'+row.name+'」的管理权限已变更，已更新社群列表'
      return await load()
    }
    rows.value = []
    more.value = false
    error.value = officeError(e)
  } finally { if (id === generation) busy.value = false }
}
function navigate(key:OfficePage) {
  if (nested.value && key===current.value?.key) {
    void boardPanel.value?.back()
    daily.value?.backToFees()
  }
  nested.value=undefined
  active.value = key
  globalThis.window.scrollTo({ top:0 })
}
let generation = 0
function signed(input: OfficeTypes['OfficeLoginDto']) {
  actor.value = input
  error.value = ''
  void load()
}
function onDenied(status:number) {
  if (status===401) {
    reset()
    error.value='社群管理登录已失效，请重新登录'
  } else void checkRights()
}
function openPlatform() {
  globalThis.window.open('/login','_blank','noopener')
}
function reset() {
  actorId.value=''
  nested.value=undefined
  changed.value=''
  groupTarget=undefined
  nextGroupOffset=0
  active.value = undefined
  groupsOpen.value = notifications.value = false
  noticeBusy.value=false
  generation++
  actor.value = selected.value = undefined
  rows.value = []
  more.value = busy.value = false
  error.value = ''
}
async function logout() {
  const user = actor.value
  if (!user) return
  reset()
  try { await officeApi(user.token).logout() }
  catch { if (!actor.value) error.value = '本页已退出，服务器退出状态未确认' }
}
async function load(append = false) {
  if (!actor.value || (append && (!more.value || busy.value))) return
  const id = ++generation
  busy.value = true
  const previous = selected.value?.communityId ?? groupTarget
  if (!append) {
    nested.value=undefined
    groupTarget=previous
    groupsOpen.value=false
    selected.value=undefined; rows.value=[]; more.value=false; nextGroupOffset=0
  }
  error.value = ''
  try {
    const api=officeApi(actor.value.token)
    const options=new Map(rows.value.map(row=>[row.communityId,row]))
    let offset=nextGroupOffset
    let hasMore:boolean
    do {
      const result=await api.groups(offset)
      if (id !== generation) return
      if (!append && !offset) actorId.value=result.actorId??''
      for (const row of result.items) options.set(row.communityId,row)
      offset+=result.items.length
      hasMore=result.hasMore
      if (hasMore && !result.items.length) throw new Error('社群列表未返回下一页')
    } while (!append && previous && !options.has(previous) && hasMore)
    rows.value=Array.from(options.values())
    nextGroupOffset=offset
    more.value=hasMore
    if (!append) {
      const sole=rows.value.length===1 && !hasMore ? rows.value[0] : undefined
      selected.value=previous===undefined ? sole : rows.value.find(row=>row.communityId===previous)
      if (selected.value) groupTarget=selected.value.communityId
      else if (previous) {
        groupTarget=null
        active.value=undefined
        changed.value='原社群已不可管理，已停止原操作。'
      }
    }
  } catch (e) {
    if (id !== generation) return
    if (e instanceof OfficeError && e.status === 401) reset()
    error.value = officeError(e)
  } finally { if (id === generation) busy.value = false }
}
onUnmounted(() => { void logout(); generation++ })
const changed = ref('')
let checking:Row|undefined
async function checkRights() {
  const row = selected.value
  if (!row || busy.value || checking===row || !actor.value || globalThis.document.hidden) return
  checking = row
  try {
    const state = await officeApi(actor.value.token).officeAccess(row.communityId)
    if (selected.value !== row) return
    if (state.restriction?.status !== row.restriction?.status || state.restriction?.until !== row.restriction?.until ||
        state.restriction?.cause !== row.restriction?.cause) {
      changed.value='「'+row.name+'」的服务状态已更新'
      await load()
    } else if (state.revision!==row.revision || state.owner!==row.owner || state.role!==row.role ||
        state.permissions.join(',')!==row.permissions.join(',')) {
      changed.value='「'+row.name+'」的管理权限已变更，已更新可用功能'
      await load()
    }
  } catch (e) {
    if (selected.value===row) {
      if(e instanceof OfficeError && e.status===401) return onDenied(401)
      changed.value=(e as {status?:number})?.status===403?'「'+row.name+'」的管理权限已变更，原操作已停止':'权限核对中断，已重新加载'
      await load()
    }
  } finally { if(checking===row) checking=undefined }
}
const timer=globalThis.window.setInterval(checkRights,5000)
globalThis.window.addEventListener('focus',checkRights)
onUnmounted(()=>{globalThis.window.clearInterval(timer);globalThis.window.removeEventListener('focus',checkRights)})
</script>
<template>
  <OfficeLogin v-if="!actor" :message="error" @signed="signed" />
  <CommunityShell v-else :role="role" :name="actor.displayName" :choosing="!selected">
    <template #context>
      <template v-if="selected">
        <strong class="group-name" :title="selected.name"><DeskIcon name="office" /><span>{{ selected.name }}</span></strong>
        <span class="mode">{{ selected.operatingMode === 'private' ? '独立私域' : '开放运营' }}</span>
        <el-popover v-model:visible="groupsOpen" trigger="click" placement="bottom-start" width="min(394px,94vw)" :show-arrow="false">
          <template #reference>
            <button type="button" class="desk-link switch" :aria-expanded="groupsOpen"><DeskIcon name="exchange" />切换社群</button>
          </template>
          <OfficeGroups :rows="rows" :selected="selected" :name="actor.displayName" :busy="busy" :more="more" :error="error"
            @select="select" @load="load(true)" />
        </el-popover>
      </template>
    </template>
    <template #account>
      <el-dropdown-item @click="notifications=true"><DeskIcon name="bell" />我的交接通知</el-dropdown-item>
      <el-dropdown-item :disabled="busy" @click="load()"><DeskIcon name="refresh" />刷新管理权限</el-dropdown-item>
      <el-dropdown-item @click="openPlatform"><DeskIcon name="external" />平台后台</el-dropdown-item>
      <el-dropdown-item divided @click="logout"><DeskIcon name="logout" />退出登录</el-dropdown-item>
    </template>
    <template #navigation>
      <span v-if="!menu.length" class="no-functions">{{ archived ? '服务已归档' : '暂无可用功能' }}</span>
      <div v-for="group in menu" :key="group.label" class="desk-group">
        <span>{{ group.label }}</span>
        <button v-for="item in group.items" :key="item.key" type="button" class="desk-nav" :class="{active:highlighted===item.key}"
          :aria-current="highlighted===item.key?'page':undefined" @click="navigate(item.key)">
          <DeskIcon :name="item.key" />{{ item.label }}
        </button>
      </div>
    </template>
    <el-alert v-if="changed" :title="changed" type="warning" @close="changed=''" />
    <OfficeGroups v-if="!selected" :rows="rows" :name="actor.displayName" :busy="busy" :more="more" :error="error"
      @select="select" @load="load(!!rows.length)" @logout="logout" @notifications="notifications=true" />
    <article v-else :key="selected.communityId+'-'+selected.revision">
      <aside
        v-if="restriction && current?.key!=='service'"
        class="service-notice"
        role="status"
      >
        <div>
          <strong>{{ restriction.cause }} · {{ archived ? '社群已归档' : '保留期内仅可查看' }}</strong>
          <p v-if="archived">
            已过自助恢复期限，请由负责人申请恢复。归档期间无法查阅业务数据。
          </p>
          <p v-else>
            保留至 {{ restriction.until }}（含当天）。{{ historyHint }}{{ selected.role==='chair' ? '' : '请联系负责人或会长管理员重新开通。' }}
          </p>
        </div>
        <el-button
          v-if="selected.role==='chair'"
          type="primary"
          @click="navigate('service')"
        >
          {{ archived ? '查看恢复' : '重新开通' }}
        </el-button>
      </aside>
      <section v-if="!current && !archived" class="desk-card no-access">
        <DeskIcon name="lock" />
        <h1>暂未分配管理权限</h1>
        <p>请联系{{ selected.name }}的会长管理员。获得授权后，可以刷新权限。</p>
        <div>
          <el-button type="primary" :loading="busy" @click="load()"><DeskIcon name="refresh" />刷新权限</el-button>
          <el-button @click="groupsOpen=true"><DeskIcon name="exchange" />切换社群</el-button>
        </div>
      </section>
      <BoardPanel
        v-if="current && (current.key==='chair' || current.key==='ops')"
        ref="boardPanel"
        :key="current.key"
        :read-only="readOnly"
        :group="selected.communityId"
        :actor="actorId"
        :name="selected.name"
        :token="actor.token"
        :permissions="selected.permissions"
        :chair="current.key==='chair'"
        @navigate="navigate"
        @denied="onDenied"
        @context="nested=$event"
      />
      <MemberDesk
        v-else-if="current?.key==='members'"
        :read-only="readOnly"
        :group="selected.communityId"
        :name="selected.name"
        :actor="actorId"
        :permissions="selected.permissions"
        :token="actor.token"
        @denied="onDenied"
      />
      <TitleDesk
        v-else-if="current?.key==='titles'"
        :read-only="readOnly"
        :group="selected.communityId"
        :name="selected.name"
        :actor="actorId"
        :permissions="selected.permissions"
        :token="actor.token"
        :chair="selected.role==='chair'"
        @denied="onDenied"
      />
      <DelegatePanel
        v-else-if="current?.key==='admins' && selected.role==='chair'"
        ref="admins"
        :read-only="readOnly"
        :group="selected.communityId"
        :name="selected.name"
        :token="actor.token"
        :owner="selected.owner"
        :actor="actorId"
        :actor-name="actor.displayName"
        @notifications="notifications=true"
        @denied="onDenied"
      />
      <PolicyPanel
        v-else-if="current?.key==='settings' && selected.owner"
        :read-only="readOnly"
        :group="selected.communityId"
        :name="selected.name"
        :actor="actorId"
        :token="actor.token"
        @loaded="policyLoaded"
        @saved="policyLoaded"
        @denied="onDenied"
      />
      <DailyDesk v-else-if="current && (current.key==='activity' || current.key==='circle' || current.key==='fees')" ref="daily"
        :key="current.key" :area="current.key"
        :scope="{readOnly,group:selected.communityId,permissions:selected.permissions,actor:actorId,token:actor.token,name:selected.name}"
        @denied="onDenied" @context="nested=$event" />
      <OfficeSubscription v-else-if="current?.key==='service' && selected.role==='chair'"
        :scope="{group:selected.communityId,actor:actorId,name:selected.name,token:actor.token}" @denied="onDenied" />
    </article>
    <el-drawer v-model="notifications" class="office-notices" title="我的交接通知" size="min(590px,100vw)" destroy-on-close
      :close-on-click-modal="!noticeBusy" :close-on-press-escape="!noticeBusy" :show-close="!noticeBusy">
      <HandoverList v-if="notifications" :token="actor.token" @busy="noticeBusy=$event" @changed="handoverChanged" @denied="onDenied" />
      <template #footer><el-button :disabled="noticeBusy" @click="notifications=false">关闭</el-button></template>
    </el-drawer>
  </CommunityShell>
</template>
<style scoped>
.service-notice { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-bottom:18px; padding:15px 20px; border-radius:10px; background:#fff1ec; color:#b14e32 }
.service-notice p { margin:5px 0 0; color:var(--secondary); line-height:1.6; font-size:14px }
.no-access { min-height:60vh; display:grid; place-content:center; justify-items:center; text-align:center; color:var(--secondary); }
.no-access > .desk-icon { padding:22px; width:80px; height:80px; border-radius:50%; color:var(--pine); background:var(--mint); }
.no-access h1 { margin-top:24px; font-size:22px; }
.no-access p { margin:12px 0 35px; overflow-wrap:anywhere; }
.no-access button .desk-icon { margin-right:7px; }
.no-functions { display:block; padding-left:10px; color:var(--secondary); font-size:14px; white-space:nowrap; }
.group-name .desk-icon { color:var(--pine); }
.group-name { font-size:19px; display:flex; align-items:center; gap:10px; min-width:0; }
.group-name span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mode { padding:4px 11px; white-space:nowrap; background:var(--mint); border-radius:5px; font-size:14px; margin-inline:6px 16px; color:#25483e; }
.switch { white-space:nowrap; gap:8px; font-size:16px; color:var(--pine); }
.el-alert { margin-bottom:12px; }
@media(max-width:1100px) {
  .group-name { font-size:16px; gap:5px; }
  .mode { margin:0; font-size:12px; padding:4px 6px; }
  .switch { font-size:13px; }
}
@media(max-width:520px) {
  .mode { display:none; }
  .group-name { flex:1; }
}
</style>
