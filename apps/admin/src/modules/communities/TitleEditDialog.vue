<script setup lang="ts">
import { computed, ref } from 'vue'
import { officeApi, type OfficeTypes } from '../../services/office'
import { useOfficeDraft } from './office-draft'
import { titleDraftKey, useTitleSave, type TitleScope } from './title-tools'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<TitleScope & {item:OfficeTypes['TitleItem']; settings:OfficeTypes['TitleSettings']}>()
const emit=defineEmits<{saved:[];cancel:[];denied:[status:number]}>()
const {id,name:itemName,sort,active}=props.item
const form=ref({name:itemName,sort:String(sort),active,version:props.settings.version})
const locked=computed(()=>!!id && (props.item.inUse || props.settings.defaultId===id))
const {ready,warning,clear}=useOfficeDraft(props,titleDraftKey(props.settings.version,id),form)
const stale=computed(()=>form.value.version!==props.settings.version)
const {saving,error,uncertain,save}=useTitleSave(status=>emit('denied',status),()=>{clear();emit('saved')})
function submit() {
  if (!ready.value || saving.value || uncertain.value || stale.value) return
  const item=form.value
  if (!item.name.trim()) { error.value='请填写职务名称';return }
  const sort=Number(item.sort)
  if (item.sort==='' || !Number.isInteger(sort) || sort<0 || sort>999999) {
    error.value='排序请填写 0 到 999999 之间的整数'
    return
  }
  void save(()=>officeApi(props.token).titleEdit(props.group,{
    version:item.version,id,name:item.name.trim(),sort,active:locked.value||!id?true:item.active
  }))
}
</script>

<template>
  <el-dialog :model-value="true" class="td-modal" modal-class="td-overlay" :title="id?'编辑职务':'新增职务'" width="min(536px,94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" align-center @close="emit('cancel')">
    <form class="td-form" @submit.prevent="submit">
      <span class="td-sub">{{ props.name }}</span>
      <label>职务名称
        <input v-model="form.name" :disabled="!ready || saving" required maxlength="48" placeholder="输入本群职务名称">
      </label>
      <label>排序
        <input v-model="form.sort" type="number" min="0" max="999999" step="1" required :disabled="!ready || saving">
        <small>数字越小越靠前。排序不影响会员的主职。</small>
      </label>
      <label v-if="id" class="td-check">
        <input type="checkbox" :checked="locked || form.active" :disabled="!ready || locked || saving" @change="form.active=!form.active">
        启用职务
      </label>
      <div class="td-tip">
        <DeskIcon name="info" />
        <span v-if="locked">这项职务仍被使用或已设为默认，解除引用后才可停用。改名将同步更新现任职务。</span>
        <span v-else-if="!form.active">停用后不能再分配这项职务，历史记录将保留。</span>
        <span v-else>职务名称在本社群内不可重复。职务名称与后台管理权限分别设置。</span>
      </div>
      <div v-if="stale" class="td-error" role="alert">职务目录已更新。请返回刷新后重新编辑。</div>
      <div v-if="warning || error" role="alert" class="td-error">{{ warning }} {{ error }}</div>
      <div class="td-actions">
        <button type="button" class="td-btn" :disabled="saving" @click="emit('cancel')">取消</button>
        <button class="td-btn primary" :disabled="!ready || saving || uncertain || stale" type="submit">
          {{ saving?'正在保存…':id?'保存修改':'确认新增' }}
        </button>
      </div>
    </form>
  </el-dialog>
</template>
