<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { officeLogin, officeError, type OfficeTypes } from '../../services/office'
import DeskIcon from './DeskIcon.vue'

const props = defineProps<{ binding?: boolean }>()
const emit = defineEmits<{ bound: []; signed: [OfficeTypes['OfficeLoginDto']] }>()
const error = ref(''), image = ref(''), member = ref('')
const loading = ref(false), busy = ref(false)
let sequence = 0, secret = ''
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
let expiry: ReturnType<typeof globalThis.setTimeout> | undefined

function stop() {
  sequence++
  globalThis.clearTimeout(timer)
  globalThis.clearTimeout(expiry)
  secret = ''
  loading.value = busy.value = false
  image.value = member.value = ''
}
function failed(message: string) {
  stop()
  error.value = message
}
async function start() {
  if (loading.value || member.value) return
  stop()
  const id = sequence
  error.value = ''
  loading.value = true
  try {
    const code = await officeLogin.code(props.binding)
    if (id !== sequence) return
    const ttl = Date.parse(code.expiresAt) - Date.now()
    if (!Number.isFinite(ttl) || ttl <= 0) return failed('小程序码已过期，请刷新')
    image.value = code.image
    secret = code.secret
    expiry = globalThis.setTimeout(() => {
      if (id === sequence) failed('小程序码已过期，请刷新')
    }, ttl)
    timer = globalThis.setTimeout(() => void poll(), 2000)
  } catch (e) { if (id === sequence) failed(officeError(e)) }
  finally { if (id === sequence) loading.value = false }
}
async function poll(accept?: boolean) {
  if (busy.value || !secret) return
  const id = sequence
  busy.value = true
  // A submitted binding decision must be resolved by the server, even at the deadline.
  if (accept !== undefined) globalThis.clearTimeout(expiry)
  try {
    const result = await officeLogin.poll(secret, props.binding, accept)
    if (id !== sequence) return
    if (result.status === 'waiting') {
      timer = globalThis.setTimeout(() => void poll(), 2000)
    } else if (result.status === 'confirm' && props.binding && result.displayName) {
      member.value = result.displayName
    } else if (result.status === 'done' && props.binding) {
      stop()
      if (accept) ElMessage.success('已绑定个人微信')
      emit('bound')
    } else if (result.status === 'done' && result.token) {
      stop()
      emit('signed', { token: result.token, displayName: result.displayName || '' })
    } else failed('未能确认扫码结果，请刷新小程序码')
  } catch (e) { if (id === sequence) failed(officeError(e)) }
  finally { if (id === sequence) busy.value = false }
}
onMounted(start)
onBeforeUnmount(stop)
</script>
<template>
  <div class="code" :class="{ binding }">
    <template v-if="member">
      <p>确认将当前后台账号绑定到 {{ member }}？</p>
      <el-button :disabled="busy" @click="poll(false)">取消</el-button>
      <el-button type="primary" :loading="busy" @click="poll(true)">确认绑定</el-button>
    </template>
    <template v-else>
      <div class="code-box">
        <img v-if="image" :key="image" :src="image" alt="微信小程序码" @error="failed('图片加载失败，请刷新小程序码')">
        <p v-else-if="error" role="alert">{{ error }}</p>
        <p v-else role="status">正在获取小程序码…</p>
      </div>
      <p v-if="error && !binding" class="directions">也可以切换到「账号密码」登录</p>
      <template v-else-if="!error">
        <p class="directions">请用本人微信扫码，{{ binding ? '手机确认后在此核对账号' : '在手机上确认登录' }}</p>
        <p class="validity">小程序码 2 分钟内有效</p>
      </template>
      <button type="button" :disabled="loading" @click="start">
        <DeskIcon name="refresh" />{{ error ? '重新获取小程序码' : '刷新小程序码' }}
      </button>
    </template>
  </div>
</template>
<style scoped>
.code { text-align: center; margin-top: 27px; }
.code.binding { margin-top: 0; }
.code-box {
  display: grid;
  place-items: center;
  color: var(--muted, #435769);
  background: #fbfcfc;
  border: 1px solid #d6e3e2;
  border-radius: 9px;
  margin: auto;
  width: min(194px, 100%);
  aspect-ratio: 1;
  padding: 11px;
  font-size: 14px;
}
.code-box img { width: 100%; object-fit: contain; display: block; }
.code-box p { margin: 0; overflow-wrap: anywhere; }
.code-box [role="alert"] { color: #a33326; }
.directions { margin: 21px 0 0; font-size: 16px; font-weight: 500; }
.validity { margin: 8px 0 0; color: var(--muted, #435769); font-size: 14px; }
button:not(.el-button) {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  margin-top: 18px; min-height: 36px; padding: 4px 10px;
  border: 0; background: none; color: var(--pine, #086945); font-weight: 500; font-size: 15px;
}
button:enabled:hover:not(.el-button) { cursor: pointer; text-decoration: underline; }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
button:disabled { opacity: .65; }
@media(max-width:540px) {
  .code { margin-top: 21px; }
  .directions { font-size: 14px; }
}
</style>
