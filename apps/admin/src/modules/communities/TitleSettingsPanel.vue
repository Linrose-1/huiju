<script setup lang="ts">
import { ref,onUnmounted } from 'vue'
import { ElMessageBox } from 'element-plus'
import { officeApi,officeError,type OfficeTypes } from '../../services/office'

const props=defineProps<{group:string;token:string}>()
const emit=defineEmits<{changed:[]}>()
type Title=OfficeTypes['TitleItem']
type Settings=OfficeTypes['TitleSettings']
const client=officeApi(props.token)
const rows=ref<Title[]>([]),rules=ref<Settings>(),defaultName=ref('')
const editing=ref<Title>(),history=ref<OfficeTypes['TitleEvent'][]>([])
const view=ref<'titles'|'settings'|'history'>(),loading=ref(false),more=ref(false),saving=ref(false)
const error=ref(''),notice=ref('')
const scopes=[['registered','仅本社群在册会员'],['private','仅本人及本社群管理员'],['platform','平台会员'],['public','所有人（含游客）']]
let active=true
onUnmounted(()=>{active=false})
async function load(append=false) {
  if (!view.value || loading.value || saving.value || (append && !more.value)) return
  loading.value=true
  error.value=''
  if (!append) {
    rows.value=[]; history.value=[]; rules.value=undefined; more.value=false
  }
  try {
    if (view.value==='history') {
      const result=await client.titleHistory(props.group,history.value.length)
      if (!active) return
      history.value.push(...result.items); more.value=result.hasMore
    } else {
      const result=await client.titleCatalog(props.group,rows.value.length)
      if (!active) return
      if (append && rules.value?.version!==result.settings.version) {error.value='职务列表已更新，请刷新';return}
      if (!append) { rules.value=result.settings;defaultName.value=result.defaultName }
      rows.value.push(...result.items);more.value=result.hasMore
    }
  } catch(e) {error.value=officeError(e)}
  finally {loading.value=false}
}
function select(next:typeof view.value) {
  if (loading.value || saving.value) return
  editing.value=undefined;notice.value=error.value=''
  view.value=next
  void load()
}
function start(row?:Title) {
  notice.value=error.value=''
  editing.value=row?{...row}:{name:'',sort:100,active:true,id:''}
}
async function save() {
  if (!rules.value || saving.value || loading.value) return
  const item=editing.value
  if (item && !item.name.trim()) {error.value='请填写职务名称';return}
  if (!item && rules.value.automatic && !rules.value.defaultId) {error.value='请先选择默认职务';return}
  saving.value=true;error.value=''
  const config={...rules.value}
  try {
    const detail=item?(item.active?'保存「'+item.name+'」的名称和排序，已分配的职务同步更新。':'停用「'+item.name+'」后将不能分配。'):
      '确认修改本社群身份设置？可见范围和简称立即生效。默认身份只作用于此后新入会或重新入会的会员。'
    const ok=await ElMessageBox.confirm(detail,item?'确认职务':'确认展示与默认身份',{confirmButtonText:'确认保存',cancelButtonText:'返回修改'}).then(()=>true,()=>false)
    if (!ok || !active) return
    if (item) await client.titleEdit(props.group,{...item,version:config.version})
    else await client.titleSettings(props.group,config)
    if (!active) return
    editing.value=undefined
    notice.value='已保存'
    emit('changed')
  } catch(e) {error.value=officeError(e);return}
  finally {saving.value=false}
  await load()
}
</script>
<template>
  <section class="title-settings">
    <div class="toolbar">
      <h3>社群职务</h3>
      <el-button v-for="tab in (['titles','settings','history'] as const)" :key="tab"
        :type="view===tab?'primary':'default'" :disabled="loading || saving" @click="select(tab)">
        {{ tab==='titles'?'职务名称':tab==='settings'?'简称与展示设置':'身份历史' }}
      </el-button>
    </div>
    <template v-if="view">
      <el-alert v-if="error" :title="error" type="warning" :closable="false" />
      <el-alert v-if="notice" :title="notice" type="success" :closable="false" />
      <template v-if="view==='titles' && rules">
        <p>排序数字越小越靠前。调整排序不会改变会员主职，也不会授予管理权限。</p>
        <el-form v-if="editing" label-position="top" :disabled="saving" @submit.prevent="save">
          <el-form-item label="职务名称"><el-input v-model="editing.name" maxlength="48" placeholder="例如 副会长、合伙人" /></el-form-item>
          <el-form-item label="排序"><el-input-number v-model="editing.sort" :precision="0" :min="0" :max="999999" /></el-form-item>
          <el-checkbox v-if="editing.id" v-model="editing.active">启用职务</el-checkbox>
          <div class="toolbar">
            <el-button type="primary" native-type="submit" :loading="saving">保存职务</el-button>
            <el-button @click="editing=undefined;error=''">取消</el-button>
          </div>
        </el-form>
        <template v-else>
          <el-button type="primary" @click="start()">新增职务</el-button>
          <div v-for="row in rows" :key="row.id" class="line">
            <span>{{ row.sort }}</span><strong>{{ row.name }}</strong>
            <el-tag v-if="row.id===rules.defaultId && rules.automatic">默认</el-tag>
            <el-tag v-if="!row.active" type="info">已停用</el-tag>
            <el-button link type="primary" :aria-label="'编辑'+row.name" @click="start(row)">编辑</el-button>
          </div>
        </template>
      </template>
      <el-form v-if="view==='settings' && rules" label-position="top" :disabled="saving" @submit.prevent="save">
        <el-form-item label="社群简称"><el-input v-model="rules.shortName" maxlength="32" placeholder="留空显示社群全称" /></el-form-item>
        <el-form-item label="身份可见范围">
          <el-select v-model="rules.scope"><el-option v-for="pair in scopes" :key="pair[0]" :label="pair[1]" :value="pair[0]" /></el-select>
        </el-form-item>
        <el-checkbox v-model="rules.circle">在商友圈帖子和评论中展示</el-checkbox>
        <el-checkbox v-model="rules.automatic">入会时自动分配默认身份</el-checkbox>
        <el-form-item label="默认身份">
          <el-select v-model="rules.defaultId" clearable :value-on-clear="''" placeholder="选择启用中的职务">
            <el-option v-if="rules.defaultId && !rows.some(row=>row.id===rules?.defaultId)" :value="rules.defaultId" :label="defaultName" />
            <el-option v-for="row in rows.filter(r=>r.active)" :key="row.id" :label="row.name" :value="row.id" />
          </el-select>
        </el-form-item>
        <el-button type="primary" native-type="submit" :loading="saving">保存设置</el-button>
      </el-form>
      <template v-if="view==='history'">
        <div v-for="event in history" :key="event.id" class="record">
          <strong>{{event.name}} · {{event.action}}</strong>
          <p>{{ new Date(event.time).toLocaleString() }} · 主要身份在前</p>
          <div>{{event.before}} → {{event.after}}</div>
        </div>
      </template>
      <div class="toolbar" v-if="!editing">
        <span v-if="loading">正在加载…</span>
        <el-button v-else-if="more || error" link type="primary" :disabled="saving" @click="load(more)">{{ error?'重新加载':'加载更多职务或记录' }}</el-button>
        <span v-else>{{ (view==='history'?history.length:rows.length)?'已显示全部':'暂无记录' }}</span>
        <el-button link :disabled="loading || saving" @click="select(undefined)">收起</el-button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.title-settings{border-top:1px solid #e1ebe5;padding:16px 0;overflow-wrap:anywhere}.toolbar,.line{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:10px 0}
.toolbar h3{margin:0 auto 0 0}.toolbar .el-button{margin-left:0}.line,.record{padding:12px 0;border-bottom:1px solid #edf2ef}
.line strong{flex:1}.line span,.toolbar span,p{font-size:14px;color:#597168}.el-form{max-width:480px;padding:16px;background:#f7faf8;margin-top:14px;border-radius:12px}
</style>
