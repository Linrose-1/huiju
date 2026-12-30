<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { officeApi, type OfficeTypes } from '../../services/office'
import { useOfficeDraft } from './office-draft'
import { completeSettings, titleDraftKey, titleSummary, useOptions, useTitleSave, visibility, type ChairCatalog, type TitleScope } from './title-tools'
import DeskIcon from './DeskIcon.vue'

const props=defineProps<TitleScope & {catalog:ChairCatalog}>()
const emit=defineEmits<{saved:[];busy:[value:boolean];denied:[status:number]}>()
const form=ref({...props.catalog.settings})
const {all,more,loading,failed,next}=useOptions(props,status=>emit('denied',status),true)
const options=computed(()=>all.value.filter(item=>item.active))
const {ready,warning,clear}=useOfficeDraft(props,titleDraftKey(props.catalog.settings.version),form)
const {saving,error,uncertain,save}=useTitleSave(status=>emit('denied',status),()=>{clear();emit('saved')})
const reviewed=ref<{input:OfficeTypes['TitleSettings']; summary:string[][]}>()
const stale=computed(()=>!completeSettings(form.value) || form.value.version!==props.catalog.settings.version)
const missing=computed(()=>form.value.defaultId && !options.value.some(r=>r.id===form.value.defaultId))
const defaultLabel=computed(()=>options.value.find(t=>t.id===form.value.defaultId)?.name ??
  (form.value.defaultId===props.catalog.settings.defaultId ? props.catalog.defaultName : ''))
const example=computed(()=>options.value.slice(0,2).map(t=>t.name).join('、')||'会员')
watch(saving,value=>emit('busy',value),{flush:'sync'})
function review() {
  if (props.readOnly || !ready.value || saving.value || uncertain.value || stale.value || loading.value || reviewed.value) return
  error.value=''
  if (form.value.automatic && !defaultLabel.value) {error.value='请先选择启用中的默认职务';return}
  const rule=form.value
  const input={...rule,shortName:rule.shortName.trim(),defaultId:rule.automatic?rule.defaultId:''}
  reviewed.value={input,summary:titleSummary(input,props.name,defaultLabel.value)}
}
async function submit() {
  if (props.readOnly || !reviewed.value || saving.value || stale.value) return
  const {input}=reviewed.value
  await save(()=>officeApi(props.token).titleSettings(props.group,input))
  reviewed.value=undefined
}
</script>

<template>
  <div v-if="stale" class="td-error" role="alert">设置已经变化或草稿内容不完整，请刷新后放弃旧草稿，再核对最新设置。</div>
  <div v-else class="td-rules">
    <form class="td-form" @submit.prevent="review">
      <h2>身份展示</h2>
      <label>社群简称
        <input v-model="form.shortName" maxlength="32" placeholder="留空使用社群全称" :disabled="readOnly || !ready || saving">
      </label>
      <label>身份可见范围
        <select v-model="form.scope" :disabled="readOnly || !ready || saving">
          <option v-for="(label,key) in visibility" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label class="td-check"><input v-model="form.circle" type="checkbox" :disabled="readOnly || !ready || saving">在商友圈帖子和评论中展示</label>
      <h2>新会员默认职务</h2>
      <label class="td-check"><input v-model="form.automatic" type="checkbox" :disabled="readOnly || !ready || saving">新成为正式在册会员时自动分配主职</label>
      <select v-model="form.defaultId" aria-label="入会默认职务" :disabled="readOnly || !form.automatic || saving || !ready">
        <option value="">选择启用中的职务</option>
        <option v-if="missing" :value="form.defaultId" :disabled="!defaultLabel">{{ defaultLabel || '请重新选择默认职务' }}</option>
        <option v-for="item in options" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <button v-if="more && form.automatic" type="button" class="desk-link" :disabled="loading || saving" @click="next">
        {{ loading?'正在加载…':failed?'重试':'加载更多职务' }}
      </button>
      <small>仅影响此后新入会或重新入会的人，不会更换已有会员的职务。</small>
      <div v-if="failed || warning || error" role="alert" class="td-error">{{ failed }} {{ warning }} {{ error }}</div>
      <div><button type="submit" class="td-btn primary" :disabled="readOnly || !ready || saving || loading || uncertain">保存设置</button></div>
    </form>
    <aside>
      <h3>展示示例</h3>
      <p>符合可见范围时，名片会带上社群简称。</p>
      <div class="td-sample">
        <span class="td-avatar">陈</span>
        <div><b>陈若宁</b><div>{{ form.shortName.trim() || name }} · {{ example }}</div></div>
      </div>
      <div class="td-tip"><DeskIcon name="info" />商友圈只展示符合条件的一个社群主职。关闭该入口后，会员名片仍遵循身份可见范围。</div>
    </aside>
  </div>
  <el-dialog v-if="reviewed" :model-value="true" class="td-modal" modal-class="td-overlay" title="确认展示与默认职务" align-center width="min(536px,94vw)"
    :close-on-click-modal="false" :show-close="!saving" :close-on-press-escape="!saving" @close="reviewed=undefined">
    <b>{{ name }}</b>
    <dl>
      <template v-for="[label,value] in reviewed.summary" :key="label">
        <dt>{{ label }}</dt><dd>{{ value }}</dd>
      </template>
    </dl>
    <div class="td-tip">展示设置立即生效。默认职务仅影响此后新入会或重新入会的会员。</div>
    <div class="td-actions">
      <button class="td-btn" :disabled="saving" @click="reviewed=undefined">返回修改</button>
      <button class="td-btn primary" :disabled="saving" @click="submit">{{ saving?'正在保存…':'确认保存' }}</button>
    </div>
  </el-dialog>
</template>

<style scoped>
dl{display:grid;grid-template-columns:112px 1fr;gap:12px;margin:20px 0}
dt{color:var(--secondary)}
dd{margin:0}
.td-rules{display:grid;grid-template-columns:59% 1fr;flex:1;overflow-wrap:anywhere}
.td-rules .td-form{padding:30px clamp(16px,2.4vw,40px);align-content:start}
.td-rules h2:not(:first-child){padding-top:18px;border-top:1px solid var(--edge)}
.td-rules aside{padding:30px 26px;background:#f8fbfa;border-left:1px solid var(--edge)}
.td-rules h3{margin:0;font-size:17px}
.td-rules p{margin:9px 0 23px;color:var(--secondary);font-size:14px}
.td-sample{background:white;border:1px solid var(--edge);border-radius:10px;padding:22px;display:flex;align-items:center;gap:15px;margin-bottom:24px}
.td-sample .td-avatar{width:52px;height:52px;font-size:21px}
.td-sample b+div{font-size:15px;color:var(--secondary);margin-top:4px}
@media(max-width:1020px){.td-rules{grid-template-columns:1fr}.td-rules aside{border:0;border-top:1px solid var(--edge)}}
</style>
