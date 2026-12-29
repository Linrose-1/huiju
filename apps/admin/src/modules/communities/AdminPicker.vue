<script setup lang="ts">
import { onScopeDispose, ref, watch } from 'vue'
import { officeApi, OfficeError, officeError, type OfficeTypes } from '../../services/office'
import AdminPager from './AdminPager.vue'
import AdminSearch from './AdminSearch.vue'
import DeskIcon from './DeskIcon.vue'
import { useAdminList } from './admin-directory'

type Candidate=OfficeTypes['DelegateCandidateDto']
const props=defineProps<{group:string;token:string;chair?:boolean}>()
const emit=defineEmits<{close:[];select:[member:Candidate];denied:[status:number]}>()
const api=officeApi(props.token)
const size=7,checking=ref(false),failure=ref(''),opened=ref(true)
const {search,busy,page,total,error,data,load,retry,invalidate}=useAdminList(size,
  (offset,limit,q)=>api.candidates(props.group,offset,limit,q||undefined),status=>emit('denied',status))
let active=true
watch(search,()=>{failure.value=''}, {flush:'sync'})
function turn(next:number){
  failure.value=''
  void load(next)
}
onScopeDispose(()=>{active=false})
async function choose(row:Candidate){
  if(!active||busy.value||checking.value||!data.value?.items.includes(row))return
  checking.value=true
  failure.value=''
  try{
    const latest=await api.candidate(props.group,row.number)
    if(!active||!opened.value||!data.value?.items.includes(row))return
    if(latest.number!==row.number||latest.name!==row.name){
      failure.value='成员资料有变动，请重新选择。'
      await load()
      return
    }
    emit('select',row)
  }catch(e){
    if(!active||!opened.value)return
    if(e instanceof OfficeError&&[401,403].includes(e.status)){
      invalidate()
      emit('denied',e.status)
      return
    }
    if(!data.value?.items.includes(row))return
    failure.value=officeError(e)
    if(e instanceof OfficeError&&[400,409].includes(e.status))await load()
  }finally{checking.value=false}
}
void load()
</script>

<template>
  <el-drawer v-model="opened" class="admin-picker" append-to-body :title="chair?'添加会长管理员':'添加管理员'"
    size="min(590px,100vw)" @close="emit('close')">
    <h3>选择本社群成员</h3>
    <AdminSearch v-model="search" hint="搜索姓名、用户编号或本群会员编号" @submit="load(1)"/>
    <p>已任命的管理员不会重复列出。<template v-if="chair">运营或助理需先解除原任命。</template></p>
    <div v-if="failure" role="alert">{{ failure }}</div>
    <div v-if="error" role="alert">{{ error }} <el-button link type="primary" @click="retry">重试</el-button></div>
    <div class="candidate-results" :aria-busy="busy||checking">
      <button v-for="row in data?.items" :key="row.number" class="candidate" :disabled="busy||checking" @click="choose(row)">
        <span class="ad-face">{{ Array.from(row.name)[0] }}</span>
        <span class="candidate-name"><b>{{ row.name }}</b><small>{{ row.number }}</small></span>
        <span class="candidate-no">{{ row.communityNumber }}</span><DeskIcon name="right"/>
      </button>
      <div v-if="busy&&!data" role="status">正在查找成员…</div>
      <div v-else-if="!error&&!total" role="status">
        {{ search.trim()?'没有匹配的成员':'暂无可以任命的成员' }}
        <el-button v-if="search.trim()" link type="primary" @click="search='';load(1)">清除搜索</el-button>
      </div>
    </div>
    <AdminPager v-if="data" :total="total" :size="size" :page="page" :busy="busy||checking" unit="人" @change="turn"/>
    <template #footer><el-button @click="opened=false">取消</el-button></template>
  </el-drawer>
</template>

<style>
.admin-picker {color:#122a29}
.admin-picker .el-drawer__header,.admin-history .el-drawer__header{margin:0;padding:24px 26px;border-bottom:1px solid #dce7e3;color:#122a29}
.admin-picker .el-drawer__title,.admin-history .el-drawer__title{font-weight:650;font-size:20px}
.admin-picker .el-drawer__body{padding:20px 26px}
.admin-picker .el-drawer__footer,.admin-history .el-drawer__footer{padding:18px 26px;border-top:1px solid #dce7e3}
.admin-picker h3{font-size:17px;margin:0 0 16px}
.admin-picker p{font-size:14px;line-height:1.6;color:#526471;margin:10px 0 16px}
.admin-picker [role=alert]{color:#96482d;padding:8px 0}
.candidate-results [role=status]{padding:45px 8px;text-align:center;color:#526471}
.admin-picker .candidate{display:grid;align-items:center;text-align:left;grid-template-columns:36px 1fr auto 18px;min-height:65px;gap:10px;background:none;cursor:pointer;border:0;border-top:1px solid #e1ebe6;padding:8px 5px;width:100%;font-size:16px;color:inherit;overflow-wrap:anywhere}
.admin-picker .candidate:enabled:hover{background:#f1f8f5}
.candidate-name small{display:block;margin-top:4px;font-size:14px;color:#526471}
.candidate-no{color:#526471;font-size:14px}
.admin-picker .candidate svg{width:17px;color:#076846}
.admin-picker .admin-pages{padding-inline:0}
@media(max-width:560px){
  .admin-picker .el-drawer__body{padding:18px 14px}
  .admin-picker .candidate{grid-template-columns:34px 1fr 18px;gap:4px 10px}
  .admin-picker .candidate-no{grid-column:2}
  .admin-picker .candidate svg{grid-row:1/3;grid-column:3}
}
</style>
