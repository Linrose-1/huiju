<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { OfficeList } from '@/services/api/types'
import { navigate, requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import { canOpenPanel, officeTitle, workMenu, memberMenu, type BoardSelection } from './work-menu'
import OfficeHome from './OfficeHome.vue'
import OfficeContent from './OfficeContent.vue'
import ChairsPanel from './ChairsPanel.vue'

type Row = OfficeList['items'][number]
const roles = { chair:'会长管理员', operator:'运营管理员', assistant:'助理管理员' }
const session = useSessionStore()
const ready = ref(false), bottom = ref(0)
const rows = ref<Row[]>([]), selected = ref<Row>(), choosing = ref(false), section = ref('')
const busy = ref(false), more = ref(false), error = ref(''), changed = ref('')
const needLogin = ref(false)
// 学加原名单是独立授权，不能把它作为当前社群的权限或伪造一个管理角色。
const roster = ref<'none' | 'loading' | 'view' | 'manage' | 'error'>('none')
const canOpenRoster = computed(() => roster.value === 'view' || roster.value === 'manage')
const showRoster = computed(() => (!panel.value || panel.value==='switch') && !personal.value && (ready.value || !!error.value) &&
  (choosing.value || !selected.value?.permissions.length) && roster.value !== 'none')
let rosterRequest = 0
// true = foreground with access, null = waiting for the picker return, false = invalidated.
const proofAccess = ref<boolean | null>(false)
provide('officeProofAccess', proofAccess)
// 仅当前看板页保留审核前的选择。返回仍需重新读取授权和看板数据。
const boardReturn = ref<BoardSelection>()
let boardScope = ''
provide('officeBoardReturn', boardReturn)
const password = ref(''), repeat = ref(''), editing = ref(false), saving = ref(false), notice = ref('')
const menu = computed(() => workMenu(selected.value?.permissions ?? []))
const hasBoard = computed(() => selected.value?.permissions.includes('board.entry'))
const panel=ref(''), target=ref(''), initial=ref(''), tab=ref(''), scope=ref('')
const computer=computed(()=>panel.value==='computer')
const handover=computed(()=>panel.value==='handover')
const personal=computed(()=>computer.value || handover.value)
const search=ref(''), qualification=ref('')
let pickerId = '', pendingSwitch = ''
const isSwitch=computed(()=>panel.value==='switch')
const titlesOnly=computed(()=>!panel.value && !hasBoard.value && !!selected.value && selected.value.role!=='chair' &&
  menu.value.length===1 && menu.value[0]?.area==='会员' && !menu.value[0].links.length &&
  selected.value.permissions.includes('members.title') && !selected.value.permissions.includes('members.join'))
const returnPath=computed(()=>{
  if (handover.value || (computer.value && !scope.value)) return routes.communityManagement+'?panel='+panel.value
  return panel.value?path(panel.value,scope.value,target.value,initial.value):routes.communityManagement
})
function path(page:string,id:string,person='',sectionKey=''){
  return routes.communityManagement+'?panel='+encodeURIComponent(page)+'&group='+encodeURIComponent(id)
    +(person?'&target='+encodeURIComponent(person):'')+(sectionKey?'&section='+encodeURIComponent(sectionKey):'')
}
function open(page:string, person='', sectionKey='') {
  const row=selected.value
  if(!row||busy.value||!visible||epoch!==session.epoch)return
  const choices=memberMenu(row.permissions).pages
  const mode=page==='members' && choices.length===1 && choices[0]?.key==='titles'?'titles':page
  navigate(path(mode,row.communityId,person,sectionKey))
}
function setFilters(keyword:string,state:string){search.value=keyword;qualification.value=state}
// A switch page is another instance of this same route. Only its opener
// should accept the one-time result. Never persist it as the browsing group.
function releaseSwitch(){
  if(pendingSwitch)uni.$off(pendingSwitch)
  pendingSwitch=''
}
function switchGroup(){
  if(!selected.value || !visible || busy.value || pendingSwitch || epoch!==session.epoch)return
  const before=epoch
  const ticket=String(Date.now())
  pendingSwitch='office-switch:'+ticket
  uni.$once(pendingSwitch,(id:string)=>{
    if(before!==session.epoch || before!==epoch)return
    last=id
    changed.value=''
    setFilters('','')
  })
  uni.navigateTo({url:path('switch',selected.value.communityId)+'&picker='+ticket,
    fail:()=>{releaseSwitch();uni.showToast({title:'页面打开失败，请重试',icon:'none'})}})
}
function roleName(row:Row){
  return row.permissions.length===1 && row.permissions[0]==='members.title'?(row.restriction?'会员职务管理':'仅可设置会员职务'):
    (row.owner?'负责人 · ':'')+roles[row.role]
}
let generation = 0, epoch = -1, last = '', offset = 0, picking = false, checking = false
let visible = false, rightsVersion = 0
let timer: ReturnType<typeof globalThis.setInterval> | undefined

onLoad(options => {
  panel.value=String(options?.panel??'')
  pickerId=String(options?.picker??'')
  scope.value=String(options?.group??'')
  target.value=String(options?.target??'')
  initial.value=String(options?.section??'')
  if(panel.value)uni.setNavigationBarTitle({title:officeTitle(panel.value,initial.value)})
})

function stopChecks() {
  globalThis.clearInterval(timer)
  rightsVersion++
  checking = false
}
function startChecks() {
  stopChecks()
  if (visible && !handover.value) timer = globalThis.setInterval(checkRights, 5000)
}
function clearRoster() {
  rosterRequest++
  roster.value = 'none'
}
async function loadRoster(open = false) {
  if (personal.value || epoch !== session.epoch || (open && (!showRoster.value || !canOpenRoster.value))) return
  const request = ++rosterRequest
  const inPicker = choosing.value
  roster.value = 'loading'
  try {
    const access = await api.communityAccess()
    if (request !== rosterRequest || epoch !== session.epoch) return
    roster.value = access.canViewRoster ? (access.canRecognizeMembers ? 'manage' : 'view') : 'none'
    if (!open || choosing.value !== inPicker) return
    if (canOpenRoster.value) navigate(routes.communityMembers)
    else uni.showToast({title:'已无权查看学加社群成员名单', icon:'none'})
  } catch {
    if (request === rosterRequest && epoch === session.epoch) roster.value = 'error'
  }
}
function clearOffice() {
  stopChecks()
  clearRoster()
  picking = false
  proofAccess.value = false
  selected.value = undefined
  section.value = ''
}
function select(row: Row) {
  if (panel.value === 'board') {
    const next = JSON.stringify([session.epoch,session.member?.id,row.communityId,row.role,row.owner,row.revision,row.permissions,row.restriction])
    if (next !== boardScope) boardReturn.value = undefined
    boardScope = next
  }
  selected.value = row
  last = row.communityId
  choosing.value = isSwitch.value
  if(!panel.value && titlesOnly.value)uni.setNavigationBarTitle({title:'调整会员职务'})
  else if(!panel.value)uni.setNavigationBarTitle({title:'社群管理'})
  section.value = hasBoard.value ? '' : menu.value[0]?.area ?? ''
  startChecks()
}
async function load(append = false) {
  if (append && (busy.value || !more.value || !choosing.value)) return
  const id = ++generation
  if (!append) {
    if (computer.value) close()
    rows.value = []
    clearOffice()
    ready.value = more.value = false
    offset = 0
  }
  busy.value = true
  error.value = ''
  needLogin.value = false
  try {
    const authorized = await requireProfile(returnPath.value)
    if (id !== generation) return
    if (!authorized) {
      needLogin.value = true
      error.value = '请登录并完善资料后重试'
      return
    }
    if (epoch !== session.epoch) {
      last = scope.value
      changed.value = ''
      setFilters('','')
      choosing.value = false
      epoch = session.epoch
    }
    // 交接记录属于交接双方，即使已不再管理该社群也要能查到。
    if (handover.value) { ready.value = true; return }
    if (panel.value && !computer.value && !isSwitch.value && !scope.value) {error.value='缺少管理社群，请返回重新选择';return}
    if (!append && (!panel.value || isSwitch.value)) void loadRoster()
    // A return to an office beyond the first page must never silently open a different group.
    do {
      const page = await api.offices(offset)
      if (id !== generation || epoch !== session.epoch) return
      offset += page.items.length
      rows.value.push(...page.items.filter(item => !rows.value.some(row => row.communityId === item.communityId)))
      more.value = page.hasMore && page.items.length > 0
    } while (!append && last && more.value && !rows.value.some(row => row.communityId === last))
    ready.value = true
    if (!append) {
      // 旧电脑入口没有 group。服务端把有实际权限的社群排在空授权之前。
      const current = last ? rows.value.find(row => row.communityId === last) : rows.value[0]
      if (computer.value && (!current || !canOpenPanel('computer','','',current))) {
        ready.value=false
        error.value='当前没有社群管理权限，无法使用电脑端管理'
        return
      }
      if (current) select(current)
      else if (panel.value && !isSwitch.value) {
        boardReturn.value = undefined
        ready.value=false
        error.value='已无法管理该社群，请返回重新选择'
      }
      else {
        if (last) changed.value = '原社群已不可管理，请重新选择'
        last = ''
        choosing.value = isSwitch.value || !!rows.value.length
      }
    }
  } catch (e) {
    if (id === generation) error.value = errorMessage(e)
  } finally {
    if (id === generation) busy.value = false
  }
}
async function pick(next: Row) {
  if (busy.value || epoch !== session.epoch) return
  const id = ++generation
  clearOffice()
  void loadRoster()
  busy.value = true
  error.value = changed.value = ''
  try {
    const state = await api.officeAccess(next.communityId)
    if (id !== generation || epoch !== session.epoch) return
    if(isSwitch.value){
      if(pickerId) {
        uni.$emit('office-switch:'+pickerId,next.communityId)
        uni.navigateBack()
      }else navigate(routes.communityManagement+'?group='+encodeURIComponent(next.communityId),true)
      return
    }
    select(Object.assign(next, state, { restriction: state.restriction }))
    uni.pageScrollTo({scrollTop:0, duration:0})
  } catch (e) {
    if (id === generation) {
      error.value = errorMessage(e)
      ready.value = choosing.value = false
    }
  } finally {
    if (id === generation) busy.value = false
  }
}
async function groupEntry() {
  const row = selected.value, id = generation
  if (row?.restriction || !row?.permissions.length || busy.value || epoch !== session.epoch) return
  if (row.joined) { navigate(routes.joinGroup + '?id=' + encodeURIComponent(row.communityId) + '&invite=1'); return }
  busy.value = true
  try {
    // An administrator who hasn't joined a private group needs an invitation to join it.
    const code = await api.inviteGroup(row.communityId)
    if (id === generation && epoch === session.epoch && selected.value === row) {
      navigate(routes.joinGroup + '?scene=' + encodeURIComponent(code.scene))
    }
  } catch (e) {
    if (id === generation) uni.showToast({title:errorMessage(e), icon:'none'})
  } finally {
    if (id === generation) busy.value = false
  }
}
function close() {
  editing.value = false
  password.value = repeat.value = notice.value = ''
}
async function save() {
  const row = selected.value
  if (!computer.value || !visible || !ready.value || saving.value || epoch !== session.epoch ||
      !row || !canOpenPanel('computer','','',row)) return
  if (!password.value || password.value !== repeat.value) { notice.value = '请输入两次相同的新密码'; return }
  saving.value = true
  const id = generation
  try {
    const access = await api.officeAccess(row.communityId)
    if (generation !== id || epoch !== session.epoch || !visible) return
    if (!access.permissions.length) { await load(); return }
    await api.officePassword(password.value)
    if (generation === id) { close(); uni.showToast({title:'密码已更新'}) }
  } catch (e) {
    if (generation !== id) return
    if ((e as {status?:number}).status === 403) await load()
    else notice.value = errorMessage(e)
  }
  finally { saving.value = false }
}
async function checkRights() {
  const row = selected.value
  if (!row || busy.value || checking || epoch !== session.epoch) return false
  const version = rightsVersion
  checking = true
  try {
    const state = await api.officeAccess(row.communityId)
    if (version !== rightsVersion || selected.value !== row || epoch !== session.epoch) return false
    if (state.restriction?.status !== row.restriction?.status || state.restriction?.until !== row.restriction?.until ||
        state.restriction?.cause !== row.restriction?.cause) {
      changed.value = '「' + row.name + '」的服务状态已更新'
      await load()
      return false
    }
    if (state.revision !== row.revision || state.owner !== row.owner || state.role !== row.role ||
        state.permissions.join(',')!==row.permissions.join(',')) {
      changed.value = '「' + row.name + '」的管理权限已变更，已更新可用功能'
      await load()
      return false
    }
    return true
  } catch (e) {
    if (version === rightsVersion && selected.value === row && epoch === session.epoch) {
      changed.value = (e as {status?:number}).status === 403 ? '「' + row.name + '」的管理权限已变更，原操作已停止' : '权限核对中断，已重新加载'
      await load()
    }
    return false
  } finally { if (version === rightsVersion) checking = false }
}
function hide() {
  generation++
  close()
  clearOffice()
  rows.value = []
  ready.value = choosing.value = busy.value = false
}
function onPickImage(value: boolean) {
  picking = value
  if (value && visible && selected.value && epoch === session.epoch) proofAccess.value = true
}
watch(() => session.epoch, () => {
  if (epoch < 0) return
  releaseSwitch()
  hide()
  epoch = -1
  last = changed.value = ''
  scope.value=target.value=initial.value=tab.value=''
  boardReturn.value = undefined
  setFilters('','')
  needLogin.value = true
  error.value = '登录状态已变更，请重新登录'
}, {flush:'sync'})
onShow(async () => {
  releaseSwitch()
  visible = true
  if ((picking || proofAccess.value === null) && selected.value && epoch === session.epoch) {
    // WeChat can complete chooseImage either before or after onShow.
    proofAccess.value = null
    void loadRoster()
    startChecks()
    const version = rightsVersion
    const allowed = await checkRights()
    if (version === rightsVersion && visible) proofAccess.value = allowed
  } else await load()
})
onPullDownRefresh(() => load().finally(() => uni.stopPullDownRefresh()))
onReachBottom(() => {
  if (choosing.value) { if (!error.value) void load(true) }
  else bottom.value++
})
onHide(() => {
  visible = false
  if (!picking && proofAccess.value !== null) { hide(); return }
  clearRoster()
  stopChecks()
  proofAccess.value = null
})
onUnload(() => { visible = false; boardReturn.value = undefined; releaseSwitch(); hide() })
</script>
<template>
  <view :class="personal?'office workspace':'scene'">
    <view v-if="changed" class="inner"><view class="warn">{{changed}}</view></view>
    <view v-if="!ready" class="office-card">
      <view v-if="error" class="note">{{ error }}</view>
      <button v-if="error" class="office-btn link" @click="load()">{{ needLogin ? '重新登录' : '重新加载' }}</button>
      <view v-else class="desc">正在加载…</view>
    </view>
    <ChairsPanel v-else-if="handover" :bottom="bottom" @changed="load()" />
    <template v-else-if="computer">
      <view class="office-card">
        <view class="title">个人用户编号 {{ session.member?.memberNumber }}</view>
        <view class="desc">在电脑上打开「社群管理登录」，可以用微信扫码，也可以用上面的用户编号和电脑密码登录。</view>
        <button v-if="!editing" class="office-btn link" @click="editing = true">设置或修改电脑密码</button>
        <template v-else>
          <view class="desc">此密码用于本人管理的所有社群。更新后，已登录的社群管理电脑端将退出。</view>
          <input class="office-input" v-model="password" password :disabled="saving" :maxlength="128" placeholder="12 至 128 位，包含字母和数字" />
          <input class="office-input" v-model="repeat" password :disabled="saving" :maxlength="128" placeholder="再次输入新密码" />
          <view v-if="notice" class="note">{{ notice }}</view>
          <button class="office-btn primary" :disabled="saving" @click="save">确认更新密码</button>
          <button class="office-btn link" :disabled="saving" @click="close">取消</button>
        </template>
      </view>
    </template>
    <view v-else-if="choosing" class="inner">
      <view class="heading">我管理的社群</view>
      <view v-if="rows.length" class="block divided inset">
        <button v-for="row in rows" :key="row.communityId" class="jump" :disabled="busy" @click="pick(row)">
          <view class="main">
            <view class="strong">{{row.name}}</view>
            <view class="sub">{{ roleName(row) }}{{ row.restriction ? ' · '+row.restriction.status : '' }}</view>
          </view>
          <image v-if="selected?.communityId===row.communityId" class="icon" src="/static/self-ui/check.png"/>
          <image v-else class="arrow" src="/static/self-ui/right.png"/>
        </button>
      </view>
      <view v-if="busy" class="hint">正在加载…</view>
      <template v-else-if="error"><view class="warn">{{ error }}</view><button class="link" @click="load(true)">重试</button></template>
      <button v-else-if="more" class="link" @click="load(true)">加载更多社群</button>
      <view v-else-if="!rows.length" class="hint">暂无可管理的社群</view>
      <view v-else-if="rows.length>10" class="hint">已显示全部管理社群</view>
    </view>
    <view v-else-if="!selected">
      <view v-if="roster==='none'" class="office-card">暂无可管理的社群</view>
    </view>
    <template v-else-if="titlesOnly">
      <view class="inner line">
        <button class="link cluster" @click="switchGroup">切换社群<image class="arrow" src="/static/self-ui/switch.png"/></button>
        <button class="link" :disabled="busy" @click="open('computer')">电脑端管理</button>
        <button class="link" :disabled="busy || !!selected.restriction" @click="groupEntry">{{selected.joined?'邀请成员':'加入或邀请成员'}}</button>
      </view>
      <OfficeContent :row="selected" panel="titles" target="" section="" :bottom="bottom" tab="" search="" qualification="" @open="open"/>
    </template>
    <OfficeHome v-else-if="!panel" :row="selected" :role="roles[selected.role]" :busy="busy"
      @switch="switchGroup" @invite="groupEntry" @open="open"/>
    <OfficeContent v-else :row="selected" :panel="panel" :section="initial" :target="target" :bottom="bottom"
      :tab="tab" :search="search" :qualification="qualification" @filter="setFilters" @tab="tab=$event"
      @open="open" @picking="onPickImage" @reload="load()"/>
    <view v-if="showRoster" class="inner">
      <view class="heading">单独授权的名单</view>
      <view class="block inset">
        <button v-if="canOpenRoster" class="jump" @click="loadRoster(true)">
          <image class="icon" src="/static/self-ui/members.png"/>
          <view class="main"><view class="strong">学加社群 · 会员管理</view>
            <view class="sub">{{roster==='manage'?'查看名单及办理认定':'仅查看名单'}}</view>
          </view>
          <image class="arrow" src="/static/self-ui/right.png"/>
        </button>
        <button v-else-if="roster==='error'" class="link" @click="loadRoster()">学加社群名单权限暂未加载 · 重试</button>
        <view v-else class="desc">正在核对学加社群名单权限…</view>
      </view>
    </view>
    <view v-if="choosing" class="inner hint">这里只切换管理对象，不会改变你正在浏览的社群。</view>
  </view>
</template>
<style scoped>
@import './office.css';
@import './office-scenes.css';
.workspace{background:#fdfdfc;color:#172832}
.workspace .primary{background:#15533f}
.inset{padding:0 26rpx}
.divided .jump{min-height:144rpx}
</style>
