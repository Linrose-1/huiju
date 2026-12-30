<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { officeError, officeLogin, type OfficeTypes } from '../../services/office'
import OfficeCode from './OfficeCode.vue'
import logo from './youjudian.svg'

const props = defineProps<{ message?: string }>()
const emit = defineEmits<{ signed: [OfficeTypes['OfficeLoginDto']] }>()
type Method = OfficeTypes['OfficeLoginInput']['method'] | 'qr'
const method = ref<Method>('qr')
const username = ref(''), password = ref(''), busy = ref(false)
const error = ref(props.message ?? '')
watch(() => props.message, value => { error.value = value ?? '' })

function choose(next: Method) {
  if (busy.value || next === method.value) return
  method.value = next
  error.value = password.value = username.value = ''
}

let active = true
onBeforeUnmount(() => { active = false })
async function login() {
  if (busy.value || method.value === 'qr' || !username.value.trim() || !password.value) return
  busy.value = true
  error.value = ''
  try {
    const actor = await officeLogin.signIn({
      method: method.value, username: username.value.trim(), password: password.value,
    })
    if (active) emit('signed', actor)
  } catch (e) {
    if (active) error.value = officeError(e)
  } finally {
    password.value = ''
    busy.value = false
  }
}
</script>

<template>
  <main class="office-login">
    <header>
      <div class="office-brand">
        <img :src="logo" alt="有聚点">
        <strong>社群后台</strong>
      </div>
      <span class="staff">平台工作人员</span>
      <router-link to="/login" target="_blank" rel="noopener">
        进入平台后台
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 4H3v13h13v-6M9 11l8-8m-6 0h6v6" />
        </svg>
      </router-link>
    </header>
    <div class="scene">
      <div class="intro">
        <h1>社群管理后台</h1>
        <p>查看社群经营数据，处理会员申请和日常事务。</p>
      </div>
      <section class="signin" aria-labelledby="signin-title">
        <h2 id="signin-title">登录社群后台</h2>
        <p class="subtitle">使用与小程序关联的个人账号</p>
        <div class="methods" role="group" aria-label="登录方式">
          <button type="button" :disabled="busy" :aria-pressed="method === 'qr'" @click="choose('qr')">微信扫码</button>
          <button type="button" :disabled="busy" :aria-pressed="method !== 'qr'" @click="method === 'qr' && choose('personal')">账号密码</button>
        </div>
        <p v-if="error" class="failure" role="alert">{{ error }}</p>
        <OfficeCode v-if="method === 'qr'" @signed="emit('signed', $event)" />
        <form v-else :key="method" @submit.prevent="login">
          <label for="office-user">{{ method === 'personal' ? '平台用户编号' : '已绑定微信的后台账号' }}</label>
          <el-input id="office-user" v-model="username" name="username" :disabled="busy" autocomplete="username"
            maxlength="64" :placeholder="method === 'personal' ? '输入用户编号，如 XJBFJ000015' : '输入已绑定微信的后台账号'" />
          <label for="office-password">{{ method === 'personal' ? '个人电脑端密码' : '后台账号密码' }}</label>
          <el-input id="office-password" v-model="password" type="password" name="password" :disabled="busy"
            autocomplete="current-password" show-password maxlength="128" placeholder="输入密码" />
          <el-button type="primary" native-type="submit" class="submit" :disabled="!username.trim() || !password" :loading="busy">登录社群后台</el-button>
          <p class="help">{{ method === 'personal' ? '在小程序「社群管理 → 电脑端管理」设置密码' : '在平台后台的个人菜单中绑定微信后使用' }}</p>
          <button type="button" class="alternate" :disabled="busy" @click="choose(method === 'personal' ? 'linked' : 'personal')">
            {{ method === 'personal' ? '使用已绑定微信的后台账号登录' : '使用平台用户编号登录' }}
          </button>
        </form>
      </section>
    </div>
  </main>
</template>

<style scoped>
.office-login {
  --pine: #086945;
  --ink: #102632;
  --muted: #435769;
  --edge: #d6e3e2;
  --el-color-primary: var(--pine);
  --el-color-primary-light-3: #138459;
  --el-color-primary-light-5: #83b6a0;
  --el-color-primary-dark-2: #045434;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: #f2f8f6;
  color: var(--ink);
}
header, .office-brand, a { display: flex; align-items: center; }
header {
  background: white;
  min-height: 68px;
  padding: 10px 34px 10px 26px;
  border-bottom: 1px solid var(--edge);
  font-size: 15px;
  white-space: nowrap;
}
.office-brand { margin-right: auto; gap: 14px; }
.office-brand img { display: block; width: 110px; }
.office-brand strong { font-size: 17px; line-height: 22px; padding-left: 16px; border-left: 1px solid var(--edge); }
.staff { margin-right: clamp(22px,3.5vw,56px); color: var(--muted); }
a { gap: 5px; text-decoration: none; }
button:not(.el-button), a { color: var(--pine); font-weight: 500; }
button:not(.el-button) { background: none; padding: 0; border: 0; cursor: pointer; }
button:disabled { cursor: default; }
a:hover, .alternate:enabled:hover { text-decoration: underline; }
:is(button,a):focus-visible { outline: 2px solid var(--pine); outline-offset: 3px; }
.scene {
  --card-width: clamp(406px, 31.67vw, 456px);
  --right: 11vw;
  position: relative;
  isolation: isolate;
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--card-width);
  align-content: center;
  align-items: start;
  padding: 32px var(--right) 58px 10vw;
}
.scene::before {
  content: '';
  position: absolute;
  z-index: -1;
  left: 0;
  bottom: 0;
  width: min(calc(100% - var(--right) - var(--card-width) + 45px), 104vh);
  aspect-ratio: 1551 / 1014;
  background: url('./office-lake.webp') left bottom / contain no-repeat;
  mask-image: linear-gradient(to bottom, transparent, black 10%), linear-gradient(to right, black 78%, transparent 100%);
  mask-composite: intersect;
}
.intro { padding: 56px 24px 0 0; }
h1 { margin: 0; font-size: clamp(32px, 2.78vw, 42px); line-height: 1.4; font-weight: 700; }
.intro p { font-size: clamp(16px, 1.32vw, 20px); color: var(--muted); margin: 13px 0 0; text-wrap: pretty; }
.signin {
  background: white;
  border-radius: 11px;
  border: 1px solid var(--edge);
  box-shadow: 0 5px 19px #183f3209;
  padding: 40px clamp(32px, 3.125vw, 45px) 26px;
  min-height: 552px;
}
h2 { font-size: 25px; line-height: 36px; font-weight: 700; margin: 0; }
.subtitle { margin: 6px 0 18px; line-height: 24px; color: var(--muted); font-size: 16px; }
.methods { display: flex; border-bottom: 1px solid var(--edge); }
.methods button { flex: 1; height: 46px; font-size: 18px; color: var(--muted); }
.methods button[aria-pressed="true"] { color: var(--pine); font-weight: 700; box-shadow: 0 3px var(--pine); }
.methods button:enabled:hover { color: var(--pine); }
.failure { color: #a33326; font-size: 14px; margin: 14px 0 0; overflow-wrap: anywhere; }
label { display: block; font-size: 15px; font-weight: 600; margin: 21px 0 9px; }
.signin :deep(.el-input__wrapper) { height: 46px; padding-inline: 14px; border-radius: 7px; }
.signin :deep(.el-input__inner) { color: var(--ink); font-size: 15px; }
.submit { width: 100%; min-height: 48px; margin-top: 25px; font-size: 17px; font-weight: 600; border-radius: 7px; }
.help, .alternate { font-size: 14px; text-align: center; }
.help { color: var(--muted); margin: 17px 0 0; }
.alternate { display: block; margin: 4px auto 0; min-height: 32px; }
@media(max-width:1180px) {
  .scene { --right: 6vw; padding-left: 6vw; }
}
@media(max-width:900px) {
  .scene { display: flex; align-items: center; justify-content: center; padding: 24px 16px; }
  .scene::before { width: 80vw; }
  .intro, .staff { display: none; }
  .signin { width: min(456px, 100%); }
}
@media(max-width:540px) {
  header { padding: 10px 14px; min-height: 58px; font-size: 13px; }
  .office-brand { gap: 7px; }
  .office-brand img { width: 76px; }
  .office-brand strong { padding-left: 8px; font-size: 14px; }
  .signin { padding: 26px 20px 20px; min-height: 506px; }
  h2 { font-size: 22px; }
  .subtitle, .methods button { font-size: 15px; }
}
</style>
