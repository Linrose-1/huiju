<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'

type Candidate = OfficeTypes['DelegateCandidateDto']
const props = defineProps<{group:string;bottom:number;disabled:boolean}>()
const emit = defineEmits<{pick:[person:OfficeTypes['DelegateDto'] & {communityNumber?:string}]}>()
const search = ref('')
const rows = ref<Candidate[]>([])
const open = ref(false)
const loading = ref(false)
const checking = ref(false)
const more = ref(false)
const error = ref('')
const checkError = ref('')
const canCheckNumber = computed(() => /^[a-zA-Z0-9_-]{1,32}$/.test(search.value.trim()))
let version = 0
let offset = 0
function reset() {
  version++
  offset = 0
  rows.value = []
  open.value = more.value = loading.value = checking.value = false
  error.value = checkError.value = ''
}
function close() {
  reset()
  search.value = ''
}
watch(search, reset, {flush:'sync'})
watch(() => props.group, close, {flush:'sync'})
onUnmounted(() => { version++ })

async function browse(append=false) {
  if (props.disabled || loading.value || checking.value || (append && !more.value)) return
  if (!append) reset()
  const request = ++version
  open.value = loading.value = true
  error.value = checkError.value = ''
  try {
    const page = await api.delegateCandidates(props.group, search.value.trim(), offset)
    if (request !== version) return
    const seen = new Set(rows.value.map(row => row.number))
    rows.value = rows.value.concat(page.items.filter(item => !seen.has(item.number)))
    offset += page.items.length
    more.value = page.hasMore && page.items.length > 0
  } catch (e) {
    if (request === version) error.value = errorMessage(e)
  } finally {
    if (request === version) loading.value = false
  }
}
watch(() => props.bottom, () => {
  if (open.value && more.value && !error.value) void browse(true)
})
async function pick(row?:Candidate) {
  if (props.disabled || loading.value || checking.value || (!row && !canCheckNumber.value)) return
  const request = ++version
  checking.value = true
  checkError.value = ''
  try {
    // 用平台用户编号重新核对，不能将当前社群会员编号用于授权。
    const person = await api.candidate(props.group, row?.number ?? search.value.trim())
    if (request !== version || props.disabled) return
    if (row && (person.number !== row.number || person.name !== row.name)) {
      checkError.value = '成员信息已变化，请重新搜索后选择'
      return
    }
    emit('pick', {...person, communityNumber:row?.communityNumber})
  } catch (e) {
    if (request === version) checkError.value = errorMessage(e)
  } finally {
    if (request === version) checking.value = false
  }
}
</script>

<template>
  <view class="picker">
    <view class="search-line">
      <input
        v-model="search"
        class="search"
        :maxlength="100"
        confirm-type="search"
        placeholder="姓名、会员编号或用户编号"
        @confirm="browse()"
      >
      <button
        class="btn search-btn"
        :disabled="disabled || loading || checking"
        @click="browse()"
      >
        {{ search.trim() ? '搜索' : '选成员' }}
      </button>
    </view>
    <view
      v-if="open || search"
      class="toolbar"
    >
      <button
        v-if="canCheckNumber"
        class="btn direct"
        :disabled="disabled || checking || loading"
        @click="pick()"
      >
        按平台用户编号核对
      </button>
      <text v-else-if="open">可任命的本群成员</text>
      <button
        class="btn"
        @click="close"
      >
        {{ open ? '收起' : '清空' }}
      </button>
    </view>
    <view
      v-if="checkError"
      class="error"
    >
      {{ checkError }}
    </view>
    <view
      v-if="checking"
      class="hint"
    >
      正在核对成员…
    </view>
    <template v-if="open">
      <button
        v-for="row in rows"
        :key="row.number"
        class="btn person"
        :disabled="disabled || checking || loading"
        @click="pick(row)"
      >
        <view class="details">
          <view class="name">{{ row.name }}</view>
          <view>会员编号 {{ row.communityNumber }}</view>
          <view>平台用户编号 {{ row.number }}</view>
        </view>
        <text>选择</text>
      </button>
      <view
        v-if="loading"
        class="hint"
      >
        {{ rows.length ? '正在加载更多…' : '正在查找成员…' }}
      </view>
      <view
        v-else-if="error"
        class="error"
      >
        {{ error }}
        <button
          class="btn retry"
          @click="browse(rows.length > 0)"
        >
          重试
        </button>
      </view>
      <button
        v-else-if="more"
        class="btn next"
        @click="browse(true)"
      >
        加载更多成员
      </button>
      <view
        v-else
        class="hint"
      >
        {{ rows.length ? '已显示全部匹配成员' : '没有匹配的可任命成员，已任命的管理员请在原列表调整' }}
      </view>
    </template>
  </view>
</template>

<style scoped>
.picker{margin:20rpx 0;color:#616d7d;font-size:25rpx;line-height:1.55}
.search-line,.toolbar,.person{display:flex;align-items:center;justify-content:space-between;gap:16rpx}
.search{flex:1;min-width:0;height:84rpx;box-sizing:border-box;border:1rpx solid #d9e0dd;border-radius:14rpx;padding:0 18rpx;font-size:27rpx;color:#172832}
.btn{margin:0;padding:0;min-height:80rpx;display:flex;align-items:center;background:transparent;border-radius:0;font-size:27rpx;line-height:1.5;text-align:left;color:#15533f}
.btn::after{border:0}
.search-btn{background:#15533f;color:#fff;min-height:84rpx;min-width:126rpx;padding:0 18rpx;border-radius:14rpx;justify-content:center}
.toolbar{min-height:80rpx}
.person{border-top:1rpx solid #edf0ee;padding:20rpx 0;width:100%}
.details{flex:1;min-width:0;overflow-wrap:anywhere;color:#616d7d;font-size:25rpx}
.name{color:#172832;font-size:30rpx;font-weight:650;margin-bottom:4rpx}
.error{color:#b14e32;background:#fff1ec;padding:12rpx 16rpx;border-radius:12rpx}
.hint,.next{padding:14rpx 0;text-align:center;justify-content:center}
</style>
