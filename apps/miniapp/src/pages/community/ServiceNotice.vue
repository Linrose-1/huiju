<script setup lang="ts">
import { computed } from 'vue'
import type { OfficeList } from '@/services/api/types'

const props = defineProps<{ row: OfficeList['items'][number] }>()
const emit = defineEmits<{ plan: [] }>()
const restriction = computed(() => props.row.restriction)
const archived = computed(() => restriction.value?.status === '已归档')
const canManage = computed(() => props.row.role === 'chair' && props.row.permissions.includes('board.entry'))
</script>

<template>
  <view
    v-if="restriction"
    class="service-notice"
  >
    <view class="message">
      <view class="reason">{{ restriction.cause }} · {{ archived ? '社群已归档' : '保留期内仅可查看' }}</view>
      <view v-if="archived">已过自助恢复期限，请由负责人申请恢复。</view>
      <view v-else>保留至 {{ restriction.until }}（含当天）。{{ canManage ? '可按原权限查询历史数据。' : '请联系负责人或会长管理员重新开通。' }}</view>
    </view>
    <button
      v-if="canManage"
      class="service-action"
      @click="emit('plan')"
    >
      {{ archived ? '查看恢复' : '重新开通' }}
    </button>
  </view>
</template>

<style scoped>
.service-notice { display:flex; align-items:center; gap:16rpx; margin:14rpx 0 22rpx; padding:18rpx 22rpx; background:#fff1ec; border-radius:14rpx; font-size:25rpx; line-height:1.55; color:#616d7d }
.message { flex:1; min-width:0 }
.reason { color:#b14e32; font-size:28rpx; font-weight:600; margin-bottom:4rpx }
.service-action { flex:none; padding:0 19rpx; min-height:80rpx; font-size:26rpx; line-height:80rpx; color:#fff; background:#15533f; border-radius:14rpx }
.service-action::after { border:0 }
</style>
