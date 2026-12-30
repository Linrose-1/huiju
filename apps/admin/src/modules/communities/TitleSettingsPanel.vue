<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { officeApi, type OfficeTypes } from '../../services/office'
import { chairCatalog, pageSize, useTitlePages, when, type TitleScope } from './title-tools'
import DeskIcon from './DeskIcon.vue'
import TitlePager from './TitlePager.vue'
import TitleEditDialog from './TitleEditDialog.vue'
import TitleRules from './TitleRules.vue'

const props = defineProps<TitleScope & {view:'catalog'|'settings'|'history'}>()
const emit = defineEmits<{ denied:[status:number];busy:[value:boolean] }>()
const client = officeApi(props.token)
const scope = {readOnly:props.readOnly,group:props.group,actor:props.actor,token:props.token,name:props.name}
const editing = ref<OfficeTypes['TitleItem']>()
const notice = ref(''), saving = ref(false)
const {data,page,busy,error,load,retry} = useTitlePages(
  async (offset) => props.view==='history'
    ? {kind:'history' as const,...await client.titleHistory(props.group,offset,pageSize)}
    : {kind:'catalog' as const,...chairCatalog(await client.titleCatalog(props.group,offset,props.view==='settings'?100:pageSize))},
  status=>emit('denied',status)
)
watch(()=>busy.value || saving.value, value=>emit('busy',value))
function start(item?:OfficeTypes['TitleItem']) {
  if (props.readOnly || busy.value || saving.value) return
  notice.value=''
  editing.value = item ?? {id:'',name:'',sort:100,active:true}
}
function saved() {
  notice.value = props.view==='settings'?'展示与默认职务设置已保存':editing.value?.id?'职务已更新':'已新增职务'
  editing.value = undefined
  data.value=undefined
  void load(page.value)
}
onMounted(()=>load())
</script>

<template>
  <div v-if="notice" role="status" class="td-result">{{ notice }}</div>
  <div v-if="error" role="alert" class="td-error">
    {{ error }} <button class="desk-link" @click="retry">重试</button>
  </div>
  <div v-if="busy && !data" class="td-empty" role="status">正在加载…</div>
  <template v-if="data?.kind==='history'">
    <div class="td-bar">
      <h2>职务变更记录</h2>
      <span>主职在前，保留变更当时的名称</span>
    </div>
    <div class="td-scroll">
      <table class="td-table td-history" aria-label="职务变更记录" :aria-busy="busy">
        <thead>
          <tr><th>时间</th><th>会员 / 会员编号</th><th>变更事项</th><th>变更前</th><th>变更后</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in data.items" :key="row.id">
            <td>{{ when(row.time) }}</td>
            <td><b>{{ row.displayName || row.name }}</b><small>{{ row.number }}</small></td>
            <td>{{ row.action }}</td><td>{{ row.before }}</td><td>{{ row.after }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!data.items.length" class="td-empty">暂无职务变更记录</div>
  </template>
  <template v-if="data?.kind==='catalog'">
    <TitleRules v-if="view==='settings'" v-bind="scope" :catalog="data"
      @denied="emit('denied',$event)" @busy="saving=$event" @saved="saved" />
    <template v-else>
      <div class="td-bar">
        <div class="td-meta"><h2>本群职务</h2><span>排序数字越小越靠前，不影响会员主职。</span></div>
        <button class="td-btn primary" :disabled="readOnly || busy" @click="start()"><DeskIcon name="plus" />新增职务</button>
      </div>
      <div class="td-scroll">
        <table class="td-table td-catalog" aria-label="本群职务" :aria-busy="busy">
          <thead>
            <tr><th>排序</th><th>职务名称</th><th>状态</th><th>默认职务</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in data.items" :key="row.id" @click="start(row)">
              <td>{{ row.sort }}</td>
              <td><b>{{ row.name }}</b></td>
              <td><span class="td-tag" :class="{off:!row.active}">{{ row.active?'已启用':'已停用' }}</span></td>
              <td>{{ data.settings.automatic && data.settings.defaultId===row.id?'入会默认':'—' }}</td>
              <td>
                <button class="desk-link" :aria-label="'编辑'+row.name" :disabled="readOnly || busy" @click.stop="start(row)">编辑<DeskIcon name="right" /></button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!data.items.length" class="td-empty">暂无职务，请先新增本群职务。</div>
      <TitleEditDialog v-if="editing" :item="editing" :settings="data.settings" v-bind="scope"
        @denied="emit('denied',$event)" @cancel="editing=undefined" @saved="saved" />
    </template>
  </template>
  <TitlePager v-if="data && view!=='settings'" :page="page" :busy="busy" :total="data.total" :more="data.hasMore"
    :unit="view==='history'?'条':'项'" @change="load($event)" />
</template>
