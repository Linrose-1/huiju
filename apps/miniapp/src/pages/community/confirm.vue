<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { api, errorMessage } from '@/services/api'
import type { OfficeChallenge } from '@/services/api/types'
import { requireProfile, routes } from '@/services/navigation'
import { useSessionStore } from '@/stores/session'
const session = useSessionStore(), info = ref<OfficeChallenge>(), error = ref(''), result = ref(''), busy = ref(false)
let scene = '', generation = 0, epoch = -1
onLoad(options => { scene = String(options?.scene || '') })
async function preview() {
  if (result.value || busy.value) return
  const id = ++generation
  error.value = ''
  try {
    if (!/^s[a-f0-9]{24}$/.test(scene)) { error.value = '二维码无效，请在电脑上重新获取'; return }
    if (!await requireProfile(routes.officeConfirm + '?scene=' + scene) || generation !== id) return
    epoch = session.epoch
    const data = await api.officePreview(scene)
    if (generation === id) info.value = data
  } catch (e) { if (id === generation) error.value = errorMessage(e) }
}
async function confirm(accept: boolean) {
  if (busy.value || !info.value) return
  if (epoch !== session.epoch) { info.value = undefined; await preview(); return }
  busy.value = true
  const binding = info.value.binding
  try {
    await api.officeConfirm(scene, accept)
    result.value = !accept ? '已取消' : binding ? '请返回电脑核对并完成绑定' : '已确认，请回到电脑继续操作'
  } catch (e) { error.value = errorMessage(e) }
  finally { busy.value = false; info.value = undefined }
}
function clear() { generation++; info.value = undefined }
onShow(preview)
onHide(clear)
onUnload(clear)
</script>
<template>
  <view class="office">
    <view class="office-card">
      <view v-if="result" class="title">{{ result }}</view>
      <template v-else-if="error"><view class="note">{{ error }}</view><button class="office-btn link" @click="preview">重试</button></template>
      <template v-else-if="info">
        <view class="title">{{ info.binding ? '绑定平台后台账号' : '登录电脑端社群管理' }}</view>
        <view class="desc">当前微信会员 {{ info.member }}</view>
        <view v-if="info.binding">后台账号 {{ info.account }}</view>
        <view class="note">请确认是本人正在电脑上操作。请勿确认他人发来的二维码。</view>
        <button class="office-btn primary" :disabled="busy" @click="confirm(true)">{{ info.binding ? '确认本人绑定' : '确认本人登录' }}</button>
        <button class="office-btn link" :disabled="busy" @click="confirm(false)">取消</button>
      </template>
      <view v-else class="desc">正在核对登录信息…</view>
    </view>
  </view>
</template>
<style scoped src="./office.css"></style>
