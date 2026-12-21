<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { officeApi, officeError as errorMessage, type OfficeTypes } from '../../services/office'
type Item = OfficeTypes['JoinItem']
const props = defineProps<{group:string; token:string}>()
const api = officeApi(props.token)
const ask = (content:string) => ElMessageBox.confirm(content,'处理入群申请',{ confirmButtonText:'确认', cancelButtonText:'取消' }).then(()=>true,()=>false)
const beijingTime = (value:string) => new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16).replace('T',' ')
const busy = ref(false), more = ref(false), rows = ref<Item[]>([]), error = ref('')
let generation = 0
async function load(append = false) {
  if (append && (!more.value || busy.value)) return
  const id = ++generation
  busy.value = true
  error.value = ''
  if (!append) { rows.value = []; more.value = false }
  try {
    const result = await api.joinQueue(props.group, rows.value.length)
    if (generation!==id) return
    rows.value.push(...result.items.filter(item=>!rows.value.some(r=>r.id===item.id)))
    more.value = result.hasMore
  } catch(e) { if (generation===id) error.value=errorMessage(e) }
  finally { if (generation===id) busy.value=false }
}
async function decide(item:Item, approve:boolean) {
  if (busy.value) return
  const id = generation
  busy.value = true
  try {
    if (!await ask((approve?'通过':'拒绝') + item.name + '（' + item.number + '）的入群申请？') || generation!==id) return
    await api.decideJoin(props.group,item.id,approve)
    if (generation!==id) return
    ElMessage.success('已处理申请')
    await load()
  } catch (e) { if (generation===id) error.value = errorMessage(e) }
  finally { if (generation===id) busy.value=false }
}
watch(()=>props.group,()=>load())
onMounted(()=>load())
onUnmounted(()=>{ generation++ })
</script>
<template>
  <div class="sheet">
    <div class="title">入群审核</div>
    <div class="desc">通过后成为普通成员，不授予在册资格。</div>
    <div v-for="item in rows" :key="item.id" class="entry">
      <div>{{ item.name }} · {{ item.number }}</div>
      <div class="desc">{{ beijingTime(item.createdAt) }} · {{ item.invited ? '受邀申请' : '自主申请' }}</div>
      <el-button link type="primary" class="link" :disabled="busy" @click="decide(item,true)">通过</el-button>
      <el-button link type="primary" class="link" :disabled="busy" @click="decide(item,false)">拒绝</el-button>
    </div>
    <div v-if="busy" class="desc">正在处理…</div>
    <div v-else-if="error" class="note">{{ error }}</div>
    <div v-else-if="!rows.length" class="desc">暂无待审申请</div>
    <div v-else-if="!more" class="desc">已显示全部待审申请</div>
    <el-button link type="primary" v-if="more" class="link" :disabled="busy" @click="load(true)">{{ error ? '重试加载' : '加载更多' }}</el-button>
    <el-button link type="primary" class="link" :disabled="busy" @click="load()">刷新申请</el-button>
  </div>
</template>
<style scoped>
.sheet{margin-top:24px;padding:22px 0;border-top:1px solid #dce6e2}.title{font-size:18px;font-weight:600}.desc,.note{font-size:14px;color:#65756c;margin:12px 0}.note{color:#a45021}.entry{margin-bottom:18px}
</style>
