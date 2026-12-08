<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { adminApi, errorMessage, formatDate, type AdminActivity, type ActivityRegistration, type ActivityRegistrationStatusFilter, type ActivityReport } from '../../services/admin'
import { useRequestScope } from '../../services/request-scope'
import ActivityStatus from './ActivityStatus.vue'
import { renderRegistrationTableExport } from './registration-image-export'

const route = useRoute()
const id = String(route.params.id)
const detail = ref<AdminActivity | null>(null)
const detailLoading = ref(false), detailError = ref('')
const report = ref<ActivityReport | null>(null)
const reportLoading = ref(false), reportError = ref('')
const registrations = ref<ActivityRegistration[]>([])
const registrationOffset = ref(0), registrationTotal = ref(0), registrationMore = ref(false)
const registrationLoading = ref(false), registrationError = ref('')
const registrationStatus = ref<ActivityRegistrationStatusFilter>('all')
const appliedRegistrationStatus = ref<ActivityRegistrationStatusFilter>()
const registrationCounts = ref<Partial<Record<typeof registrationStatus.value, number>>>({})
const activeCount = computed(() => registrationCounts.value.active ?? report.value?.activeRegistrations)
const cancelledCount = computed(() => {
  const { all, cancelled } = registrationCounts.value
  if (cancelled !== undefined) return cancelled
  if (all !== undefined && activeCount.value !== undefined && all >= activeCount.value) return all - activeCount.value
  return undefined
})
let requestedRegistrationOffset = 0
const selected = ref<ActivityRegistration | null>(null)
const answersOpen = ref(false)
const beginDetail = useRequestScope(), beginReport = useRequestScope(), beginRegistrations = useRequestScope()
const beginExportOptions = useRequestScope(), beginExport = useRequestScope()
const exportOpen = ref(false)
const exportFormat = ref<'excel' | 'image'>('excel')
const imageExportAvailable = ref(false)
const exportStatus = ref<ActivityRegistrationStatusFilter>('all')
const exportStatusLabels: Record<ActivityRegistrationStatusFilter, string> = { all: '全部', active: '有效报名', cancelled: '已取消' }
const exportOptions = ref<Awaited<ReturnType<typeof adminApi.activityRegistrationExportOptions>>['columns']>([])
const selectedColumns = ref<string[]>([])
const optionsLoading = ref(false)
const optionsError = ref('')
const exporting = ref(false)
const exportError = ref('')
const canOpenExport = computed(() => !registrationLoading.value && appliedRegistrationStatus.value === registrationStatus.value)
const canExport = computed(() => {
  const columns = selectedColumns.value
  return columns.length > 0 && new Set(columns).size === columns.length &&
    columns.every(key => exportOptions.value.some(option => option.key === key))
})

async function loadReport() {
  const current = beginReport()
  reportLoading.value = true
  reportError.value = ''
  try {
    const result = await adminApi.activityReport(id)
    if (current()) report.value = result
  } catch (value) {
    if (current()) reportError.value = errorMessage(value)
  } finally {
    if (current()) reportLoading.value = false
  }
}

async function loadRegistrations(reset = false) {
  if (reset) {
    requestedRegistrationOffset = 0
    appliedRegistrationStatus.value = undefined
    registrationOffset.value = 0
    registrations.value = []
    registrationTotal.value = 0
    registrationMore.value = false
  }
  const target = requestedRegistrationOffset
  const status = registrationStatus.value
  const current = beginRegistrations()
  registrationLoading.value = true
  registrationError.value = ''
  try {
    const result = await adminApi.activityRegistrations(id, target, status)
    if (!current()) return
    registrationOffset.value = target
    registrations.value = result.items
    registrationTotal.value = result.total
    registrationCounts.value[status] = result.total
    registrationMore.value = result.hasMore
    appliedRegistrationStatus.value = status
  } catch (value) {
    if (current()) registrationError.value = errorMessage(value)
  } finally {
    if (current()) registrationLoading.value = false
  }
}
function registrationPage(back: boolean) {
  requestedRegistrationOffset = Math.max(0, registrationOffset.value + (back ? -40 : 40))
  void loadRegistrations()
}
async function load() {
  const current = beginDetail()
  detailLoading.value = true
  detailError.value = ''
  try {
    const activity = await adminApi.activityDetail(id)
    if (!current()) return
    detail.value = activity
    void loadReport()
    void loadRegistrations()
  } catch (value) {
    if (current()) detailError.value = errorMessage(value)
  } finally {
    if (current()) detailLoading.value = false
  }
}
function openAnswers(row: ActivityRegistration) {
  selected.value = row
  answersOpen.value = true
}
async function loadExportOptions() {
  if (!exportOpen.value || optionsLoading.value) return
  const current = beginExportOptions()
  optionsLoading.value = true
  optionsError.value = ''
  try {
    const result = await adminApi.activityRegistrationExportOptions(id)
    if (current()) {
      exportOptions.value = result.columns
      imageExportAvailable.value = result.imageAvailable === true
      if (!imageExportAvailable.value) exportFormat.value = 'excel'
    }
  } catch (value) {
    if (current()) optionsError.value = errorMessage(value)
  } finally {
    if (current()) optionsLoading.value = false
  }
}
function openExport() {
  if (!canOpenExport.value || exportOpen.value || exporting.value || !appliedRegistrationStatus.value) return
  exportFormat.value = 'excel'
  imageExportAvailable.value = false
  exportStatus.value = appliedRegistrationStatus.value
  exportOptions.value = []
  selectedColumns.value = []
  exportError.value = ''
  exportOpen.value = true
  void loadExportOptions()
}
function closeExport() {
  beginExportOptions()
  optionsLoading.value = false
}
function downloadBlob(blob: globalThis.Blob, filename: string) {
  const url = globalThis.URL.createObjectURL(blob)
  const link = globalThis.document.createElement('a')
  link.href = url
  link.download = filename
  globalThis.document.body.append(link)
  try { link.click() }
  finally {
    link.remove()
    globalThis.setTimeout(() => globalThis.URL.revokeObjectURL(url), 1000)
  }
}
async function exportRows() {
  if (!exportOpen.value || optionsLoading.value || exporting.value || !canExport.value) return
  const current = beginExport()
  const format = imageExportAvailable.value && exportFormat.value === 'image' ? 'image' : 'excel'
  const keys = new Set(selectedColumns.value)
  const columns = exportOptions.value.filter(option => keys.has(option.key)).map(option => option.key)
  exporting.value = true
  exportError.value = ''
  try {
    if (format === 'image') {
      const data = await adminApi.exportActivityRegistrationsImageData(id, exportStatus.value, columns)
      if (!current()) return
      const rendered = await renderRegistrationTableExport(data, {
        title: detail.value?.title,
        statusLabel: exportStatusLabels[exportStatus.value],
      })
      if (!current()) return
      if (!rendered.blob.size) throw new Error('导出文件为空，请重试。')
      downloadBlob(rendered.blob, rendered.filename)
      exportOpen.value = false
      ElMessage.success(rendered.pageCount > 1 ? `已开始下载图片压缩包（共 ${rendered.pageCount} 页）` : '已开始下载图片')
    } else {
      const { blob, filename } = await adminApi.exportActivityRegistrations(id, exportStatus.value, columns)
      if (!current()) return
      if (!blob.size) throw new Error('导出文件为空，请重试。')
      downloadBlob(blob, filename)
      exportOpen.value = false
      ElMessage.success('已开始下载 Excel')
    }
  } catch (value) {
    if (current()) exportError.value = errorMessage(value)
  } finally {
    if (current()) exporting.value = false
  }
}
onMounted(load)
</script>

<template>
  <section class="activity-admin">
    <nav
      class="activity-crumb muted"
      aria-label="当前位置"
    >
      <router-link
        class="activity-link"
        :to="{ name: 'activity-list', query: route.query }"
      >
        活动管理
      </router-link>
      <span aria-hidden="true">›</span>
      <router-link
        class="activity-link"
        :to="{ name: 'activity-detail', params: { id }, query: route.query }"
      >
        活动详情
      </router-link>
      <span aria-hidden="true">›</span><span>报名名单</span>
    </nav>
    <header class="activity-page-header">
      <div>
        <h1>报名名单</h1>
        <template v-if="detail">
          <div class="actions">
            <strong>{{ detail.title }}</strong>
            <ActivityStatus :activity="detail" />
          </div>
          <p class="muted registration-context">
            {{ formatDate(detail.startsAt) }} 至 {{ formatDate(detail.endsAt) }} · {{ detail.location }}
          </p>
        </template>
      </div>
      <router-link
        class="el-button"
        :to="{ name: 'activity-detail', params: { id }, query: route.query }"
      >
        返回活动详情
      </router-link>
    </header>
    <div
      v-if="detailError"
      class="panel activity-state"
    >
      <el-alert
        :title="detailError"
        type="error"
        :closable="false"
      />
      <el-button @click="load">
        重试
      </el-button>
    </div>
    <p
      v-if="detailLoading"
      class="panel muted"
      role="status"
    >
      正在加载活动…
    </p>
    <template v-if="detail">
      <div
        v-if="reportError"
        class="panel activity-state"
      >
        <el-alert
          :title="reportError"
          type="error"
          :closable="false"
        />
        <el-button
          :disabled="reportLoading"
          @click="loadReport"
        >
          重试统计
        </el-button>
      </div>
      <p
        v-if="reportLoading && !report"
        class="panel muted"
        role="status"
      >
        正在加载活动统计…
      </p>
      <section
        v-if="report"
        class="panel activity-report registrations-report"
        aria-label="报名与到场统计"
      >
        <div><strong>{{ report.activeRegistrations }}</strong><span>有效报名</span></div>
        <div><strong>{{ report.attendedMembers }}</strong><span>已到场</span></div>
      </section>
      <section
        class="panel activity-table-panel"
        aria-label="报名记录"
      >
        <div class="registration-export-toolbar">
          <el-button :disabled="!canOpenExport || exporting" @click="openExport">导出报名名单</el-button>
        </div>
        <el-tabs
          v-model="registrationStatus"
          class="registration-tabs"
          @tab-change="loadRegistrations(true)"
        >
          <el-tab-pane
            :label="registrationCounts.all === undefined ? '全部' : '全部 ' + registrationCounts.all"
            name="all"
          />
          <el-tab-pane
            :label="activeCount === undefined ? '有效报名' : '有效报名 ' + activeCount"
            name="active"
          />
          <el-tab-pane
            :label="cancelledCount === undefined ? '已取消' : '已取消 ' + cancelledCount"
            name="cancelled"
          />
        </el-tabs>
        <div
          v-if="registrationError"
          class="activity-list-error"
        >
          <el-alert
            :title="registrationError"
            type="error"
            :closable="false"
          />
          <el-button
            :disabled="registrationLoading"
            @click="loadRegistrations()"
          >
            重试
          </el-button>
        </div>
        <el-table
          v-loading="registrationLoading"
          :data="registrations"
          row-key="id"
          :empty-text="registrationError ? '报名名单暂未加载' : '暂无报名记录'"
        >
          <el-table-column
            label="用户 / 编号"
            min-width="162"
          >
            <template #default="{ row }">
              <strong>{{ row.displayName || '—' }}</strong>
              <p class="muted activity-secondary">
                {{ row.memberNumber }}
              </p>
            </template>
          </el-table-column>
          <el-table-column
            prop="contactPhone"
            label="本次联系手机号"
            min-width="150"
          />
          <el-table-column
            label="报名状态"
            min-width="104"
          >
            <template #default="{ row }">
              <el-tag :type="row.status === 'active' ? 'success' : 'warning'">
                {{ row.status === 'active' ? '有效报名' : '已取消' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="到场状态"
            min-width="104"
          >
            <template #default="{ row }">
              <el-tag :type="row.attended ? 'success' : 'info'">
                {{ row.attended ? '已到场' : '未到场' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="报名时间"
            min-width="172"
          >
            <template #default="{ row }">
              {{ formatDate(row.registeredAt) }}
            </template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="108"
            fixed="right"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                @click="openAnswers(row)"
              >
                查看答案
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="pagination activity-pagination">
          <span>共 {{ registrationTotal }} 条 · 第 {{ registrationOffset / 40 + 1 }} 页</span>
          <div class="actions">
            <el-button
              :disabled="registrationLoading || !registrationOffset"
              @click="registrationPage(true)"
            >
              上一页
            </el-button>
            <el-button
              :disabled="registrationLoading || !registrationMore"
              @click="registrationPage(false)"
            >
              下一页
            </el-button>
          </div>
        </div>
        <p class="muted registration-note">
          {{ detail.lifecycle === 'cancelled' ? '活动已取消，原报名记录保留，不计入到场。' : '到场由活动发起人标记。' }}
        </p>
      </section>
    </template>

    <el-dialog
      v-model="exportOpen"
      title="导出报名名单"
      width="min(540px, calc(100vw - 32px))"
      :close-on-click-modal="false"
      :close-on-press-escape="!exporting"
      :show-close="!exporting"
      destroy-on-close
      @close="closeExport"
    >
      <p class="muted export-context">导出「{{ exportStatusLabels[exportStatus] }}」的全部匹配记录，{{ imageExportAvailable ? '请选择导出格式与需要的列。' : '请选择需要的列。' }}</p>
      <div
        v-if="imageExportAvailable"
        class="export-format"
      >
        <span class="export-format-label">导出格式</span>
        <el-radio-group
          v-model="exportFormat"
          aria-label="导出格式"
          :disabled="exporting"
          @change="exportError = ''"
        >
          <el-radio value="excel">Excel</el-radio>
          <el-radio value="image">图片</el-radio>
        </el-radio-group>
      </div>
      <p v-if="optionsLoading" role="status">正在读取可导出列…</p>
      <template v-else-if="optionsError">
        <el-alert class="form-error" :title="optionsError" type="error" :closable="false" />
        <el-button @click="loadExportOptions">重试读取列</el-button>
      </template>
      <p v-else-if="!exportOptions.length" class="muted">暂无可导出的列。</p>
      <el-checkbox-group v-else v-model="selectedColumns" aria-label="导出列" :disabled="exporting" class="export-columns">
        <el-checkbox v-for="column in exportOptions" :key="column.key" :value="column.key">{{ column.label }}</el-checkbox>
      </el-checkbox-group>
      <el-alert v-if="exportError" class="form-error" :title="exportError" type="error" :closable="false" />
      <template #footer>
        <el-button :disabled="exporting" @click="exportOpen = false">取消</el-button>
        <el-button type="primary" :disabled="!canExport || optionsLoading" :loading="exporting" @click="exportRows">{{ imageExportAvailable && exportFormat === 'image' ? '下载图片' : '下载 Excel' }}</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="answersOpen"
      title="自定义报名答案"
      width="540px"
      destroy-on-close
      @closed="selected = null"
    >
      <template v-if="selected">
        <p class="muted registration-context">
          {{ detail?.title }}
        </p>
        <div class="actions answer-identity">
          <strong>{{ selected.displayName || '—' }}</strong>
          <span class="muted">{{ selected.memberNumber }}</span>
          <el-tag :type="selected.status === 'active' ? 'success' : 'warning'">
            {{ selected.status === 'active' ? '有效报名' : '已取消' }}
          </el-tag>
          <el-tag :type="selected.attended ? 'success' : 'info'">
            {{ selected.attended ? '已到场' : '未到场' }}
          </el-tag>
        </div>
        <dl
          v-if="selected.answers.length"
          class="answer-list"
        >
          <div
            v-for="answer in selected.answers"
            :key="answer.questionId"
          >
            <dt>{{ answer.prompt }}</dt>
            <dd>{{ (Array.isArray(answer.answer) ? answer.answer.join('、') : answer.answer) || '—' }}</dd>
          </div>
        </dl>
        <p
          v-else
          class="muted"
        >
          暂无自定义报名答案。
        </p>
        <dl class="answer-times muted">
          <dt>报名</dt><dd>{{ formatDate(selected.registeredAt) }}</dd>
          <template v-if="selected.cancelledAt">
            <dt>取消</dt><dd>{{ formatDate(selected.cancelledAt) }}</dd>
          </template>
          <template v-if="selected.attendedAt">
            <dt>到场</dt><dd>{{ formatDate(selected.attendedAt) }}</dd>
          </template>
        </dl>
      </template>
      <template #footer>
        <el-button
          type="primary"
          @click="answersOpen = false"
        >
          完成
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.registration-context { margin: 5px 0 0; font-size: 13px; }
.registrations-report { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.registration-tabs { padding: 0 16px; }
.registration-tabs :deep(.el-tabs__header) { margin-bottom: 0; }
.registration-tabs :deep(.el-tabs__nav-wrap::after) { background: var(--huiju-border); height: 1px; }
.registration-note { margin: 0; padding: 10px 16px; border-top: 1px solid var(--huiju-border); font-size: 13px; }
.registration-export-toolbar { display: flex; justify-content: flex-end; padding: 12px 16px 0; }
.export-context { margin-top: 0; }
.export-format { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.export-format-label { font-size: 13px; color: var(--el-text-color-regular); }
.export-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 4px 16px; max-height: 280px; overflow: auto; }
.export-columns :deep(.el-checkbox) { height: auto; min-width: 0; margin-right: 0; }
.export-columns :deep(.el-checkbox__label) { white-space: normal; overflow-wrap: anywhere; }
.answer-identity { padding: 12px 0; font-size: 14px; }
.answer-list, .answer-times { margin: 0; }
.answer-list > div, .answer-times { padding: 12px 0; border-top: 1px solid var(--huiju-border); }
.answer-list dt { font-weight: 600; overflow-wrap: anywhere; }
.answer-list dd { margin: 5px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.answer-times { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; }
.answer-times dd { margin: 0; }
</style>
