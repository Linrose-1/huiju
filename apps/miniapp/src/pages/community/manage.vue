<script setup lang="ts">
import TitleAssignment from './TitleAssignment.vue'
import BoardPanel from './BoardPanel.vue'
import WorkPanel from './WorkPanel.vue'
import DelegatePanel from './DelegatePanel.vue'
import AdmissionPanel from './AdmissionPanel.vue'
import PolicyPanel from './PolicyPanel.vue'
import ChairsPanel from './ChairsPanel.vue'
import { ref } from 'vue'
import { onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { OfficeList } from '@/services/api/types'
import { navigate, requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
type Row = OfficeList['items'][number]
const bottom = ref(0)
const session = useSessionStore(), rows = ref<Row[]>([]), selected = ref<Row>()
const error = ref(''), notice = ref(''), busy = ref(false), more = ref(false), saving = ref(false)
const password = ref(''), repeat = ref(''), editing = ref(false), ready = ref(false)
let generation = 0, last = '', epoch = -1
async function load(append = false) {
  if (append && (busy.value || !more.value)) return
  const id = ++generation
  if (!append) { rows.value = []; more.value = false; selected.value = undefined; ready.value = false }
  busy.value = true
  error.value = ''
  try {
    if (!await requireProfile(routes.communityManagement) || generation !== id) return
    if (epoch !== session.epoch) { last = ''; changed.value=''; epoch = session.epoch }
    const page = await api.offices(rows.value.length)
    if (generation !== id) return
    rows.value.push(...page.items.filter(row => !rows.value.some(r => r.communityId === row.communityId)))
    more.value = page.hasMore
    ready.value = true
    if (!append) selected.value = rows.value.find(r => r.communityId === last) || rows.value[0]
  } catch (e) { if (generation === id) error.value = errorMessage(e) }
  finally { if (generation === id) busy.value = false }
}
async function pick(event: { detail: { value: string | number } }) {
  const next = rows.value[Number(event.detail.value)]
  if (!next || busy.value || next.communityId===selected.value?.communityId) return
  const id=++generation
  // WeChat components can survive a key change. Destroy the old panels before selecting a new group.
  selected.value=undefined
  busy.value=true
  error.value=changed.value=''
  try {
    const state=await api.officeAccess(next.communityId)
    if (id!==generation || session.epoch!==epoch) return
    Object.assign(next,state)
    last=next.communityId
    selected.value=next
  } catch(e) {
    if (id===generation) { rows.value=[]; more.value=false; error.value=errorMessage(e) }
  } finally { if (id===generation) busy.value=false }
}
async function groupEntry() {
  if (!selected.value || busy.value) return
  const id = selected.value.communityId, current = generation
  busy.value = true
  try {
    const code = await api.inviteGroup(id)
    if (current === generation && selected.value?.communityId === id) navigate(routes.joinGroup + '?scene=' + code.scene)
  } catch (e) { if (generation===current) error.value = errorMessage(e) }
  finally { if (generation===current) busy.value = false }
}
function close() {
  editing.value = false
  password.value = repeat.value = notice.value = ''
}
async function save() {
  if (saving.value || epoch !== session.epoch) return
  if (!password.value || password.value !== repeat.value) { notice.value = '请输入两次相同的新密码'; return }
  saving.value = true
  const id = generation
  try {
    await api.officePassword(password.value)
    if (generation === id) { close(); uni.showToast({title:'密码已更新'}) }
  } catch (e) { if (generation === id) notice.value = errorMessage(e) }
  finally { saving.value = false }
}
function hide() { generation++; close(); rows.value = []; selected.value = undefined; ready.value = false }
let picking=false
function onPickImage(value:boolean) { picking=value }
onShow(() => picking && epoch===session.epoch ? checkRights() : load())
onPullDownRefresh(() => load().finally(() => uni.stopPullDownRefresh()))
onReachBottom(() => { bottom.value++; if (!error.value) void load(true) })
onHide(()=>{ if (!picking) hide() })
onUnload(hide)
const changed = ref('')
let checking = false
async function checkRights() {
  const row = selected.value
  if (epoch!==session.epoch) {hide();return}
  if (!row || busy.value || checking) return
  checking = true
  try {
    const state = await api.officeAccess(row.communityId)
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
let timer:ReturnType<typeof globalThis.setInterval> | undefined
onShow(()=>{ globalThis.clearInterval(timer); timer=globalThis.setInterval(checkRights,5000) })
onHide(()=>globalThis.clearInterval(timer))
onUnload(()=>globalThis.clearInterval(timer))
</script>
<template>
  <view class="office">
    <view v-if="changed" class="note">{{ changed }}</view>
    <view class="office-card">
      <picker v-if="selected" :disabled="busy" :range="rows" range-key="name" :value="rows.indexOf(selected)" @change="pick">
        <view class="title">{{ selected.name }} ﹀</view>
        <view class="desc">点此切换管理社群</view>
      </picker>
      <view v-if="selected">{{ selected.owner ? '负责人' : selected.role==='chair'?'会长管理员':selected.role==='operator'?'运营管理员':'助理管理员' }} · {{ selected.operatingMode === 'private' ? '独立私域' : '开放运营' }} · {{ selected.registered ? '在册会员' : selected.joined ? '普通成员' : '未加入' }}</view>
      <button v-if="selected?.permissions.length" class="office-btn link" :disabled="busy" @click="groupEntry">{{ selected.joined ? '邀请成员' : '本人加入或邀请成员' }}</button>
      <view v-if="busy" class="desc">正在加载…</view>
      <template v-else-if="error"><view class="note">{{ error }}</view><button class="office-btn link" @click="load(!!rows.length)">重试</button></template>
      <view v-else-if="!rows.length" class="desc">暂无可管理的社群</view>
      <button v-else-if="more" class="office-btn link" @click="load(true)">加载更多社群</button>
      <view v-else class="desc">已显示全部管理社群</view>
    </view>
    <view v-if="selected && !selected.permissions.length" class="desc">暂未分配管理权限，请联系会长管理员</view>
    <BoardPanel v-if="selected?.permissions.includes('board.entry')" :key="'board-'+selected.communityId+'-'+selected.revision" :group="selected.communityId" :chair="selected.role==='chair'" :permissions="selected.permissions" :bottom="bottom" @picking="onPickImage" />
    <TitleAssignment v-if="selected?.permissions.includes('members.title')" :key="'titles-'+selected.communityId" :group="selected.communityId" :bottom="bottom" />
    <WorkPanel v-if="selected" :key="'work-'+selected.communityId+'-'+selected.revision" :permissions="selected.permissions" :group="selected.communityId" :bottom="bottom" @picking="onPickImage" />
    <AdmissionPanel v-if="selected?.permissions.includes('members.join')"  :group="selected.communityId" :bottom="bottom" />
    <PolicyPanel v-if="selected?.owner" :key="'policy-' + selected.communityId" :group="selected.communityId" @saved="load()" />
    <DelegatePanel v-if="selected?.role==='chair'" :key="'grant-'+selected.communityId" :bottom="bottom" :group="selected.communityId" />
    <ChairsPanel v-if="selected?.role==='chair'" :bottom="bottom" :key="selected.communityId" :group="selected.communityId" :owner="selected.owner" @changed="load()" />
    <ChairsPanel v-if="ready" :bottom="bottom" @changed="load()" />
    <view v-if="ready" class="office-card">
      <view class="title">电脑登录</view>
      <view class="desc">个人用户编号 {{ session.member?.memberNumber }}</view>
      <button v-if="!editing" class="office-btn link" @click="editing = true">设置或修改电脑密码</button>
      <template v-else>
        <view class="desc">此密码用于本人管理的所有社群。更新后，已登录的社群管理电脑端将退出。</view>
        <input class="office-input" v-model="password" password :maxlength="128" placeholder="12 至 128 位，包含字母和数字" />
        <input class="office-input" v-model="repeat" password :maxlength="128" placeholder="再次输入新密码" />
        <view v-if="notice" class="note">{{ notice }}</view>
        <button class="office-btn primary" :disabled="saving" @click="save">确认更新密码</button>
        <button class="office-btn link" :disabled="saving" @click="close">取消</button>
      </template>
    </view>
  </view>
</template>
<style scoped src="./office.css"></style>
