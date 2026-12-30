<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import DeskIcon from './DeskIcon.vue'
import { grantRoles, useGrantEditor, type GrantProps } from './grant-editor'
import './grant-editor.css'

const props = defineProps<GrantProps>()
const emit = defineEmits<{ close:[]; reselect:[]; saved:[]; denied:[status:number]; stale:[] }>()
function saved() {
  ElMessage.success('已保存，权限即时生效')
  emit('saved')
}
const { form, editing, modules, expanded, preset, ready, warning, counts, busy, error, needsReload, locked,
  preview, confirmingRisk, select, toggle, batch, ask, cancel, submit } = useGrantEditor(props, saved, status => emit('denied',status))
const tips:Record<string,string> = {
  '运营看板':'查看运营数据需勾选「进入运营看板」和对应的统计权限。',
  '会员与入会':'设置会员身份不包含修改职务名称的权限。',
  '活动':'报名联系方式与自定义答案需单独授权。',
  '商友圈':'处理违规内容与审核发帖分别授权。',
  '会费':'核验收款与调整收款设置分别授权。',
}
const actions = {
  appoint:['确认添加管理员','确认任命'], edit:['确认调整权限','确认保存'],
  remove:['解除管理员任命','确认解除'], clear:['清空管理权限','确认清空'],
} as const
const removal = computed(() => preview.value?.request.action === 'remove')
const sensitive = computed(() => preview.value?.sensitive.length ?? 0)
const title = computed(() => confirmingRisk.value ? '再次确认新增的敏感权限' : actions[preview.value!.request.action][0])
const submitLabel = computed(() => {
  if (busy.value) return '正在保存…'
  if (confirmingRisk.value) return '确认授权 '+sensitive.value+' 项'
  return sensitive.value ? '下一步' : actions[preview.value!.request.action][1]
})
const consequence = computed(() => {
  if (removal.value) return '管理权限立即失效，会员资格和展示职务保留。'
  if (!preview.value?.request.permissions.length) return '保留管理员身份，暂时无法使用任何管理功能。'
  if (sensitive.value && !confirmingRisk.value) return '其中有 '+sensitive.value+' 项新增敏感权限，下一步请逐项核对。'
  return '提交后，小程序和电脑后台同步生效。'
})
</script>

<template>
  <el-drawer v-if="ready" :model-value="true" :with-header="false" :title="readOnly?'查看权限':editing?'调整权限':'设置管理员权限'"
    class="grant-drawer" modal-class="grant-screen" size="min(720px,100%)" :close-on-click-modal="!busy && !preview"
    :close-on-press-escape="!busy && !preview" @close="emit('close')">
    <div class="grant-editor">
      <header>
        <h2>{{ readOnly?'查看权限':editing?'调整权限':'设置管理员权限' }}</h2>
        <button class="desk-link" type="button" aria-label="关闭权限设置" :disabled="busy" @click="emit('close')">
          <DeskIcon name="close"/>
        </button>
      </header>
      <div class="grant-body">
        <div class="grant-who">
          <div class="grant-person">
            <span>{{ Array.from(target.name)[0] }}</span>
            <div><b>{{ target.name }}</b><small>{{ target.number }}</small></div>
          </div>
          <small v-if="editing" class="appointed">已任命</small>
          <button v-else class="desk-link" type="button" :disabled="locked" @click="emit('reselect')">重新选人</button>
        </div>
        <div class="grant-role">
          <b>管理角色</b>
          <div role="group" aria-label="管理角色">
            <button v-for="(label,role) in grantRoles" :key="role" type="button" :disabled="locked"
              :aria-pressed="form.role===role" @click="select(role)">{{ label }}</button>
          </div>
          <small v-if="readOnly">保留期内仅可查看已授权的功能。</small>
          <small v-else-if="editing">更换角色后须重新勾选权限。</small>
          <small v-else-if="form.role==='assistant'">默认无权限，可逐项勾选。</small>
          <small v-else>默认预选 {{ preset.length }} 项常规权限，可调整。</small>
        </div>
        <div class="grant-count">
          <h3>功能权限</h3><span>常规 <b>{{ counts.regular }}</b> 项&emsp;<span>敏感 <b>{{ counts.sensitive }}</b> 项</span></span>
        </div>
        <div class="grant-groups">
          <section v-for="m in modules" :key="m.name">
            <div class="grant-group" :class="{open:expanded===m.name}">
              <button type="button" :aria-expanded="expanded===m.name" @click="expanded=expanded===m.name?'':m.name">
                <DeskIcon :name="expanded===m.name?'down':'right'"/><b>{{ m.name }}</b>
                <small>{{ m.items.filter(item=>form.permissions.includes(item.key)).length }} / {{ m.items.length }}</small>
              </button>
              <button type="button" class="desk-link" :disabled="locked" @click="batch(m.name,true)">全选常规</button>
              <button type="button" class="desk-link" :disabled="locked" @click="batch(m.name,false)">取消常规</button>
            </div>
            <div v-if="expanded===m.name" class="grant-options">
              <template v-for="(list,i) in [m.regular,m.sensitive]" :key="i">
                <div v-if="i && list.length" class="grant-warn"><b>敏感权限</b>&emsp;逐项勾选，保存时单独确认新增项</div>
                <div v-if="list.length" class="grant-choices">
                  <label v-for="item in list" :key="item.key">
                    <input type="checkbox" :data-key="item.key" :disabled="locked"
                      :checked="form.permissions.includes(item.key)" @change="toggle(item)">{{ item.label }}
                  </label>
                </div>
              </template>
              <small v-if="tips[m.name]">{{ tips[m.name] }}</small>
            </div>
          </section>
        </div>
      </div>
      <div v-if="error || warning" class="grant-feedback" role="alert">
        <span>{{ error || warning }}</span>
        <button v-if="needsReload" class="desk-link" type="button" @click="emit('stale')">刷新名单</button>
      </div>
      <footer>
        <div v-if="editing && !readOnly">
          <button type="button" class="desk-link" :disabled="locked" @click="ask('clear')">清空权限</button>
          <button type="button" class="desk-link" :disabled="locked" @click="ask('remove')">解除任命</button>
        </div>
        <button type="button" class="grant-btn" :disabled="busy" @click="emit('close')">{{ readOnly ? '关闭' : '取消' }}</button>
        <button
          v-if="!readOnly"
          type="button"
          class="grant-btn primary"
          :disabled="locked"
          @click="ask(editing?'edit':'appoint')"
        >
          {{ editing?'保存授权':'确认任命' }}
        </button>
      </footer>
    </div>
  </el-drawer>

  <el-dialog v-if="preview" :model-value="true" class="grant-confirm" modal-class="grant-shade" :title="title"
    width="min(566px,94vw)" align-center :show-close="!busy" :close-on-click-modal="false"
    :close-on-press-escape="!busy" @close="cancel">
    <div class="grant-person">
      <span>{{ Array.from(target.name)[0] }}</span>
      <div><b>{{ target.name }}</b><small>{{ target.number }}&emsp;·&emsp;{{ name }}</small></div>
    </div>
    <ul v-if="confirmingRisk">
      <li v-for="item in preview.sensitive" :key="item.key">{{ item.group }}&emsp;·&emsp;<b>{{ item.label }}</b></li>
    </ul>
    <dl v-else>
      <dt>管理角色</dt><dd>{{ editing?grantRoles[target.role]:'未任命' }}&emsp;→&emsp;{{ removal?'解除任命':grantRoles[preview.request.role] }}</dd>
      <dt>权限数量</dt><dd>{{ target.permissions.length }} 项&emsp;→&emsp;{{ preview.request.permissions.length }} 项</dd>
      <template v-if="preview.added.length"><dt>新增</dt><dd>{{ preview.added.join('、') }}</dd></template>
      <template v-if="preview.removed.length"><dt>收回</dt><dd>{{ preview.removed.join('、') }}</dd></template>
    </dl>
    <div class="grant-summary" :class="{warn:sensitive || !preview.request.permissions.length}">
      <DeskIcon name="info"/>{{ consequence }}
    </div>
    <template #footer>
      <button type="button" class="grant-btn" :disabled="busy" @click="confirmingRisk?confirmingRisk=false:cancel()">
        {{ confirmingRisk?'上一步':'取消' }}
      </button>
      <button v-if="confirmingRisk" type="button" class="grant-btn primary" :disabled="busy"
        @click="submit(true)">{{ submitLabel }}</button>
      <button v-else type="button" class="grant-btn primary" :class="{danger:removal || preview.request.action==='clear'}"
        :disabled="busy" @click="submit()">{{ submitLabel }}</button>
    </template>
  </el-dialog>
</template>
