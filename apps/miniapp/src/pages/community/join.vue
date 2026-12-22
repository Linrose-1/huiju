<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow, onHide, onUnload, onShareAppMessage } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { Admission, Invitation } from '@/services/api/types'
import { requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
import { activeSpace, selectSpace } from '@/services/space-context'
const session = useSessionStore()
const info = ref<Admission>(), invite = ref<Invitation>(), error = ref(''), busy = ref(false), exited = ref(false)
const names = {free:'自由加入',review:'审核加入',invitation:'仅限邀请'}
let key = '', revision = 0, epoch = -1
onLoad(options=>{ key = String(options?.scene || options?.id || '') })
async function load() {
  const id = ++revision
  busy.value = true
  error.value = ''
  info.value = undefined
  invite.value = undefined
  try {
    if (!/^[ci][a-f0-9]{24}$/.test(key)) { error.value = '社群链接无效，请重新获取'; return }
    const path = routes.joinGroup + (key.startsWith('i') ? '?scene=' : '?id=') + key
    if (!await requireProfile(path) || id !== revision) return
    epoch = session.epoch
    const data = await api.previewJoin(key)
    if (revision === id) info.value = data
  } catch (e) { if (revision===id) error.value = errorMessage(e) }
  finally { if (revision===id) busy.value = false }
}
async function action(type:'join'|'leave'|'invite'|'qr'|'enter') {
  const row = info.value, id = revision
  if (!row || busy.value) return
  if (epoch !== session.epoch) { await load(); return }
  busy.value = true
  error.value = ''
  try {
    if (type === 'leave') {
      const yes = await new Promise<boolean>(resolve=>uni.showModal({title:'确认退出社群？',content:'退出后无法查看「'+row.name+'」的内部内容，重新加入须按届时的规则确认。',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
      if (!yes || id !== revision || epoch !== session.epoch) return
      await api.leaveGroup(row.id,row.version)
      if (activeSpace.value?.id === row.id) selectSpace()
      if (id === revision) { exited.value = true; info.value = undefined; invite.value = undefined }
    } else if (type === 'enter') {
      const space = await api.space(row.id)
      if (id !== revision) return
      selectSpace(space)
      uni.switchTab({url:routes.circle})
    } else if (type === 'join') {
      const response = await api.confirmJoin(key,row.version)
      if (id !== revision) return
      info.value = response
      uni.showToast({ title:response.joined?'已加入社群':'申请已提交' })
    } else {
      const result = await api.inviteGroup(row.id,type==='qr')
      if (id===revision) invite.value = result
    }
  } catch (e) { if (revision===id) { error.value = errorMessage(e); invite.value = undefined } }
  finally { if (revision===id) busy.value = false }
}
function copyCode() {
  if (invite.value && session.epoch === epoch) uni.setClipboardData({data:invite.value.scene})
}
function hide() { revision++; info.value = undefined; invite.value = undefined; busy.value = false }
onShow(()=>{
  // #ifdef MP-WEIXIN
  uni.hideShareMenu({ menus:['shareTimeline','shareAppMessage'], hideShareItems:['shareTimeline','shareAppMessage'] })
  // #endif
  if (!exited.value) void load()
})
onHide(hide)
onUnload(hide)
onShareAppMessage(()=>{
  if (!invite.value || !info.value?.canInvite || session.epoch !== epoch) return { title:'有聚点',path:routes.circle }
  return { title:'邀请你加入'+info.value.name, path:routes.joinGroup+'?scene='+invite.value.scene }
})
</script>
<template>
  <view class="office">
    <view v-if="exited" class="office-card">已退出社群</view>
    <view v-if="error" class="office-card"><view class="note">{{ error }}</view><button class="office-btn link" @click="load">重新核对</button></view>
    <view v-if="info" class="office-card">
      <view class="title">{{ info.name }}</view>
      <view class="desc">{{ names[info.join] }} · {{ info.joined ? info.registered ? '正式在册会员' : '普通成员' : '未加入' }}</view>
      <button v-if="info.joined" class="office-btn primary" :disabled="busy" @click="action('enter')">进入社群首页</button>
      <view v-else-if="info.state==='pending'" class="desc">申请审核中。通过后可查看社群内部内容。</view>
      <template v-else-if="info.join !== 'invitation' || info.invitation">
        <view v-if="info.state==='rejected'" class="note">上次申请未通过，可以重新申请。</view>
        <view class="desc">加入后成为普通成员。在册资格需另行申请。</view>
        <button class="office-btn primary" :disabled="busy" @click="action('join')">{{ info.join==='review' ? '确认提交入群申请' : '确认加入社群' }}</button>
      </template>
      <view v-else class="desc">需通过有效邀请加入。</view>
      <button v-if="info.canLeave" class="office-btn link" :disabled="busy" @click="action('leave')">退出社群</button>
    </view>
    <view v-if="info?.canInvite" class="office-card">
      <view class="title">邀请加入社群</view>
      <button v-if="!invite" class="office-btn primary" :disabled="busy" @click="action('invite')">获取邀请码</button>
      <template v-else>
        <view class="desc">{{ invite.scene }}</view>
        <button class="office-btn link" @click="copyCode">复制邀请码</button>
        <button open-type="share" class="office-btn primary">发给微信好友</button>
        <button v-if="!invite.image" class="office-btn link" :disabled="busy" @click="action('qr')">生成邀请小程序码</button>
        <image v-else :src="invite.image" mode="widthFix" style="width:100%" />
      </template>
    </view>
    <view v-if="busy" class="desc">正在处理…</view>
  </view>
</template>
<style scoped src="./office.css"></style>
