<script setup lang="ts">
import { ref } from 'vue'
import { eventTime, eventCount, useAdminList } from './admin-directory'
import { officeApi, type OfficeTypes } from '../../services/office'
import AdminPager from './AdminPager.vue'
import DeskIcon from './DeskIcon.vue'
const props=defineProps<{group:string;token:string}>()
const emit=defineEmits<{denied:[status:number]}>()
const api=officeApi(props.token),size=6
const entry=ref<OfficeTypes['GrantEvent']>()
const {data,page,busy,error,total,load,retry}=useAdminList(size,
  (offset,limit)=>api.grantHistory(props.group,offset,limit),status=>{entry.value=undefined;emit('denied',status)})
defineExpose({refresh:()=>load()})
void load()
</script>

<template>
  <section class="desk-card ad-sheet ad-history">
    <div class="ad-bar ad-hint"><DeskIcon name="info"/>查看本社群的会长任免，以及运营和助理管理员的权限变化。</div>
    <div v-if="error" role="alert" class="ad-error">{{ error }} <button @click="retry">重试</button></div>
    <div class="ad-grid" :aria-busy="busy">
      <div class="ad-row ad-head"><span>操作时间</span><span>管理员</span><span>操作类型</span><span>操作人</span><span>权限变化</span><span>操作</span></div>
      <button v-for="row in data?.items" :key="row.id" class="ad-row" :disabled="busy" @click="entry=row">
        <span>{{ eventTime(row.time) }}</span><b>{{ row.target }}</b><span>{{ row.action }}</span>
        <span class="ad-actor">{{ row.actor }}</span>
        <span>{{ eventCount(row.before,row.beforeCount) }} → {{ eventCount(row.after,row.afterCount) }}</span>
        <span class="ad-action">查看 <DeskIcon name="right"/></span>
      </button>
      <div v-if="!data&&busy" class="ad-empty" role="status">正在加载记录…</div>
      <div v-else-if="!total&&!error" class="ad-empty" role="status">暂无权限变更记录</div>
    </div>
    <AdminPager v-if="data" :page="page" :total="total" :size="size" unit="条" :busy="busy" @change="load"/>
    <el-drawer v-if="entry" :model-value="true" class="admin-history" title="权限变更详情" size="min(590px,100vw)" append-to-body @close="entry=undefined">
      <dl>
        <dt>管理员</dt><dd>{{ entry.target }}</dd>
        <dt>操作类型</dt><dd>{{ entry.action }}</dd>
        <dt>操作人</dt><dd>{{ entry.actor }}</dd>
        <dt>操作时间</dt><dd>{{ eventTime(entry.time) }}</dd>
      </dl>
      <h3>变更前</h3><p>{{ entry.before }}</p>
      <h3>变更后</h3><p>{{ entry.after }}</p>
      <template #footer><el-button @click="entry=undefined">关闭</el-button></template>
    </el-drawer>
  </section>
</template>
