<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import {ElMessage} from 'element-plus'
import {counts,pages,pageSize,useRoster,type MemberScope} from './member-roster'
import MemberDetail from './MemberDetail.vue'
import DeskIcon from './DeskIcon.vue'
import TableDownload from './TableDownload.vue'
import './member-desk.css'

const props=defineProps<MemberScope>()
const emit=defineEmits<{denied:[status:number];review:[section:string,target:string]}>()
const {source,sources,list,details,selected,person,detailError,search,term,page,retry,loading,error,total,
  apply,choose,load,reload,detail,close,forbidden,exportColumns,download}=useRoster(props,status=>emit('denied',status))
const changing=ref(false)
const allPages=computed(()=>pages(page.value,total.value??0))
const pending=computed(()=>term.value!==search.value.trim())
const unrestricted=computed(()=>sources[0]?.filter==='all')
const allowExport=computed(()=>props.permissions.includes('members.export') && props.permissions.includes('members.list'))
const show=computed({get:()=>!!selected.value,set:(open:boolean)=>{if(!open && !changing.value) close()}})
function changed(message:string,stay:boolean) {
  changing.value=false
  if(stay) void detail(selected.value)
  else close()
  ElMessage.success(message)
  void reload()
}
function review(section:string,id:string) {
  close()
  emit('review',section,id)
}
onMounted(()=>void load())
defineExpose({reload})
</script>
<template>
  <section class="desk-card roster">
    <div class="roster-tools">
      <div class="membership-filter" role="group" aria-label="会员资格">
        <button v-for="option in sources" :key="option.filter" :aria-pressed="option.filter===source.filter"
          type="button" @click="choose(option)">
          {{ option.label }}<span v-if="unrestricted || source.filter===option.filter">{{ counts(list,option.filter)??'—' }}</span>
        </button>
      </div>
      <div class="roster-search">
        <label><DeskIcon name="search"/><input v-model="search" type="search" maxlength="60" aria-label="搜索姓名或会员编号"
          placeholder="搜索姓名或会员编号" @keydown.enter.prevent="apply" /></label>
        <TableDownload v-if="allowExport && list?.items.length && !loading && !pending"
          :columns="exportColumns" :request="download" :title="name+'-会员名单'" csv>
          <DeskIcon name="download" />导出名单
        </TableDownload>
        <button v-else-if="allowExport" class="member-btn" disabled><DeskIcon name="download"/>导出名单</button>
      </div>
    </div>
    <div v-if="error" class="member-empty" role="alert">{{ error }} <button class="desk-link" @click="load(retry)">重试</button></div>
    <div class="roster-scroll">
      <table :class="{limited:!unrestricted}" :aria-busy="loading">
        <thead><tr>
          <th>姓名</th><th>会员编号</th><th>会员资格</th><template v-if="unrestricted"><th>主职务</th><th>兼任职务</th></template><th>操作</th>
        </tr></thead>
        <tbody>
          <tr v-for="item in list?.items" :key="item.id" :class="{current:selected===item.id}"
            @click="!loading && !pending && detail(item.id)">
            <td><div class="member-avatar"><span>{{ Array.from(item.cells[1]??'')[0] }}</span><b>{{ item.cells[1] }}</b></div></td>
            <td>{{ item.cells[0] }}</td>
            <td><span class="member-status" :class="{plain:item.cells[2]!=='正式在册'}">{{ item.cells[2] }}</span></td>
            <template v-if="unrestricted">
              <td>{{ item.titleNames?.[0] || '—' }}</td>
              <td>{{ item.titleNames?.slice(1).join('、') || '—' }}</td>
            </template>
            <td><button type="button" class="desk-link" :disabled="loading || pending" :aria-label="'查看详情 · '+item.cells[1]">查看详情 <DeskIcon name="right"/></button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!error && !list?.items.length" role="status" class="member-empty">
      {{ loading?'正在加载名单…':term?'没有匹配的会员':'暂无符合条件的成员' }}
      <button v-if="term && !loading" class="desk-link" @click="search='';apply()">清空搜索</button>
    </div>
    <footer v-if="list" class="roster-pager">
      <span>{{ loading?'加载中…':'共 '+(total??'—')+' 人 · 每页 '+pageSize+' 人' }}</span>
      <div v-if="list.items.length">
        <button :disabled="page===1||loading||pending" @click="load(page-1)">上一页</button>
        <template v-for="(n,i) in allPages" :key="n">
          <span v-if="i>0 && n-allPages[i-1]!>1">…</span>
          <button :aria-current="n===page?'page':undefined" :disabled="loading || pending || n===page" @click="load(n)">{{ n }}</button>
        </template>
        <button :disabled="!list.hasMore||loading||pending" @click="load(page+1)">下一页</button>
      </div>
    </footer>
    <el-drawer v-model="show" :with-header="false" title="会员详情" size="min(580px,100%)" class="member-drawer"
      modal-class="member-screen" :close-on-press-escape="!changing" :close-on-click-modal="!changing" destroy-on-close>
      <MemberDetail v-if="person && details" :key="person.id" v-bind="props" :row="person" :data="details"
        @close="close" @reload="detail(selected)" @review="review" @changed="changed" @busy="changing=$event"
        @denied="emit('denied',$event)" @failure="forbidden" />
      <div v-else class="member-empty" role="status">{{ detailError||'正在加载会员详情…' }}
        <button v-if="detailError" class="desk-link" @click="detail(selected)">重试</button>
        <button class="desk-link" @click="close">关闭</button>
      </div>
    </el-drawer>
  </section>
</template>
