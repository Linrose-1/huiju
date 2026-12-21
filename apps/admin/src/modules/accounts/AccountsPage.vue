<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { adminApi, adminRoleLabels, errorMessage, formatDate, isSuperAdmin, type AdminAccount, type EditableAdminRole } from '../../services/admin'
import { useRequestScope } from '../../services/request-scope'

const items = ref<AdminAccount[]>([])
const offset = ref(0), hasMore = ref(false)
let requestedOffset = 0
const loading = ref(false)
const error = ref('')
const dialogOpen = ref(false)
const action = ref<'create' | 'password' | 'status' | 'role'>('create')
const target = ref<AdminAccount | null>(null)
const username = ref('')
const displayName = ref('')
const password = ref('')
const role = ref<EditableAdminRole>('operator')
const dialogError = ref('')
const submitting = ref(false)
const begin = useRequestScope()
const needsPassword = computed(() => action.value === 'create' || action.value === 'password')
const submitLabel = computed(() => {
  if (action.value === 'create') return '开通'
  if (action.value === 'password') return '重置'
  if (action.value === 'role') return '变更'
  return target.value?.active ? '停用' : '启用'
})
const dialogTitle = computed(() => action.value === 'role' ? '变更账号角色' : action.value === 'password' ? '重置后台密码' : `${submitLabel.value}运营账号`)
const roleLabel = (value: AdminAccount['role']) => adminRoleLabels[value]
async function load() {
  if (!isSuperAdmin.value || submitting.value) return
  const targetOffset = requestedOffset
  const current = begin()
  loading.value = true
  error.value = ''
  try { const result = await adminApi.accounts(targetOffset); if (current()) { offset.value = targetOffset; items.value = result.items; hasMore.value = result.hasMore } }
  catch (value) { if (current()) error.value = errorMessage(value) }
  finally { if (current()) loading.value = false }
}
type Access = NonNullable<AdminAccount['openingAccess']>
const accessNames = { none:'不开放',status:'只查进度',review:'审核申请' }
async function authorize(row: AdminAccount, access: Access) {
  if (!isSuperAdmin.value || submitting.value || loading.value || row.role === 'super_admin' || row.openingAccess === access) return
  const current = begin()
  submitting.value = true
  error.value = ''
  try {
    const ok = await ElMessageBox.confirm('将「'+row.displayName+'」的开户权限设为「'+accessNames[access]+'」？只影响平台开户工作。','确认平台授权',
      {confirmButtonText:'确认',cancelButtonText:'取消'}).then(()=>true,()=>false)
    if (!ok || !current()) return
    const result = await adminApi.openingAccess(row.id,{ role:row.role,expected:row.openingAccess ?? 'none',access })
    if (current()) { Object.assign(row,result); ElMessage.success('平台权限已更新') }
  } catch(e) { if (current()) error.value = errorMessage(e) }
  finally { if (current()) submitting.value=false }
}
function changePage(back: boolean) {
  if (loading.value || submitting.value || (back ? !offset.value : !hasMore.value)) return
  requestedOffset = Math.max(0, offset.value + (back ? -20 : 20)); void load()
}
function open(next: typeof action.value, account: AdminAccount | null = null) {
  if (!isSuperAdmin.value || submitting.value || loading.value || (next !== 'create' && (!account || account.role === 'super_admin'))) return
  action.value = next
  target.value = account
  username.value = ''
  displayName.value = ''
  password.value = ''
  role.value = account?.role === 'basic' ? 'basic' : 'operator'
  dialogError.value = ''
  dialogOpen.value = true
}
async function submit() {
  if (!isSuperAdmin.value || submitting.value) return
  if (action.value === 'create' && (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username.value) || !displayName.value.trim())) {
    dialogError.value = '请填写显示名称；账号需为 3–64 位小写字母、数字、点、下划线或短横线，以字母或数字开头。'; return
  }
  if (needsPassword.value && (password.value.length < 12 || password.value.length > 128 || !/[a-zA-Z]/.test(password.value) || !/[0-9]/.test(password.value))) {
    dialogError.value = '密码需为 12–128 位，包含字母和数字。'; return
  }
  if (action.value !== 'create' && (!target.value || target.value.role === 'super_admin')) return
  if (action.value === 'role' && role.value === target.value?.role) return
  const current = begin()
  submitting.value = true
  dialogError.value = ''
  try {
    if (action.value === 'create') await adminApi.createAccount(username.value, displayName.value.trim(), password.value, role.value)
    else if (action.value === 'password' && target.value) await adminApi.resetPassword(target.value.id, password.value)
    else if (action.value === 'role' && target.value) await adminApi.accountRole(target.value.id, role.value)
    else if (target.value) await adminApi.accountStatus(target.value.id, !target.value.active)
    if (!current()) return
    const success = {
      create: '运营账号已开通，请安全告知本人密码。',
      password: '密码已重置，该账号可使用新密码重新登录。',
      role: '账号角色已变更，请通知对方重新登录。',
      status: '账号状态已更新。',
    }
    ElMessage.success(success[action.value])
    dialogOpen.value = false
    password.value = ''
  } catch (value) { if (current()) dialogError.value = errorMessage(value) }
  finally { if (current()) submitting.value = false }
  if (current() && !dialogOpen.value) { if (action.value === 'create') requestedOffset = 0; await load() }
}
onMounted(load)
</script>

<template>
  <section v-if="isSuperAdmin">
    <h1>运营账号</h1>
    <p class="page-description">
      为受信任的内部工作人员开通账号，管理角色、密码和使用状态。
    </p>
    <div class="panel">
      <div class="toolbar">
        <span class="muted">后台账号与小程序会员身份独立</span><div class="actions">
          <el-button
            :disabled="loading || submitting"
            @click="load"
          >
            刷新
          </el-button><el-button
            type="primary"
            :disabled="loading || submitting"
            @click="open('create')"
          >
            开通运营账号
          </el-button>
        </div>
      </div>
      <el-alert
        v-if="error"
        class="form-error"
        :title="error"
        type="error"
        :closable="false"
      />
      <el-table
        v-loading="loading"
        :data="items"
        row-key="id"
        empty-text="暂无后台账号"
      >
        <el-table-column
          prop="displayName"
          label="名称"
          min-width="140"
        />
        <el-table-column
          prop="username"
          label="账号"
          min-width="150"
        />
        <el-table-column
          label="角色"
          width="140"
        >
          <template #default="{ row }">
            {{ roleLabel(row.role) }}
          </template>
        </el-table-column>
        <el-table-column label="平台开户权限" min-width="155">
          <template #default="{row}">
            <span v-if="row.role==='super_admin'">全部开户管理</span>
            <el-select v-else :model-value="row.openingAccess || 'none'" :disabled="submitting || loading" aria-label="开户权限" @change="authorize(row,$event)">
              <el-option label="不开放" value="none" />
              <el-option label="只查进度" value="status" />
              <el-option v-if="row.role==='operator'" label="审核申请" value="review" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column
          label="状态"
          min-width="160"
        >
          <template #default="{ row }">
            <el-tag :type="row.active ? 'success' : 'info'">
              {{ row.active ? '启用中' : '已停用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="开通时间"
          min-width="180"
        >
          <template #default="{ row }">
            {{ formatDate(row.createdAt) }}
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="260"
          fixed="right"
        >
          <template #default="{ row }">
            <template v-if="row.role !== 'super_admin'">
              <el-button text :disabled="submitting || loading" @click="open('role', row)">变更角色</el-button>
              <el-button
                text
                :disabled="submitting || loading"
                @click="open('password', row)"
              >
                重置密码
              </el-button><el-button
                text
                :type="row.active ? 'danger' : 'primary'"
                :disabled="submitting || loading"
                @click="open('status', row)"
              >
                {{ row.active ? '停用' : '启用' }}
              </el-button>
            </template><span
              v-else
              class="muted"
            >由部署维护人员管理</span>
          </template>
        </el-table-column>
      </el-table>
      <div class="pagination">
        <span>第 {{ offset / 20 + 1 }} 页</span><el-button
          :disabled="loading || submitting || !offset"
          @click="changePage(true)"
        >
          上一页
        </el-button><el-button
          :disabled="loading || submitting || !hasMore"
          @click="changePage(false)"
        >
          下一页
        </el-button>
      </div>
    </div>
    <el-dialog
      v-model="dialogOpen"
      :title="dialogTitle"
      width="520px"
      :close-on-click-modal="false"
      :close-on-press-escape="!submitting"
      :show-close="!submitting"
      destroy-on-close
      @closed="password = ''; target = null"
    >
      <p v-if="target">
        <strong>{{ target.displayName }}</strong> · {{ target.username }}
      </p>
      <p
        v-if="action === 'status'"
        class="muted"
      >
        {{ target?.active ? '停用后，该账号将立即退出所有设备，无法继续登录。历史操作记录会保留。' : '启用后，该工作人员可再次使用后台。' }}
      </p>
      <p
        v-else-if="action === 'role'"
        class="muted"
      >
        变更后，该账号的现有登录将失效，请通知对方重新登录。
      </p>
      <p
        v-else
        class="muted"
      >
        密码请通过安全渠道告知本人。可直接登录，也可自行修改；重置密码会使已有登录失效。
      </p>
      <el-alert
        v-if="dialogError"
        class="form-error"
        :title="dialogError"
        type="error"
        :closable="false"
      />
      <el-form
        label-position="top"
        @submit.prevent="submit"
      >
        <template v-if="action === 'create'">
          <el-form-item label="账号（3–64 位小写字母、数字或 _ . -）">
            <el-input
              v-model="username"
              autocomplete="off"
              :maxlength="64"
              :disabled="submitting"
            />
          </el-form-item>
          <el-form-item label="显示名称">
            <el-input
              v-model="displayName"
              autocomplete="off"
              :maxlength="80"
              :disabled="submitting"
            />
          </el-form-item>
        </template>
        <el-form-item v-if="action === 'create' || action === 'role'" label="账号角色">
          <el-radio-group v-model="role" :disabled="submitting">
            <el-radio value="operator">{{ adminRoleLabels.operator }}</el-radio>
            <el-radio value="basic">{{ adminRoleLabels.basic }}</el-radio>
          </el-radio-group>
          <small v-if="action === 'role'" class="muted">变更等级会清除原开户授权。</small>
          <small class="muted" v-if="role === 'basic'">初级管理员可查看活动汇总、修改本人密码，可单独授权查询开户进度。</small>
        </el-form-item>
        <el-form-item
          v-if="needsPassword"
          label="密码（12–128 位，包含字母和数字）"
        >
          <el-input
            v-model="password"
            type="password"
            autocomplete="new-password"
            show-password
            :maxlength="128"
            :disabled="submitting"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button
          :disabled="submitting"
          @click="dialogOpen = false"
        >
          取消
        </el-button><el-button
          :type="action === 'status' && target?.active ? 'danger' : 'primary'"
          :loading="submitting"
          :disabled="action === 'role' && role === target?.role"
          @click="submit"
        >
          确认{{ submitLabel }}
        </el-button>
      </template>
    </el-dialog>
  </section>
  <el-result
    v-else
    icon="warning"
    title="仅平台高级管理员可以管理运营账号"
  />
</template>
