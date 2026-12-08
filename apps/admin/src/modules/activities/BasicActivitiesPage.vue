<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { adminApi, errorMessage, formatDate, isBasicAdmin } from '../../services/admin'
import { useRequestScope } from '../../services/request-scope'

type Activity = Awaited<ReturnType<typeof adminApi.activitySummary>>['items'][number]
const statusLabels: Record<Activity['status'], string> = { published: '已发布', cancelled: '已取消', removed: '已下架' }
const pageSize = 20
const activities = ref<Activity[]>([])
const offset = ref(0)
const hasMore = ref(false)
const loading = ref(false)
const error = ref('')
const begin = useRequestScope()
let requestedOffset = 0

async function load(target = requestedOffset) {
  if (loading.value || !isBasicAdmin.value) return
  const current = begin()
  requestedOffset = target
  loading.value = true
  error.value = ''
  try {
    const result = await adminApi.activitySummary(target, pageSize)
    if (!current()) return
    activities.value = result.items
    offset.value = target
    hasMore.value = result.hasMore
  } catch (value) {
    if (current()) error.value = errorMessage(value)
  } finally {
    if (current()) loading.value = false
  }
}

onMounted(() => load())
</script>

<template>
  <section v-if="isBasicAdmin">
    <h1>活动汇总</h1>
    <div class="panel">
      <el-alert v-if="error" class="form-error" type="error" :title="error" :closable="false" />
      <div class="toolbar">
        <el-button :loading="loading" @click="load(error ? undefined : offset)">
          {{ error ? '重试' : '刷新' }}
        </el-button>
      </div>
      <el-table v-loading="loading" :data="activities" row-key="id" :empty-text="error ? '活动读取失败' : '暂无活动'">
        <el-table-column prop="title" label="活动名称" min-width="180" />
        <el-table-column label="状态" width="100">
          <template #default="{ row }">{{ statusLabels[row.status as Activity['status']] }}</template>
        </el-table-column>
        <el-table-column label="活动时间" min-width="176">
          <template #default="{ row }">
            <div>{{ formatDate(row.startsAt) }}</div>
            <div class="muted">至 {{ formatDate(row.endsAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column prop="registrationCount" label="报名人数" width="110" align="right" />
        <el-table-column prop="attendanceCount" label="到场人数" width="110" align="right" />
      </el-table>
      <div v-if="offset || hasMore" class="pagination">
        <span>第 {{ offset / pageSize + 1 }} 页</span>
        <el-button :disabled="loading || offset === 0" @click="load(offset - pageSize)">上一页</el-button>
        <el-button :disabled="loading || !hasMore" @click="load(offset + pageSize)">下一页</el-button>
      </div>
    </div>
  </section>
</template>
