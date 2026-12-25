<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import { useSessionStore } from '@/stores/session'
import { money } from './office-summary'
import { feeTasks } from './work-menu'

const props = defineProps<{group:string; permissions:string[]}>()
const emit = defineEmits<{open:[panel:string, target:string, section:string]}>()
const session = useSessionStore()
const epoch = session.epoch
const can = (key:string) => epoch === session.epoch && props.permissions.includes(key)
const tasks = computed(() => feeTasks.filter(task => can(task.key)))
const setting = ref<{mode:string; amount:string; method:string} | null>()
const total = ref<number>()
const settingError = ref(''), countError = ref('')
const readingSetting = ref(false), readingCount = ref(false)
let generation = 0
let timer: ReturnType<typeof globalThis.setInterval> | undefined

function open(key:string) {
  if (!can(key)) return
  emit('open', key === 'fees.review' ? 'review' : 'fees', '', key)
}
async function loadSetting() {
  if (!can('fees.settings') || readingSetting.value) return
  const id = generation
  readingSetting.value = true
  settingError.value = ''
  try {
    const page = await api.officeWork(props.group, {section:'fees.settings', offset:0, limit:1})
    if (id !== generation) return
    const row = page.items[0]
    if (!row) { setting.value = null; return }
    const [mode, amount, instructions] = row.cells
    if (mode === '免费') {
      setting.value = {mode:'免费入会', amount:'免会费', method:'无需收款'}
    } else if (mode === '收费' && amount && /^\d+(\.\d{1,2})?$/.test(amount) && Number(amount) > 0) {
      // 该接口的金额单位是元，收款码不包含支付渠道信息。
      const method = page.qr ? '线下收款码' : instructions?.trim() ? '线下收款（见说明）' : '未设置'
      setting.value = {mode:'收费入会', amount:money(amount) + ' / 人', method}
    } else {
      settingError.value = '会费设置数据不完整'
    }
  } catch (e) {
    if (id === generation) settingError.value = errorMessage(e)
  } finally {
    if (id === generation) readingSetting.value = false
  }
}
async function loadCount() {
  if (!can('fees.review') || readingCount.value) return
  const id = generation
  readingCount.value = true
  countError.value = ''
  try {
    const page = await api.officeWork(props.group, {section:'fees.review', offset:0, limit:1})
    if (id !== generation) return
    total.value = page.total ?? (page.hasMore ? undefined : page.items.length)
    if (total.value === undefined) countError.value = '暂时无法获取待审核数量'
  } catch (e) {
    if (id === generation) {
      total.value = undefined
      countError.value = errorMessage(e)
    }
  } finally {
    if (id === generation) readingCount.value = false
  }
}
function reset() {
  generation++
  globalThis.clearInterval(timer)
  setting.value = total.value = undefined
  settingError.value = countError.value = ''
  readingSetting.value = readingCount.value = false
}
watch([() => props.group, () => props.permissions.join(','), () => session.epoch], () => {
  reset()
  if (can('fees.settings')) void loadSetting()
  if (can('fees.review')) {
    void loadCount()
    timer = globalThis.setInterval(() => { if (!countError.value) void loadCount() }, 15000)
  }
}, { immediate:true })
onUnmounted(reset)
</script>

<template>
  <view class="inner">
    <template v-if="can('fees.settings')">
      <view class="heading">会费设置</view>
      <view v-if="settingError" class="warn">
        {{settingError}}<button class="link" @click="loadSetting">重新加载会费设置</button>
      </view>
      <view v-else-if="readingSetting" class="block loading">正在读取会费设置…</view>
      <view v-else class="block">
        <button v-if="setting" class="jump summary" hover-class="pressed" @click="open('fees.settings')">
          <view class="main">
            <view class="line"><text>入会方式</text><text class="value">{{setting.mode}}</text></view>
            <view class="line"><text>会费标准</text><text class="value amount">{{setting.amount}}</text></view>
            <view class="line"><text>收款方式</text><text class="value">{{setting.method}}</text></view>
          </view>
          <image class="arrow edit" src="/static/self-ui/right.png"/>
        </button>
        <button v-else class="jump setup" hover-class="pressed" @click="open('fees.settings')">
          <view class="main">
            <view class="strong">尚未设置入会方式</view>
            <view class="sub">设置免费或收费入会后，成员即可申请成为在册会员</view>
          </view>
          <text class="next">去设置</text><image class="arrow" src="/static/self-ui/right.png"/>
        </button>
      </view>
    </template>
    <template v-if="tasks.length">
      <view class="heading">日常管理</view>
      <view class="block divided list">
        <button v-for="task in tasks" :key="task.key" class="jump task" hover-class="pressed" @click="open(task.key)">
          <image class="task-icon" :src="'/static/self-ui/'+task.icon+'.png'" mode="aspectFit"/>
          <view class="main">
            <view class="strong">{{task.label}}</view>
            <view class="sub">{{task.hint}}</view>
          </view>
          <template v-if="task.key==='fees.review'">
            <text v-if="total" class="pending">{{total}} 待办</text>
            <text v-else-if="total===0" class="quiet">暂无待办</text>
            <text v-else class="quiet">—</text>
          </template>
          <image class="arrow" src="/static/self-ui/right.png"/>
        </button>
      </view>
      <view v-if="countError" class="warn">
        {{countError}}<button class="link" @click="loadCount">重新加载待办数量</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
@import './office-scenes.css';
@import './office-tasks.css';
.summary,.setup,.loading{padding:26rpx 28rpx}
.summary{align-items:flex-start;font-size:28rpx;color:#616d7d;font-weight:400}
.summary .line+.line{margin-top:22rpx}
.value{color:#172832;font-weight:600;text-align:right}
.amount,.next{color:#15533f}
.edit{margin-top:9rpx}
.quiet,.loading{color:#616d7d;font-size:25rpx;font-weight:400}
.pending{background:#edf5f1;color:#15533f;font-size:25rpx;font-weight:600;border-radius:10rpx;padding:6rpx 14rpx}
</style>
