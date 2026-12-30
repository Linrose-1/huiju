<script setup lang="ts">
import { computed, ref } from 'vue'
import { officeApi, type OfficeTypes } from '../../services/office'
import { permissionSummary, roleCount, useAdminList } from './admin-directory'
import AdminPager from './AdminPager.vue'
import AdminPicker from './AdminPicker.vue'
import AdminSearch from './AdminSearch.vue'
import DeskIcon from './DeskIcon.vue'
import ChairsPanel from './ChairsPanel.vue'
import GrantEditor from './GrantEditor.vue'
import GrantHistory from './GrantHistory.vue'
import './admin-desk.css'

const props=defineProps<{readOnly?:boolean;group:string;actor:string;owner:boolean;actorName:string;name:string;token:string}>()
const emit=defineEmits<{notifications:[];denied:[status:number]}>()
type Row=OfficeTypes['DelegateDto']
const api=officeApi(props.token)
const tabs=['运营与助理','会长管理员','权限变更记录'] as const
const filters=[{name:'全部',value:undefined},{name:'运营',value:'operator'},{name:'助理',value:'assistant'}] as const
const tab=ref<typeof tabs[number]>(tabs[0])
const size=6,target=ref<Row>(),picking=ref(false)
const chairs=ref<InstanceType<typeof ChairsPanel>>(),history=ref<InstanceType<typeof GrantHistory>>()
const visitedChairs=ref(false)
const scope=computed(()=>({readOnly:props.readOnly,group:props.group,token:props.token,name:props.name,actor:props.actor}))
const {data,page,search,role,total,busy,error,load,retry,filter,invalidate}=useAdminList(size,
  (offset,limit,term,filter)=>api.delegates(props.group,offset,limit,term||undefined,filter),denied,roleCount)
const rows=computed(()=>data.value?.items.map(row=>({row,...permissionSummary(row,data.value!.catalog)}))??[])
function denied(status:number){
  picking.value=false
  target.value=undefined
  invalidate()
  emit('denied',status)
}
function choose(member:OfficeTypes['DelegateCandidateDto']){
  picking.value=false
  target.value={number:member.number,name:member.name,permissions:[],role:'operator',revision:''}
}
function done(){
  const created=target.value&&!target.value.revision
  target.value=undefined
  if(created){
    search.value=''
    filter(undefined)
  }
  void load(created?1:page.value)
}
function refresh(replace=false){
  if(tab.value===tabs[0])void load()
  else if(tab.value===tabs[1])chairs.value?.refresh(replace)
  else history.value?.refresh()
}
function select(next:typeof tabs[number]){
  if(tab.value===next)return
  if(next===tabs[1]){
    visitedChairs.value=true
  }
  if(next===tabs[0]&&!data.value)void load()
  tab.value=next
}
defineExpose({refresh})
void load()
</script>

<template>
  <section class="admin-desk">
    <header>
      <h1>管理员与权限</h1>
      <button type="button" class="ad-button" :disabled="tab===tabs[0]&&busy" @click="refresh()"><DeskIcon name="refresh"/>刷新</button>
    </header>
    <nav class="desk-tabs" aria-label="管理员与权限">
      <button v-for="t in tabs" :key="t" :aria-pressed="tab===t" :class="{chosen:tab===t}" @click="select(t)">{{ t }}</button>
    </nav>
    <template v-if="tab===tabs[0]">
      <section class="desk-card ad-sheet">
        <div class="ad-bar">
          <div class="ad-filters" role="group" aria-label="管理角色">
            <button v-for="item in filters" :key="item.name" :aria-pressed="role===item.value" @click="filter(item.value)">
              {{ item.name }} <b>{{ data ? roleCount(data,item.value) : '—' }}</b>
            </button>
          </div>
          <AdminSearch v-model="search" hint="搜索姓名或用户编号" @submit="load(1)"/>
          <button class="ad-button primary" :disabled="readOnly||busy||!data?.catalog.length" @click="picking=true">
            <DeskIcon name="plus"/>添加管理员
          </button>
        </div>
        <div v-if="error" class="ad-error" role="alert">{{ error }} <button @click="retry">重试</button></div>
        <div class="ad-grid" :aria-busy="busy">
          <div class="ad-row ad-head"><span>姓名</span><span>用户编号</span><span>管理角色</span><span>常规权限</span><span>敏感权限</span><span>操作</span></div>
          <button v-for="{row,normal,sensitive} in rows" :key="row.number" :disabled="busy" class="ad-row" @click="target=row">
            <span class="ad-user"><span class="ad-face">{{ Array.from(row.name)[0] }}</span><b>{{ row.name }}</b></span>
            <span class="ad-number">{{ row.number }}</span>
            <span>{{ row.role==='operator'?'运营管理员':'助理管理员' }}</span>
            <span v-if="row.permissions.length" class="ad-normal">{{ normal }} 项</span>
            <span v-else><span class="ad-chip">暂无权限</span></span>
            <span class="ad-sensitive"><span v-if="sensitive" class="ad-chip risk">{{ sensitive }} 项</span><template v-else>—</template></span>
            <span class="ad-action">{{ readOnly ? '查看权限' : '调整权限' }} <DeskIcon name="right"/></span>
          </button>
          <div v-if="!data&&busy" role="status" class="ad-empty">正在加载管理员…</div>
          <div v-else-if="!total&&!error" role="status" class="ad-empty">
            <span>{{ search.trim()?'没有匹配的管理员':role?'该角色下还没有管理员':'尚未任命运营或助理管理员' }}</span>
            <button v-if="search.trim()" @click="search='';load(1)">清除搜索</button>
            <button v-else-if="role" @click="filter()">查看全部</button>
            <span v-else>从本社群成员中选择管理员，为他们分配工作权限。</span>
          </div>
        </div>
        <AdminPager v-if="data" :page="page" :total="total" :size="size" unit="人" :busy="busy" @change="load"/>
      </section>
      <p class="ad-hint"><DeskIcon name="info"/>管理权限与会员职务分开设置。更改权限后，小程序和电脑后台同步生效。</p>
      <AdminPicker v-if="picking && !readOnly" :token="token" :group="group" @select="choose" @close="picking=false" @denied="denied"/>
      <GrantEditor v-if="target&&data" :key="JSON.stringify([group,actor,target.number,target.revision])" v-bind="scope"
        :catalog="data.catalog" :target="target" @close="target=undefined" @reselect="target=undefined;picking=true"
        @saved="done" @stale="target=undefined;load()" @denied="denied"/>
    </template>
    <ChairsPanel
      v-if="visitedChairs"
      v-show="tab===tabs[1]"
      ref="chairs"
      :read-only="readOnly"
      :active="tab===tabs[1]"
      :group="group"
      :token="token"
      :name="name"
      :actor-name="actorName"
      :owner="owner"
      @changed="invalidate"
      @notifications="emit('notifications')"
      @denied="denied"
    />
    <GrantHistory v-if="tab===tabs[2]" ref="history" :group="group" :token="token" @denied="denied"/>
  </section>
</template>
