<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { ElMessage } from 'element-plus'
import { client, session } from '../../services/admin'
import { readOffice, officeError, type OfficeTypes } from '../../services/office'
const props = defineProps<{ binding?: boolean }>()
const emit = defineEmits<{ bound: []; signed: [OfficeTypes['OfficeLoginDto']] }>()
const error = ref(''), image = ref(''), member = ref(''), busy = ref(false)
let sequence = 0, secret = '', timer: ReturnType<typeof globalThis.setTimeout> | undefined
function stop() {
  sequence++
  globalThis.clearTimeout(timer)
  secret = ''
  image.value = member.value = ''
}
function failed(err: unknown) {
  stop()
  busy.value = false
  error.value = officeError(err)
}
function params() { return { header: { 'X-CSRF-Token': session.csrfToken } } }
async function start() {
  stop()
  const id = sequence
  error.value = ''
  try {
    const code = props.binding ? readOffice(await client.POST('/api/v1/admin/office-binding/code', { params: params() }))
      : readOffice(await client.POST('/api/v1/office/code'))
    if (id !== sequence) return
    image.value = code.image
    secret = code.secret
    timer = globalThis.setTimeout(() => void poll(), 2000)
  } catch (e) { if (id === sequence) failed(e) }
}
async function poll(accept?: boolean) {
  if (busy.value || !secret) return
  const id = sequence
  busy.value = true
  try {
    const result = props.binding ? readOffice(await client.POST('/api/v1/admin/office-binding/poll', { params: params(), body: { secret, accept } }))
      : readOffice(await client.POST('/api/v1/office/poll', { body: { secret } }))
    if (id !== sequence) return
    if (result.status === 'waiting') timer = globalThis.setTimeout(() => void poll(), 2000)
    else if (result.status === 'confirm') member.value = result.displayName || ''
    else if (props.binding) {
      if (accept) ElMessage.success('已绑定个人微信')
      emit('bound')
    } else if (result.token) emit('signed', { token: result.token, displayName: result.displayName || '' })
  } catch (e) { if (id === sequence) failed(e) }
  finally { if (id === sequence) busy.value = false }
}
onMounted(start)
onUnmounted(stop)
</script>
<template>
  <div style="text-align:center">
    <template v-if="error"><p role="alert">{{ error }}</p><el-button @click="start">重新获取</el-button></template>
    <template v-else-if="member">
      <p>确认将当前后台账号绑定到 {{ member }}？</p>
      <el-button :disabled="busy" @click="poll(false)">取消</el-button>
      <el-button type="primary" :loading="busy" @click="poll(true)">确认绑定</el-button>
    </template>
    <template v-else-if="image">
      <img :src="image" width="180" height="180" alt="微信小程序码">
      <p>请本人用微信扫码，{{ binding ? '手机确认后在此核对账号' : '在手机上确认登录' }}。两分钟内有效。</p>
    </template>
    <p v-else>正在获取小程序码…</p>
  </div>
</template>
