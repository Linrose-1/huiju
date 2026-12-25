<script setup lang="ts">
import { computed,ref, onUnmounted } from 'vue'
import { officeApi, officeLogin, officeError, OfficeError, type OfficeTypes } from '../../services/office'
import TitleAssignment from './TitleAssignment.vue'
import TitleSettingsPanel from './TitleSettingsPanel.vue'
import BoardPanel from './BoardPanel.vue'
import WorkPanel from './WorkPanel.vue'
import DelegatePanel from './DelegatePanel.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import PolicyPanel from './PolicyPanel.vue'
import ChairsPanel from './ChairsPanel.vue'
import OfficeCode from './OfficeCode.vue'

import CommunityShell from './CommunityShell.vue'
import DeskIcon from './DeskIcon.vue'
import SubscriptionPanel from './SubscriptionPanel.vue'
import { officeMenu, type OfficePage } from './office-menu'

const titleRevision=ref(0)
type Row = OfficeTypes['OfficeSummaryDto']
const actor = ref<OfficeTypes['OfficeLoginDto']>(), selected = ref<Row>(), rows = ref<Row[]>([])
const tab = ref<'personal'|'linked'|'qr'>('personal'), username = ref(''), password = ref('')
const error = ref(''), busy = ref(false), more = ref(false)
const active = ref<OfficePage>()
const menu = computed(() => selected.value ? officeMenu(selected.value) : [])
const current = computed(() => {
  const entries = menu.value.flatMap(g=>g.items)
  return entries.find(i=>i.key===active.value) ?? entries[0]
})
const role = computed(() => {
  const row = selected.value
  if (!row) return ''
  if (row.owner) return '负责人 · 会长管理员'
  return { chair:'会长管理员', operator:'运营管理员', assistant:'助理管理员' }[row.role]
})
const groupsOpen = ref(false), notifications = ref(false)
// Only the first sign-in may pick a default. Keep the intended ID through failed refreshes.
let groupTarget:string|null|undefined, nextGroupOffset=0
function select(row:Row) {
  if (busy.value || !rows.value.includes(row)) return
  groupsOpen.value = false
  if (row === selected.value) return
  groupTarget = row.communityId
  active.value = undefined
  selected.value = row
  changed.value = ''
  void checkRights()
}
function navigate(key:OfficePage) {
  active.value = key
  globalThis.window.scrollTo({ top:0 })
}
let generation = 0
function signed(input: OfficeTypes['OfficeLoginDto']) {
  actor.value = input
  username.value = password.value = ''
  void load()
}
async function login() {
  if (busy.value || tab.value === 'qr') return
  const id = ++generation
  busy.value = true
  error.value = ''
  try {
    const info = await officeLogin.signIn({ username:username.value.trim(),password:password.value,method:tab.value })
    if (id === generation) signed(info)
  } catch (e) { if (id === generation) error.value = officeError(e) }
  finally { password.value = ''; if (id === generation) busy.value = false }
}
function reset() {
  changed.value=''
  groupTarget=undefined
  nextGroupOffset=0
  active.value = undefined
  groupsOpen.value = notifications.value = false
  generation++
  actor.value = selected.value = undefined
  rows.value = []
  more.value = busy.value = false
  error.value = ''
  tab.value = 'personal'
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
    groupTarget=previous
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
      for (const row of result.items) options.set(row.communityId,row)
      offset+=result.items.length
      hasMore=result.hasMore
      if (hasMore && !result.items.length) throw new Error('社群列表未返回下一页')
    } while (!append && previous && !options.has(previous) && hasMore)
    rows.value=Array.from(options.values())
    nextGroupOffset=offset
    more.value=hasMore
    if (!append) {
      selected.value=previous===undefined ? rows.value[0] : rows.value.find(row=>row.communityId===previous)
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
    if (selected.value===row && (state.revision!==row.revision || state.owner!==row.owner || state.role!==row.role)) {
      changed.value='「'+row.name+'」的管理权限已变更，已更新可用功能'
      await load()
    }
  } catch (e) {
    if (selected.value===row) {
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
  <main v-if="!actor" class="office">
    <header><h1>社群管理</h1><router-link to="/login">平台后台</router-link></header>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <section class="signin">
      <el-radio-group v-model="tab" :disabled="busy" @change="error = password = username = ''">
        <el-radio-button value="personal">用户编号</el-radio-button>
        <el-radio-button value="linked">已绑定账号</el-radio-button>
        <el-radio-button value="qr">微信扫码</el-radio-button>
      </el-radio-group>
      <OfficeCode v-if="tab === 'qr'" @signed="signed" />
      <el-form v-else label-position="top" @submit.prevent="login">
        <el-form-item :label="tab === 'personal' ? '用户编号' : '已绑定微信的后台账号'"><el-input v-model="username" autocomplete="username" maxlength="64" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="password" type="password" autocomplete="current-password" show-password maxlength="128" /></el-form-item>
        <el-button type="primary" native-type="submit" :disabled="!username.trim() || !password" :loading="busy">登录社群管理</el-button>
        <p class="muted">{{ tab === 'personal' ? '在小程序「我世界 → 我的社群 → 社群管理 → 电脑端管理」设置密码' : '在平台后台的个人菜单中绑定微信后使用' }}</p>
      </el-form>
    </section>
  </main>
  <CommunityShell v-else :role="role" :name="actor.displayName">
    <template #context>
      <template v-if="selected">
        <strong class="group-name" :title="selected.name"><DeskIcon name="office" /><span>{{ selected.name }}</span></strong>
        <span class="mode">{{ selected.operatingMode === 'private' ? '独立私域' : '开放运营' }}</span>
      </template>
      <el-popover v-model:visible="groupsOpen" trigger="click" placement="bottom-start" :width="290">
        <template #reference>
          <button type="button" class="desk-link switch"><DeskIcon name="exchange" />切换社群</button>
        </template>
        <section class="group-options">
          <button v-for="row in rows" :key="row.communityId" :disabled="busy" :class="{ selected:row===selected }" type="button" @click="select(row)">
            {{ row.name }}<small>{{ row.registered ? '在册会员' : row.joined ? '普通成员' : '未加入' }}</small>
          </button>
          <p v-if="busy">正在加载…</p>
          <el-button v-else-if="more || error" link type="primary" @click="load(!!rows.length)">{{ error ? '重试' : '加载更多社群' }}</el-button>
          <p v-else>{{ rows.length ? '已显示全部管理社群' : '暂无可管理的社群' }}</p>
        </section>
      </el-popover>
    </template>
    <template #account>
      <el-dropdown-item @click="notifications=true">我的交接通知</el-dropdown-item>
      <el-dropdown-item :disabled="busy" @click="load()">刷新管理权限</el-dropdown-item>
      <el-dropdown-item @click="$router.push('/login')">平台后台</el-dropdown-item>
      <el-dropdown-item divided @click="logout">退出登录</el-dropdown-item>
    </template>
    <template #navigation>
      <div v-for="group in menu" :key="group.label" class="desk-group">
        <span>{{ group.label }}</span>
        <button v-for="item in group.items" :key="item.key" type="button" class="desk-nav" :class="{active:current?.key===item.key}"
          :aria-current="current?.key===item.key?'page':undefined" @click="navigate(item.key)">
          <DeskIcon :name="item.key" />{{ item.label }}
        </button>
      </div>
    </template>
    <el-alert v-if="changed" :title="changed" type="warning" @close="changed=''" />
    <el-alert v-if="error" type="error" :title="error" :closable="false">
      <el-button link type="primary" :disabled="busy" @click="load(!!rows.length)">重试</el-button>
    </el-alert>
    <p v-if="!selected && busy" role="status">正在加载社群…</p>
    <section v-else-if="!selected && !error" class="desk-card">
      <p>{{rows.length?'请重新选择要管理的社群。':'暂无可管理的社群'}}</p>
      <el-button v-if="rows.length" type="primary" @click="groupsOpen=true">选择社群</el-button>
      <el-button @click="notifications=true">查看交接通知</el-button>
      <el-button @click="load()">刷新社群</el-button>
    </section>
    <article v-if="selected" :key="selected.communityId+'-'+selected.revision">
      <p v-if="!current" class="desk-card">暂未分配管理权限，请联系会长管理员</p>
      <BoardPanel v-else-if="current.key==='chair' || current.key==='ops'" :key="current.key" :group="selected.communityId"
        :token="actor.token" :permissions="selected.permissions" :chair="current.key==='chair'" @navigate="navigate" />
      <section v-else :key="current.key" class="desk-card work">
        <h1>{{ current.label }}</h1>
        <WorkPanel v-if="current.area" initial="first" :area="current.area" :permissions="selected.permissions" :group="selected.communityId" :token="actor.token" />
        <AdmissionPanel v-if="current.key==='members' && selected.permissions.includes('members.join')" :group="selected.communityId" :token="actor.token" />
        <template v-if="current.key==='titles'">
          <TitleSettingsPanel v-if="selected.role==='chair'" :group="selected.communityId" :token="actor.token" @changed="titleRevision++" />
          <TitleAssignment v-if="selected.permissions.includes('members.title')" :key="titleRevision" :group="selected.communityId" :token="actor.token" />
        </template>
        <PolicyPanel v-if="current.key==='settings' && selected.owner" :group="selected.communityId" :token="actor.token" @saved="load()" />
        <template v-if="current.key==='admins' && selected.role==='chair'">
          <DelegatePanel :token="actor.token" :group="selected.communityId" />
          <ChairsPanel :token="actor.token" :group="selected.communityId" :owner="selected.owner" @changed="load()" />
        </template>
        <SubscriptionPanel v-if="current.key==='service' && selected.role==='chair'" :group="selected.communityId" :token="actor.token" />
      </section>
    </article>
    <el-drawer v-model="notifications" title="个人账号" size="min(560px,96vw)" destroy-on-close>
      <ChairsPanel v-if="notifications" :token="actor.token" @changed="notifications=false;load()" />
    </el-drawer>
  </CommunityShell>
</template>
<style scoped>
.office { max-width:1100px; margin:auto; padding:32px 20px; color:#193b32; }
.office header { display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; }
.signin { max-width:420px; margin:5vh auto; background:white; padding:28px; border-radius:16px; box-shadow:0 8px 32px #143d3010; }
.signin .el-radio-group { margin-bottom:24px; }
.group-name { font-size:19px; display:flex; align-items:center; gap:10px; min-width:0; }
.group-name span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mode { padding:4px 11px; white-space:nowrap; background:var(--mint); border-radius:5px; font-size:14px; margin-inline:6px 16px; color:#25483e; }
.switch { white-space:nowrap; gap:7px; color:var(--secondary); }
.group-options { max-height:min(450px,60vh); overflow:auto; }
.group-options button:not(.el-button) { text-align:left; border:none; width:100%; color:#183b30; background:white; padding:10px; border-radius:6px; overflow-wrap:anywhere; cursor:pointer; }
.group-options button.selected, .group-options button:hover { background:#e8f5ef; }
.group-options small { display:block; color:#56716b; margin-top:3px; }
.group-options p { margin:8px; font-size:13px; }
.work { font-size:14px; }
.el-alert { margin-bottom:12px; }
@media(max-width:1100px) {
  .group-name { font-size:16px; gap:5px; }
  .mode { margin:0; font-size:12px; padding:4px 6px; }
  .switch { font-size:13px; }
}
</style>
