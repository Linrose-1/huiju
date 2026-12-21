<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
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

const titleRevision=ref(0)
type Row = OfficeTypes['OfficeSummaryDto']
const actor = ref<OfficeTypes['OfficeLoginDto']>(), selected = ref<Row>(), rows = ref<Row[]>([])
const tab = ref<'personal'|'linked'|'qr'>('personal'), username = ref(''), password = ref('')
const error = ref(''), busy = ref(false), more = ref(false)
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
  const previous = selected.value?.communityId
  if (!append) { selected.value = undefined; rows.value = []; more.value = false }
  error.value = ''
  try {
    const result = await officeApi(actor.value.token).groups(rows.value.length)
    if (id !== generation) return
    rows.value.push(...result.items.filter(item => !rows.value.some(r => r.communityId === item.communityId)))
    more.value = result.hasMore
    if (!append) selected.value = rows.value.find(r => r.communityId === previous) ?? rows.value[0]
  } catch (e) {
    if (id !== generation) return
    if (e instanceof OfficeError && e.status === 401) reset()
    error.value = officeError(e)
  } finally { if (id === generation) busy.value = false }
}
onUnmounted(() => { void logout(); generation++ })
const changed = ref('')
let checking = false
async function checkRights() {
  const row = selected.value
  if (!row || busy.value || checking || !actor.value || globalThis.document.hidden) return
  checking = true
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
  } finally { checking=false }
}
const timer=globalThis.window.setInterval(checkRights,5000)
globalThis.window.addEventListener('focus',checkRights)
onUnmounted(()=>{globalThis.window.clearInterval(timer);globalThis.window.removeEventListener('focus',checkRights)})
</script>
<template>
  <main class="office">
    <header><h1>社群管理</h1><router-link to="/login">平台后台</router-link></header>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <section v-if="!actor" class="signin">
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
        <p class="muted">{{ tab === 'personal' ? '在小程序「我世界 → 社群管理或电脑登录」设置电脑密码' : '在平台后台的个人菜单中绑定微信后使用' }}</p>
      </el-form>
    </section>
    <section v-else>
      <el-alert v-if="changed" :title="changed" type="warning" @close="changed=''" />
      <header><b>{{ actor.displayName }}</b><div><el-button :disabled="busy" @click="load()">刷新</el-button><el-button @click="logout">退出</el-button></div></header>
      <el-select v-if="rows.length" :disabled="busy" v-model="selected" @change="checkRights" value-key="communityId" aria-label="切换管理社群">
        <el-option v-for="row in rows" :key="row.communityId" :value="row" :label="row.name" />
      </el-select>
      <p v-else-if="!busy && !error">暂无可管理的社群</p>
      <p v-if="busy">正在加载…</p>
      <el-button v-else-if="more || error" link type="primary" @click="load(!!rows.length)">{{ error ? '重试' : '加载更多社群' }}</el-button>
      <p v-else-if="rows.length" class="muted">已显示全部管理社群</p>
      <article v-if="selected" :key="selected.communityId">
        <h2>{{ selected.name }}</h2>
        <p>{{ selected.owner ? '负责人' : selected.role==='chair'?'会长管理员':selected.role==='operator'?'运营管理员':'助理管理员' }} · {{ selected.operatingMode === 'private' ? '独立私域' : '开放运营' }} · {{ selected.registered ? '在册会员' : selected.joined ? '普通成员' : '未加入' }}</p>
        <p v-if="selected && !selected.permissions.length" class="desc">暂未分配管理权限，请联系会长管理员</p>
        <BoardPanel v-if="selected.permissions.includes('board.entry')" :key="'board-'+selected.revision" :group="selected.communityId" :token="actor.token" :permissions="selected.permissions" :chair="selected.role==='chair'" />
        <TitleSettingsPanel v-if="selected.role==='chair'" :group="selected.communityId" :token="actor.token" @changed="titleRevision++" />
        <TitleAssignment v-if="selected.permissions.includes('members.title')" :key="titleRevision" :group="selected.communityId" :token="actor.token" />
        <WorkPanel :initial="selected.permissions.includes('board.entry')?undefined:'first'" :key="'daily-'+titleRevision" :permissions="selected.permissions" :group="selected.communityId" :token="actor.token" />
        <AdmissionPanel v-if="selected.permissions.includes('members.join')" :group="selected.communityId" :token="actor.token" />
        <PolicyPanel v-if="selected.owner" :group="selected.communityId" :token="actor.token" @saved="load()" />
        <DelegatePanel v-if="selected.role==='chair'" :token="actor.token" :group="selected.communityId" />
        <ChairsPanel v-if="selected.role==='chair'" :token="actor.token" :group="selected.communityId" :owner="selected.owner" @changed="load()" />
      </article>
      <ChairsPanel v-if="!busy && !error" :token="actor.token" @changed="load()" />
    </section>
  </main>
</template>
<style scoped>
.office { max-width:1100px; margin:auto; padding:32px 20px; color:#193b32; }
header { display:flex; align-items:center; justify-content:space-between; margin-bottom:20px; }
section { background:white; padding:28px; border-radius:16px; box-shadow:0 8px 32px #143d3010; }
.signin { max-width:420px; margin:5vh auto; }
.signin .el-radio-group { margin-bottom:24px; }
article { border-top:1px solid #e4ede7; margin-top:20px; }
</style>
