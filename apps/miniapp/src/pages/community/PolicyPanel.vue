<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { Policy } from '@/services/api/types'
const props = defineProps<{ group: string }>()
const ask = (content: string) => new Promise<boolean>(resolve => uni.showModal({ title:'请确认',content,success:r=>resolve(r.confirm),fail:()=>resolve(false) }))
const storage = { getItem: uni.getStorageSync, setItem: uni.setStorageSync, removeItem: uni.removeStorageSync }
const emit = defineEmits<{ saved: [value:Policy] }>()
const form = ref<Policy>(), busy = ref(false), error = ref(''), editing = ref(false)
const options = {
  mode:[{value:'private',label:'独立私域'},{value:'open',label:'开放运营'}],
  join:[{value:'default',label:'跟随模式'},{value:'free',label:'自由加入'},{value:'review',label:'审核加入'},{value:'invitation',label:'仅限邀请'}],
  invite:[{value:'default',label:'跟随模式'},{value:'admins',label:'仅管理员'},{value:'registered',label:'管理员和在册会员'},{value:'members',label:'全体成员'}],
} as const
const index = computed(() => ({
  mode:options.mode.findIndex(v=>v.value===form.value?.mode),
  join:options.join.findIndex(v=>v.value===form.value?.join),
  invite:options.invite.findIndex(v=>v.value===form.value?.invite),
}))
let revision = 0, alive = true, base: Policy | undefined
const key = () => 'office-policy:'+props.group+':'+base?.version
const preview = computed(() => {
  if (!form.value) return ''
  const open = form.value.mode === 'open'
  const join = options.join[index.value.join || (open ? 1 : 3)].label
  const invite = options.invite[index.value.invite || (open ? 3 : 2)].label
  const change = open ? '社群可被发现，已有内部内容不会公开。' : '社群不公开列出。原公开活动和帖子仅社群成员可见，再开放也不自动公开。'
  return options.mode[index.value.mode].label + ' · ' + join + ' · ' + invite + '可邀请。' + change + '旧分享链接按当前权限访问。'
})
watch(form, value => {
  if (editing.value && value && base && alive && JSON.stringify(base) !== JSON.stringify(value)) {
    try { storage.setItem(key(), JSON.stringify(value)) } catch { error.value = '草稿未能保存' }
  }
}, {deep:true})
onUnmounted(()=>{ alive = false })
async function load() {
  const id = ++revision
  form.value = undefined
  busy.value = true
  error.value = ''
  editing.value = false
  try {
    const current = await api.policy(props.group)
    if (!alive || id !== revision) return
    base = current
    form.value = {...base}
    let draft: Policy | null
    try { draft = JSON.parse(storage.getItem(key()) || 'null') as Policy | null } catch { draft = null }
    if (draft && options.mode.some(v=>v.value===draft?.mode) && options.invite.some(v=>v.value===draft?.invite)
      && options.join.some(v=>v.value===draft?.join) && await ask('恢复上次未提交的运营设置？') && id === revision) form.value = {...draft,version:current.version}
    if (id === revision) editing.value = true
  } catch (e) { if (id === revision) error.value = errorMessage(e) }
  finally { if (id === revision) busy.value = false }
}
async function save() {
  if (busy.value || !form.value) return
  const group = props.group, id = revision
  const input = {...form.value, circleName:form.value.circleName.trim()}
  busy.value = true
  error.value = ''
  try {
    if (!await ask('确认生效？' + preview.value + ' 首页名称为' + (input.circleName || '平台默认名称')) || !alive || id !== revision) return
    const result = await api.savePolicy(group,input)
    if (!alive || id !== revision) return
    editing.value = false
    try { storage.removeItem(key()) } catch { /* 版本已变化 */ }
    base = result
    form.value = {...result}
    emit('saved',result)
  } catch (e) { if (id === revision) error.value = errorMessage(e) }
  finally { if (id === revision) busy.value = false }
}
watch(()=>props.group,()=>load(),{flush:'sync'})
onMounted(load)
</script>
<template>
  <view class="office-card">
    <view class="title">运营设置</view>
    <template v-if="form">
      <view class="label">运营模式</view>
      <picker :range="options.mode" range-key="label" :value="index.mode" :disabled="busy" @change="form.mode = options.mode[Number($event.detail.value)].value">
        <view class="field">{{ options.mode[index.mode].label }} ﹀</view>
      </picker>
      <view class="label">加入方式</view>
      <picker :range="options.join" range-key="label" :value="index.join" :disabled="busy" @change="form.join = options.join[Number($event.detail.value)].value">
        <view class="field">{{ options.join[index.join].label }} ﹀</view>
      </picker>
      <view class="label">邀请权限</view>
      <picker :range="options.invite" range-key="label" :value="index.invite" :disabled="busy" @change="form.invite = options.invite[Number($event.detail.value)].value">
        <view class="field">{{ options.invite[index.invite].label }} ﹀</view>
      </picker>
      <view class="label">首页名称 · 留空跟随平台</view>
      <input class="office-input" v-model="form.circleName" :disabled="busy" :maxlength="6" placeholder="三个汉字或最多六个英文字母" />
      <view class="desc">{{ preview }}</view>
      <button class="office-btn primary" :disabled="busy" @click="save">确认设置</button>
    </template>
    <view v-if="error" class="note" @click="load">{{ error }} · 重新加载</view>
  </view>
</template>
<style scoped>
@import './office.css';
.label{margin:26rpx 0 12rpx;color:#51685d;font-size:26rpx}.field{padding:22rpx;background:#f3f6f4;border-radius:14rpx}
</style>
