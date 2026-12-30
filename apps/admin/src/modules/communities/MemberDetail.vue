<script setup lang="ts">
import {computed,onScopeDispose,ref} from 'vue'
import {officeApi,officeError,OfficeError,type OfficeTypes} from '../../services/office'
import {cell,type MemberScope,type Person} from './member-roster'
import DeskIcon from './DeskIcon.vue'
import TitleEditor from './TitleEditor.vue'

const props=defineProps<MemberScope & {row:Person;data:OfficeTypes['WorkPage']}>()
const emit=defineEmits<{close:[];reload:[];review:[section:string,id:string];denied:[status:number];failure:[error:unknown];
  changed:[message:string,stay:boolean];busy:[value:boolean]}>()
const client=officeApi(props.token)
const can=(permission:string)=>props.permissions.includes(permission)
const registered=computed(()=>props.row.cells[2]==='正式在册')
const other=computed(()=>props.actor && props.actor!==props.row.id)
const field=(key:string)=>cell(props.data,props.row,key)
const phone=computed(()=>field('绑定电话'))
const reveal=ref(false),editing=ref(false),busy=ref(false),error=ref(''),uncertain=ref(false)
const mask=(number:string)=>number==='—'?'—':number.length>7?number.slice(0,3)+' **** '+number.slice(-4):'****'
const actions={
  register:['认定为在册会员','请核实该成员符合本社群入会条件及会费要求。认定后将占用 1 个正式会员名额。','确认认定','已认定为在册会员'],
  remove:['移出社群','该成员将被移出本社群，不影响其他社群。如有管理任命或名单授权，须先解除。','确认移出','已移出本社群'],
  revoke:['撤销在册资格','撤销后立即释放 1 个名额，当前职务转为历史。重新入会不自动恢复原职务。此操作不会移出社群或自动退费。','确认撤销','已撤销在册资格并保留职务历史'],
} as const
type Action=keyof typeof actions
const pending=ref<Action>()
const allowed=(action:Action)=>other.value && !props.row.pending && !uncertain.value &&
  registered.value===(action==='revoke') && can('members.'+action)
const modal=computed({get:()=>!!pending.value,set:(open:boolean)=>{if(!open && !busy.value)pending.value=undefined}})
let active=true
onScopeDispose(()=>{active=false})
function lock(value:boolean) {busy.value=value; emit('busy',value)}
function updated() {
  lock(false)
  editing.value=false
  emit('changed','职务已更新',true)
}
async function submit() {
  const action=pending.value
  if(props.readOnly || !action || busy.value || !allowed(action)) return
  lock(true)
  error.value=''
  try {
    await client.officeAct(props.group,{action,target:props.row.id})
    if(active) emit('changed',actions[action][3],false)
  } catch(e) {
    if(!active) return
    if(e instanceof OfficeError && [401,403].includes(e.status)) {emit('failure',e);return}
    uncertain.value=!(e instanceof OfficeError) || e.status>=500 || e.status===409
    error.value=officeError(e)+(uncertain.value?' 请重新核对该会员的当前状态。':'')
  } finally {
    if(active) {lock(false);pending.value=undefined}
  }
}
</script>
<template>
  <TitleEditor v-if="editing" :group="group" :name="name" :actor="actor" :token="token" :member-id="row.id"
    @busy="lock" @denied="emit('denied',$event)" @cancel="editing=false;lock(false)" @saved="updated" />
  <section v-else class="member-bio">
    <header><h2>会员详情</h2><button class="desk-link" :disabled="busy" aria-label="关闭会员详情" @click="emit('close')"><DeskIcon name="close"/></button></header>
    <div class="member-body">
      <p
        v-if="readOnly"
        class="member-error"
      >
        社群处于保留期，仅可查看会员资料。
      </p>
      <section class="member-avatar">
        <span>{{ Array.from(row.cells[1]??'')[0] }}</span>
        <div><h2>{{ row.cells[1] }} <span class="member-status" :class="{plain:!registered}">{{ row.cells[2] }}</span></h2>
          <small>会员编号&emsp;{{ row.cells[0] }}</small>
        </div>
      </section>
      <section>
        <h3>基本资料</h3>
        <dl>
          <dt>所属社群</dt><dd>{{ name }}</dd>
          <template v-if="can('members.profile')">
            <dt>平台用户编号</dt><dd>{{ field('用户编号')||'—' }}</dd>
            <dt>所属行业</dt><dd>{{ field('行业')||'—' }}</dd>
          </template>
          <template v-if="can('members.contact') && phone">
            <dt>绑定电话</dt><dd>
              <button v-if="phone!=='—'" class="member-phone" type="button" :title="reveal?'隐藏号码':'查看完整号码'"
                :aria-label="reveal?'隐藏号码':'查看完整号码'" :aria-pressed="reveal" @click="reveal=!reveal">{{ reveal?phone:mask(phone) }}</button>
              <template v-else>—</template>
            </dd>
          </template>
        </dl>
      </section>
      <section v-if="row.titleNames || !registered">
        <h3>本群职务</h3>
        <template v-if="registered">
          <dl><dt>主职务</dt><dd>{{ row.titleNames?.[0]||'—' }}</dd>
            <dt>兼任职务</dt><dd>{{ row.titleNames?.slice(1).join('、')||'—' }}</dd></dl>
          <p class="member-tip"><DeskIcon name="info"/>职务用于展示会员身份。管理权限请在「管理员与权限」中单独设置。</p>
        </template>
        <p v-else>成为正式在册会员后才可以设置职务。</p>
      </section>
      <section>
        <h3>会员资格</h3>
        <p v-if="row.pending">{{ row.pendingSection==='fees.review'?'收费':row.pendingSection==='members.free'?'免费':'' }}在册申请待审核，需先处理这笔申请。</p>
        <p v-else-if="registered">已占用 1 个正式会员名额，兼任多个职务不额外占用名额。</p>
        <p v-else>当前不占用正式会员名额。直接认定前，请先核实会员资格及会费要求。</p>
      </section>
    </div>
    <div v-if="error" class="member-error" role="alert">{{ error }} <button class="desk-link" @click="emit('reload')">重新核对</button></div>
    <footer>
      <button v-if="allowed('revoke')" class="desk-link danger" :disabled="readOnly || busy" @click="pending='revoke'">撤销在册资格</button>
      <button v-if="allowed('remove')" class="desk-link danger" :disabled="readOnly || busy" @click="pending='remove'">移出社群</button>
      <button class="member-btn close" :disabled="busy" @click="emit('close')">关闭</button>
      <button v-if="row.pendingSection && row.pendingId && can(row.pendingSection)" class="member-btn main"
        @click="emit('review',row.pendingSection,row.pendingId)">查看待审申请</button>
      <button v-else-if="registered && can('members.title')" class="member-btn main" :disabled="readOnly || busy" @click="editing=true">设置职务</button>
      <button v-else-if="allowed('register')" class="member-btn main" :disabled="readOnly || busy" @click="pending='register'">认定为在册会员</button>
    </footer>
    <el-dialog v-model="modal" :title="pending?actions[pending][0]:''" width="min(470px,94%)"
      append-to-body :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy">
      <template v-if="pending">
        <strong>{{ name }} · {{ row.cells[1] }}（{{ row.cells[0] }}）</strong>
        <p style="font-size:15px;line-height:1.7">{{ actions[pending][1] }}</p>
      </template>
      <template #footer>
        <el-button :disabled="busy" @click="modal=false">取消</el-button>
        <el-button v-if="pending" :type="pending==='register'?'primary':'danger'" :loading="busy" @click="submit">{{ actions[pending][2] }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>
