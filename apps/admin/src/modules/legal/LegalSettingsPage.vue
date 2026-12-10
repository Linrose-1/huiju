<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { AdminRequestError, errorMessage, isSuperAdmin, session } from '../../services/admin'
import { historyPageSize, legalApi, type LegalDocuments, type LegalHistory, type LegalInput } from '../../services/legal'
import { useRequestScope } from '../../services/request-scope'

const sections = [{ key: 'termsBody', title: '用户协议' }, { key: 'privacyBody', title: '隐私政策' }] as const
type Field = typeof sections[number]['key']
type Draft = LegalInput & { originalTerms: string; originalPrivacy: string }
const current = ref<LegalDocuments>()
const draft = ref<Draft>()
const recoverable = ref<Draft>()
const active = ref<Field>('termsBody')
const busy = ref(false)
const saving = ref(false)
const conflict = ref(false)
const error = ref('')
const draftNotice = ref('')
const preview = ref(false)
const history = ref<LegalHistory>()
const viewed = ref<LegalHistory['items'][number]>()
const historyError = ref('')
const historyBusy = ref(false)
const offset = ref(0)
const requestedOffset = ref(0)
const newRequest = useRequestScope()
const newHistoryRequest = useRequestScope()
const storageKey = computed(() => 'huiju:legal-draft:' + session.account?.id)
const canEdit = computed(() => session.account?.role === 'operator' || isSuperAdmin.value)
const changed = computed(() => !!draft.value && (draft.value.termsBody !== draft.value.originalTerms || draft.value.privacyBody !== draft.value.originalPrivacy))
const canPreview = computed(() => canEdit.value && !!draft.value && !!current.value && !busy.value && !saving.value && !conflict.value && !recoverable.value
  && sections.every(({ key }) => draft.value![key].trim() && draft.value![key].length <= 20000))
const canPublish = computed(() => canPreview.value && isSuperAdmin.value && !changed.value && !!current.value?.draft)
const reviewedVersion = computed(() => !!draft.value && (current.value?.terms.version !== draft.value.baseVersion
  || (current.value?.draft?.draftVersion ?? null) !== draft.value.draftVersion))

function fresh(value: LegalDocuments): Draft {
  const termsBody = value.draft?.termsBody ?? (value.development ? '' : value.terms.body)
  const privacyBody = value.draft?.privacyBody ?? (value.development ? '' : value.privacy.body)
  return { termsBody, privacyBody, baseVersion: value.terms.version, draftVersion: value.draft?.draftVersion ?? null,
    originalTerms: termsBody, originalPrivacy: privacyBody }
}
function persist() {
  try {
    if (changed.value) globalThis.localStorage.setItem(storageKey.value, JSON.stringify(draft.value))
    else globalThis.localStorage.removeItem(storageKey.value)
    draftNotice.value = ''
  } catch { draftNotice.value = '浏览器无法保存本机草稿，请在离开前另存正文。' }
}
function readDraft() {
  try {
    const raw = globalThis.localStorage.getItem(storageKey.value)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (saved && (saved.draftVersion === null || typeof saved.draftVersion === 'string')
        && ['baseVersion', 'termsBody', 'privacyBody', 'originalTerms', 'originalPrivacy'].every(key => typeof saved[key] === 'string')) return saved as Draft
  } catch { draftNotice.value = '本机草稿无法读取。' }
}
function chooseDraft(restore: boolean) {
  if (!recoverable.value || !current.value) return
  if (restore) {
    draft.value = recoverable.value
    conflict.value = reviewedVersion.value
  }
  recoverable.value = undefined
  persist()
}
function edit(key: Field, value: string) {
  if (!draft.value) return
  draft.value[key] = value
  persist()
}
async function load(keepInput = false) {
  if (!canEdit.value || busy.value) return
  const valid = newRequest()
  busy.value = true; error.value = ''
  try {
    const value = await legalApi.current()
    if (!valid()) return
    current.value = value
    if (!keepInput) { draft.value = fresh(value); recoverable.value = readDraft() }
  } catch (e) { if (valid()) error.value = errorMessage(e) }
  finally { if (valid()) busy.value = false }
}
function useCurrentVersion() {
  if (!current.value || !draft.value || !reviewedVersion.value) return
  const latest = fresh(current.value)
  const previous = draft.value
  draft.value = {
    ...latest,
    termsBody: previous.termsBody === previous.originalTerms ? latest.termsBody : previous.termsBody,
    privacyBody: previous.privacyBody === previous.originalPrivacy ? latest.privacyBody : previous.privacyBody,
  }
  conflict.value = false; error.value = ''
  persist()
}
async function publish() {
  if (!preview.value || !canPublish.value || !draft.value || !current.value?.draft) return
  const valid = newRequest()
  saving.value = true; error.value = ''
  try {
    const value = await legalApi.publish({ baseVersion: draft.value.baseVersion, draftVersion: current.value.draft.draftVersion })
    if (!valid()) return
    current.value = value; draft.value = fresh(value); preview.value = false
    persist()
    ElMessage.success('新版本已发布')
    void loadHistory(0, true)
  } catch (e) {
    if (!valid()) return
    preview.value = false
    if (e instanceof AdminRequestError && e.status === 409) conflict.value = true
    error.value = errorMessage(e)
  } finally { if (valid()) saving.value = false }
}
async function saveDraft() {
  if (!canPreview.value || !changed.value || !draft.value) return
  const valid = newRequest()
  const { baseVersion, draftVersion, termsBody, privacyBody } = draft.value
  saving.value = true; error.value = ''
  try {
    const value = await legalApi.saveDraft({ baseVersion, draftVersion, termsBody: termsBody.trim(), privacyBody: privacyBody.trim() })
    if (!valid()) return
    current.value = value; draft.value = fresh(value); persist()
    ElMessage.success('草稿已保存，可由超级管理员发布')
  } catch (e) {
    if (!valid()) return
    if (e instanceof AdminRequestError && e.status === 409) conflict.value = true
    error.value = errorMessage(e)
  } finally { if (valid()) saving.value = false }
}
async function loadHistory(target = requestedOffset.value, refresh = false) {
  if (!canEdit.value || (!refresh && historyBusy.value && target === requestedOffset.value)) return
  const valid = newHistoryRequest()
  requestedOffset.value = target; historyBusy.value = true; historyError.value = ''
  try {
    const value = await legalApi.history(target)
    if (valid()) { history.value = value; offset.value = target }
  } catch (e) { if (valid()) historyError.value = errorMessage(e) }
  finally { if (valid()) historyBusy.value = false }
}
watch(() => [session.epoch, canEdit.value], () => {
  current.value = undefined; draft.value = undefined; recoverable.value = undefined; history.value = undefined; viewed.value = undefined
  busy.value = false; saving.value = false; preview.value = false; conflict.value = false
  historyBusy.value = false; error.value = ''; historyError.value = ''; draftNotice.value = ''; offset.value = 0
  if (canEdit.value) { void load(); void loadHistory(0) }
}, { immediate: true })
</script>

<template>
  <section
    v-if="canEdit"
    class="legal-page"
  >
    <h1>协议管理</h1>
    <section class="panel">
      <header class="section-header">
        <h2>{{ current?.draft ? '待发布草稿' : '协议正文' }}</h2>
        <span
          v-if="current"
          class="meta"
        >{{ current.development ? '尚未发布正式版本' : '当前版本 ' + current.terms.version }}
          <el-button
            link
            :disabled="busy || saving || changed || !!recoverable || conflict"
            @click="load()"
          >重新读取</el-button>
        </span>
      </header>
      <p
        v-if="busy"
        role="status"
      >
        正在读取当前版本…
      </p>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
      />
      <el-button
        v-if="error && !current"
        :loading="busy"
        @click="load()"
      >
        重试
      </el-button>
      <template v-if="current && draft">
        <p
          v-if="current.draft"
          class="meta"
        >
          草稿由 {{ current.draft.editorName }} 保存于 {{ new Date(current.draft.editedAt).toLocaleString('zh-CN', { hour12: false }) }}
        </p>
        <div
          v-if="recoverable"
          class="notice"
          role="status"
        >
          <span>发现此账号保存在本机的未发布草稿，是否恢复？</span>
          <el-button @click="chooseDraft(false)">
            丢弃草稿
          </el-button>
          <el-button
            type="primary"
            @click="chooseDraft(true)"
          >
            恢复草稿
          </el-button>
        </div>
        <div
          v-if="conflict"
          class="notice"
        >
          <p>其他管理员已更新协议。请核对最新正文，再继续编辑。</p>
          <el-button
            v-if="!reviewedVersion"
            :loading="busy"
            @click="load(true)"
          >
            读取最新版本
          </el-button>
          <template v-else>
            <details
              v-for="item in sections"
              :key="item.key"
            >
              <summary>查看最新{{ item.title }}</summary>
              <p class="document">
                {{ fresh(current)[item.key] }}
              </p>
            </details>
            <el-button @click="useCurrentVersion">
              以最新版本为基础，保留我的修改
            </el-button>
          </template>
        </div>
        <el-tabs v-model="active">
          <el-tab-pane
            v-for="item in sections"
            :key="item.key"
            :label="item.title"
            :name="item.key"
          >
            <el-input
              :model-value="draft[item.key]"
              type="textarea"
              :rows="12"
              maxlength="20000"
              show-word-limit
              :aria-label="item.title + '正文'"
              :placeholder="'请输入正式' + item.title + '正文'"
              :disabled="saving || !!recoverable || busy"
              @update:model-value="edit(item.key, $event)"
            />
          </el-tab-pane>
        </el-tabs>
        <div class="actions">
          <el-button
            :type="changed ? 'primary' : 'default'"
            :loading="saving && !preview"
            :disabled="!canPreview || !changed"
            @click="saveDraft"
          >
            保存草稿
          </el-button>
          <el-button
            :type="canPublish ? 'primary' : 'default'"
            :disabled="!canPreview"
            @click="preview = true"
          >
            {{ canPublish ? '预览并发布' : '预览正文' }}
          </el-button>
          <span
            class="meta"
            role="status"
          >{{ draftNotice || (changed && !recoverable ? '草稿已保存在本机' : '') }}</span>
        </div>
      </template>
    </section>

    <section
      class="panel"
      aria-label="发布历史"
    >
      <header class="section-header">
        <h2>发布历史</h2>
      </header>
      <div
        v-if="historyError"
        role="alert"
      >
        {{ historyError }} <el-button
          link
          @click="loadHistory()"
        >
          重试
        </el-button>
      </div>
      <p
        v-if="historyBusy"
        role="status"
      >
        正在读取发布记录…
      </p>
      <el-table
        v-if="history"
        :data="history.items"
        empty-text="暂无发布记录"
      >
        <el-table-column
          prop="version"
          label="版本"
          min-width="140"
        />
        <el-table-column
          prop="publisherName"
          label="发布人"
          min-width="100"
        />
        <el-table-column
          label="发布时间"
          min-width="160"
        >
          <template #default="{ row }">
            {{ new Date(row.publishedAt).toLocaleString('zh-CN', { hour12: false }) }}
          </template>
        </el-table-column>
        <el-table-column width="70">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              @click="viewed = row"
            >
              查看
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <div
        v-if="history && (history.hasMore || offset)"
        class="actions"
      >
        <el-button
          :disabled="historyBusy || !offset"
          @click="loadHistory(offset - historyPageSize)"
        >
          上一页
        </el-button>
        <span>第 {{ Math.floor(offset / historyPageSize) + 1 }} 页</span>
        <el-button
          :disabled="historyBusy || !history.hasMore"
          @click="loadHistory(offset + historyPageSize)"
        >
          下一页
        </el-button>
      </div>
    </section>

    <el-dialog
      v-model="preview"
      title="协议预览"
      width="min(720px, 94vw)"
      :show-close="!saving"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
    >
      <template v-if="draft">
        <p v-if="isSuperAdmin && !changed && current?.draft">
          确认发布后，小程序将展示以下两份正文，用户需要同意新版协议后才能继续受影响的操作。
        </p>
        <div
          v-for="item in sections"
          :key="item.key"
        >
          <h3>{{ item.title }}</h3><p class="document">
            {{ draft[item.key].trim() }}
          </p>
        </div>
      </template>
      <template #footer>
        <el-button
          :disabled="saving"
          @click="preview = false"
        >
          返回编辑
        </el-button><el-button
          v-if="isSuperAdmin && !changed && current?.draft"
          type="primary"
          :loading="saving"
          @click="publish"
        >
          确认发布
        </el-button>
      </template>
    </el-dialog>
    <el-dialog
      :model-value="!!viewed"
      title="历史版本"
      width="min(720px, 94vw)"
      @update:model-value="viewed = undefined"
    >
      <template v-if="viewed">
        <p class="meta">
          {{ viewed.version }} · {{ viewed.publisherName }}
        </p>
        <div
          v-for="item in sections"
          :key="item.key"
        >
          <h3>{{ item.title }}</h3><p class="document">
            {{ viewed[item.key] }}
          </p>
        </div>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.legal-page{display:grid;max-width:1060px;gap:18px}
h1,h2,h3{margin:0}
h2{font-size:18px}
h3{font-size:16px;margin:18px 0 6px}
.section-header,.actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.section-header{justify-content:space-between;margin-bottom:12px}
.meta{font-size:13px;color:#536961;overflow-wrap:anywhere}
.actions{margin-top:16px}
.notice{margin:12px 0;padding:14px;background:#fff6e4;border-radius:6px}
.notice p{margin:0 0 8px}
.notice details{margin:12px 0}
.document{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.75}
</style>
