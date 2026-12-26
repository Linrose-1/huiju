<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { officeApi, officeError as errorMessage, type OfficeTypes } from '../../services/office'
import HandoverList from './HandoverList.vue'
type Chair = OfficeTypes['ChairDto']
type ChairInput = OfficeTypes['ChairInput']
const props = defineProps<{ token: string; group?: string; owner?: boolean }>()
const api = officeApi(props.token)
const ask = (content: string) => ElMessageBox.confirm(content,'请核对', { type:'warning', confirmButtonText:'确认', cancelButtonText:'取消' }).then(() => true, () => false)
const emit = defineEmits<{ changed: [] }>()
const chairs = ref<Chair[]>([])
const number = ref(''), chosen = ref<Chair>(), password = ref(''), error = ref(''), more = ref(false), busy = ref(false)
let alive = true
onUnmounted(() => { alive = false; password.value = '' })
async function load() {
  if (!props.group || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const data = await api.chairs(props.group, chairs.value.length)
    if (!alive) return
    chairs.value.push(...data.items)
    more.value = data.hasMore
  } catch (e) { error.value = errorMessage(e) }
  finally { busy.value = false }
}
onMounted(load)
async function run(text: string, submit: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (!await ask(text) || !alive) return
    await submit()
    if (!alive) return
    ElMessage.success('已处理')
    emit('changed')
  } catch (e) { if (alive) error.value = errorMessage(e) }
  finally { busy.value = false; password.value = '' }
}
function change(action: ChairInput['action'], chair?: Chair) {
  const code = chair?.number || number.value.trim()
  if (!props.group || !code) return
  const detail = (chair?.name || '') + '（' + code + '）'
  const text = action === 'transfer' ? '向' + detail + '发起交接？对方须在 24 小时内确认，成功后你将仅保留会长管理员权限。'
    : action === 'appoint' ? '授予用户' + detail + '本社群会长管理员权限？' : '撤销' + detail + '的会长管理员权限及待接收的交接？'
  const id = props.group
  void run(text, () => api.changeChair(id, { action, number:code, password: action === 'transfer' ? password.value : undefined }))
}
</script>
<template>
  <HandoverList v-if="!group" :token="token" @changed="emit('changed')" />
  <div v-else class="sheet">
    <div class="title">会长管理员</div>
    <template v-if="group">
      <div class="desc">社群编号 {{ group }}</div>
      <div v-for="chair in chairs" :key="chair.number" class="line">
        <div>{{ chair.name }} · {{ chair.number }} {{ chair.owner ? '（负责人）' : '' }} {{ chair.self ? '本人' : '' }}</div>
        <template v-if="owner && !chair.owner">
          <el-button link type="primary" :disabled="busy" @click="chosen = chair; password = ''">交接给此人</el-button>
          <el-button link type="primary" :disabled="busy" @click="change('remove',chair)">撤销权限</el-button>
          <template v-if="chosen?.number === chair.number">
            <div class="desc">请输入个人电脑密码核验身份，未设置请先在小程序「管理我的社群」设置。</div>
            <el-input v-model="password" type="password" :maxlength="128" placeholder="个人电脑密码" />
            <el-button type="primary" :disabled="busy || !password" @click="change('transfer',chair)">发起交接</el-button>
            <el-button link type="primary" @click="chosen = undefined; password = ''">取消</el-button>
          </template>
        </template>
      </div>
      <template v-if="owner">
        <el-input v-model="number" :maxlength="32" placeholder="已入群成员的个人用户编号" />
        <el-button link type="primary" :disabled="busy || !number.trim()" @click="change('appoint')">添加会长管理员</el-button>
      </template>
      <div class="desc">原负责人无法操作时，请由其他会长管理员或组织授权代表向平台提供社群编号、原因、组织归属和授权证明、接收人编号。</div>
    </template>
    <div v-if="busy" class="desc">正在处理…</div>
    <template v-else-if="error"><div class="note">{{ error }}</div><el-button link type="primary" @click="emit('changed')">刷新重试</el-button></template>
    <el-button v-else-if="more" class="link" @click="load">加载更多</el-button>
    <div v-else class="desc">已显示全部</div>
  </div>
</template>
<style scoped>
.sheet{margin-top:24px;border-top:1px solid #dce6e2;padding-top:22px;overflow-wrap:anywhere}.title{font-size:18px;font-weight:600}.desc,.note{color:#62766e;font-size:14px;margin:12px 0}.note{color:#9d410c}.line{line-height:2;margin:14px 0}.el-input{max-width:300px;margin:14px 14px 14px 0}
</style>
