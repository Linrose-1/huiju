<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { ElMessageBox } from 'element-plus'
import { client } from '../../services/admin'
import { bearer, readOffice, officeError as errorMessage, type OfficeTypes } from '../../services/office'
type Policy = OfficeTypes['PolicyDto']
const props = defineProps<{ group: string; token: string }>()
const params = (id: string) => ({ path:{id}, header:bearer(props.token) })
const api = {
  async policy(id: string) { return readOffice(await client.GET('/api/v1/office/communities/{id}/policy',{params:params(id)})) },
  async savePolicy(id: string, input: Policy) { return readOffice(await client.POST('/api/v1/office/communities/{id}/policy',{params:params(id),body:{...input,confirmed:true}})) },
}
const ask = (text: string) => ElMessageBox.confirm(text, '请确认', { type:'warning' }).then(()=>true,()=>false)
const storage = globalThis.localStorage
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
let alive = true, base: Policy | undefined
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
  busy.value = true
  error.value = ''
  editing.value = false
  try {
    base = await api.policy(props.group)
    if (!alive) return
    form.value = {...base}
    let draft: Policy | null
    try { draft = JSON.parse(storage.getItem(key()) || 'null') as Policy | null } catch { draft = null }
    if (draft && options.mode.some(v=>v.value===draft?.mode) && options.invite.some(v=>v.value===draft?.invite)
      && options.join.some(v=>v.value===draft?.join) && await ask('恢复上次未提交的运营设置？')) form.value = {...draft,version:base.version}
    editing.value = true
  } catch (e) { error.value = errorMessage(e) }
  finally { busy.value = false }
}
async function save() {
  if (busy.value || !form.value) return
  const input = {...form.value, circleName:form.value.circleName.trim()}
  busy.value = true
  error.value = ''
  try {
    if (!await ask('确认生效？' + preview.value + ' 首页名称为' + (input.circleName || '平台默认名称')) || !alive) return
    const result = await api.savePolicy(props.group,input)
    if (!alive) return
    editing.value = false
    try { storage.removeItem(key()) } catch { /* 版本已变化 */ }
    base = result
    form.value = {...result}
    emit('saved',result)
  } catch (e) { error.value = errorMessage(e) }
  finally { busy.value = false }
}
onMounted(load)
</script>
<template>
  <div class="sheet">
    <h3 class="title">运营设置</h3>
    <template v-if="form">
      <div class="label">运营模式</div><el-select v-model="form.mode" :disabled="busy">
        <el-option v-for="item in options.mode" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <div class="label">加入方式</div><el-select v-model="form.join" :disabled="busy">
        <el-option v-for="item in options.join" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <div class="label">邀请权限</div><el-select v-model="form.invite" :disabled="busy">
        <el-option v-for="item in options.invite" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <div class="label">首页名称</div>
      <el-input v-model="form.circleName" :disabled="busy" maxlength="6" placeholder="三个汉字或最多六个英文字母，留空跟随平台" />
      <p class="desc">{{ preview }}</p>
      <el-button type="primary" :loading="busy" @click="save">确认设置</el-button>
    </template>
    <p v-if="error" role="alert">{{ error }} <el-button @click="load">重新加载</el-button></p>
  </div>
</template>
<style scoped>
.sheet{max-width:560px}.label{margin:16px 0 8px}.desc{line-height:1.6;color:#567267}
</style>
