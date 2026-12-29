<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import { useChairs, type ChairScope } from './chair-tools'
import DeskIcon from './DeskIcon.vue'
import AdminPicker from './AdminPicker.vue'
import AdminPager from './AdminPager.vue'

const props=defineProps<ChairScope>()
const emit=defineEmits<{ changed:[]; notifications:[]; denied:[status:number] }>()
const {data,page,size,loading,busy,writing,error,retry,choosing,dialog,dialogError,confirming,password,
  canManage,choose,load,submit,resetDialog,invalidate}=useChairs(props,status=>emit('denied',status),action=>{
  ElMessage.success({appoint:'已任命会长管理员',remove:'已撤销会长管理员权限',transfer:'已发出交接邀请，等待对方接收'}[action])
  if (action==='transfer') emit('notifications')
  else emit('changed')
})
const transfer=computed(()=>dialog.value?.action==='transfer')
const removal=computed(()=>dialog.value?.action==='remove')
const title=computed(()=>transfer.value ? (confirming.value?'确认发起交接？':'交接社群负责人')
  : removal.value?'撤销会长管理员权限':'确认任命会长管理员')
function cancel() {
  if (writing.value) return
  if (confirming.value) confirming.value=false
  else resetDialog()
}
defineExpose({refresh:(replace=false)=>load(page.value,replace)})
</script>

<template>
  <section class="desk-card chairs-panel">
    <header class="chair-head">
      <div><h2>会长管理员</h2><span v-if="data" class="badge">{{ data.total }} 人</span>
        <span class="code">社群编号&emsp;{{ group }}</span>
      </div>
      <div>
        <button type="button" class="desk-link" :disabled="writing" @click="emit('notifications')">
          我的交接通知 <DeskIcon name="right" />
        </button>
        <button v-if="owner" type="button" class="chair-btn primary" :disabled="!canManage" @click="choosing=true">
          <DeskIcon name="plus"/>添加会长管理员
        </button>
      </div>
    </header>
    <div v-if="error" role="alert" class="chair-error">
      {{ error }} <button class="desk-link" type="button" :disabled="busy" @click="load(retry)">刷新重试</button>
    </div>
    <div v-if="!data && loading" class="chair-state" role="status">正在加载会长管理员…</div>
    <template v-if="data">
      <table class="chair-list" aria-label="会长管理员名单" :aria-busy="loading">
        <thead><tr><th>姓名</th><th>用户编号</th><th>管理身份</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="chair in data.items" :key="chair.number">
            <td><div class="person">
              <span class="avatar" aria-hidden="true">{{ Array.from(chair.name)[0] }}</span>
              <strong>{{ chair.name }}</strong><span v-if="chair.self" class="badge">本人</span>
            </div></td>
            <td data-label="用户编号">{{ chair.number }}</td>
            <td data-label="管理身份"><span v-if="chair.owner" class="badge owner">负责人</span><template v-else>会长管理员</template></td>
            <td>
              <div v-if="owner && !chair.owner && !chair.self" class="actions">
                <button v-if="!data.pendingNumber" type="button" class="desk-link" :disabled="!canManage" @click="choose('transfer',chair)">交接给此人</button>
                <button v-else-if="data.pendingNumber===chair.number" type="button" class="desk-link" :disabled="writing" @click="emit('notifications')">等待接收 · 查看交接</button>
                <span v-else class="badge">已有交接进行中</span>
                <button type="button" class="desk-link danger" :disabled="!canManage" @click="choose('remove',chair)">撤销权限</button>
              </div>
              <span v-else class="no-action">—</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!data.items.length" class="chair-state">暂无会长管理员</div>
      <AdminPager :page="page" :total="data.total" :busy="busy" :size="size" unit="人" @change="load" />
    </template>
    <aside>
      <p class="hint"><DeskIcon name="info"/>
        <span v-if="owner">负责人可以任免其他会长管理员。交接成功后，你仍是本社群的会长管理员。</span>
        <span v-else>只有负责人可以任免其他会长管理员或发起交接。你仍可为运营和助理管理员授权。</span>
      </p>
      <h3>原负责人无法操作？</h3>
      <p>其他会长管理员或组织授权代表可联系平台申请协助，需提供社群编号、交接原因、组织归属和授权证明、接收人编号。</p>
    </aside>
    <AdminPicker v-if="choosing && owner && active" :group="group" :token="token" chair
      @select="choose('appoint',$event)" @close="choosing=false" @denied="invalidate" />
    <el-dialog v-if="dialog && owner && active" :model-value="true" width="min(566px,94vw)" class="chair-dialog"
      align-center :title="title" :close-on-click-modal="false" :show-close="!writing"
      :close-on-press-escape="!writing" :before-close="resetDialog">
      <form class="chair-form" @submit.prevent="!confirming && submit()">
        <dl>
          <dt>当前社群</dt><dd>{{ name }}</dd>
          <template v-if="transfer"><dt>现负责人</dt><dd>{{ actorName || '本人' }}</dd></template>
          <dt>{{ transfer?'接收人':removal?'会长管理员':'待任命成员' }}</dt>
          <dd>{{ dialog.person.name }}&emsp;{{ dialog.person.number }}</dd>
        </dl>
        <p class="hint"><DeskIcon name="info" />
          <span v-if="transfer && confirming">发起后，对方将在「我的交接通知」收到邀请。对方确认前，你仍是本社群负责人。</span>
          <span v-else-if="transfer">接收人须在 24 小时内确认，此前可撤回。交接成功后，你仍为会长管理员，会员、套餐和历史数据不变。</span>
          <span v-else-if="removal">撤销后管理权限立即失效，发给此人的待接收交接也会失效。会员资格和展示职务保留。</span>
          <span v-else>可查看本社群全部看板、分配运营和助理权限。负责人身份保持不变。</span>
        </p>
        <div v-if="transfer && !confirming" class="verification">
          <label>个人电脑登录密码
            <input v-model="password" type="password" autocomplete="current-password" maxlength="128"
              placeholder="请输入个人电脑登录密码" required :disabled="writing" />
          </label>
          <small>可在小程序「社群管理 → 电脑端管理」设置密码。</small>
        </div>
        <p v-if="dialogError" class="dialog-error" role="alert">{{ dialogError }}</p>
        <footer>
          <button type="button" class="chair-btn" :disabled="writing" @click="cancel">{{ confirming?'返回':'取消' }}</button>
          <button v-if="confirming" type="button" class="chair-btn primary" :disabled="writing" @click="submit">{{ writing?'正在提交…':'确认发起' }}</button>
          <button v-else type="submit" class="chair-btn primary" :class="{remove:removal}" :disabled="writing || (transfer && !password)">
            {{ writing?'正在提交…':transfer?'发起交接':removal?'确认撤销':'确认任命' }}
          </button>
        </footer>
      </form>
    </el-dialog>
  </section>
</template>

<style scoped>
.chairs-panel.desk-card { padding:0; overflow:hidden; font-size:15px; overflow-wrap:anywhere }
.chair-head,.chair-head>div,.actions,.person,.chair-btn,.hint,.chair-error,.chair-form footer { display:flex;align-items:center;gap:12px }
.chair-head,.chair-head>div,.actions { flex-wrap:wrap }
.chair-head { min-height:83px;justify-content:space-between;padding:16px 22px }
.chair-head h2 { font-size:17px;margin:0 }
.code { color:var(--secondary);font-size:14px }
.badge { font-size:14px;border-radius:5px;padding:4px 10px;background:#f0f3f4;color:#526471;white-space:nowrap }
.owner,.avatar { color:var(--pine);background:var(--mint) }
.avatar { flex:none;width:34px;height:34px;display:grid;place-content:center;border-radius:50%;font-weight:600 }
.person strong { font-size:16px }
.chair-btn { height:40px;border:1px solid #ceded7;background:white;color:#066844;padding:0 18px;border-radius:6px;gap:8px;font-size:15px;justify-content:center;cursor:pointer }
.chair-btn.primary { background:#066844;color:white;border-color:#066844 }
.chair-btn.remove { background:#963c32;border-color:#963c32 }
.chair-btn:hover:enabled { filter:brightness(.93) }
button:disabled { opacity:.55;cursor:not-allowed }
.chair-state,.chair-error { padding:24px;text-align:center;justify-content:center;color:var(--secondary) }
.chair-error,.danger,.dialog-error { color:#983f32 }
.chair-error { flex-wrap:wrap }
.chair-list { width:100%;border-collapse:collapse;table-layout:fixed }
th,td { text-align:left;border-top:1px solid var(--edge);padding:10px 12px }
th { height:46px;background:#f5f8f7;font-weight:500;font-size:14px;color:var(--secondary) }
td { height:71px }
:is(th,td):first-child { width:22%;padding-left:24px }
:is(th,td):nth-child(2) { width:20% }
:is(th,td):nth-child(3) { width:20% }
.actions { gap:10px 24px }
aside { padding:10px 24px 22px;color:var(--secondary) }
aside h3 { margin:24px 0 8px;font-size:16px;color:var(--ink) }
p { margin:0;line-height:1.65 }
.hint { padding:14px 17px;background:#f0f7f3;color:#335b50;align-items:flex-start;border-radius:7px }
.hint .desk-icon { margin-top:3px }
:global(.chair-dialog.el-dialog) { padding:0; border-radius:12px; overflow:hidden; max-height:96dvh; overflow-y:auto }
:global(.chair-dialog .el-dialog__header) { padding:18px 56px 18px 28px;border-bottom:1px solid #dce7e4;line-height:30px }
:global(.chair-dialog .el-dialog__title) { font-size:20px;font-weight:600;color:#111f2b }
:global(.chair-dialog .el-dialog__headerbtn) { top:10px;right:9px }
.chair-form { padding:24px 28px 0;color:#111f2b;font-size:16px;overflow-wrap:anywhere }
.chair-form dl { display:grid;grid-template-columns:96px minmax(0,1fr);gap:16px;margin:0 0 20px;line-height:1.65 }
.chair-form dt,.verification small { color:#526471;font-size:15px }
.chair-form dd { margin:0 }
.chair-form .hint { font-size:15px;background:#fbf3ed;color:#754431 }
.verification { margin-top:20px }
.verification label { font-weight:600 }
.verification input { width:100%;margin:10px 0;display:block;height:46px;padding:0 13px;border:1px solid #cddad6;border-radius:6px;font-size:16px }
.verification small { font-size:14px;line-height:1.6 }
.dialog-error { margin-top:10px }
.chair-form footer { margin:24px -28px 0;padding:16px 28px;border-top:1px solid #dce7e4;justify-content:flex-end }
@media(max-width:1100px) {
  .chair-head,.chair-head>div { gap:10px }
  :is(th,td):nth-child(3) { width:17% }
  .actions { gap:8px 16px }
  .person { flex-wrap:wrap;gap:8px }
}
@media(max-width:760px) {
  .chair-head,aside { padding:16px }
  .chair-head>div { width:100%;justify-content:space-between }
  .code { width:100% }
  .chair-list,.chair-list tbody,.chair-list tr { display:block }
  .chair-list thead,.no-action { display:none }
  .chair-list tr { border-top:1px solid var(--edge);padding:12px 16px }
  .chair-list tr td:nth-child(n) { border:0;width:100%;padding:0;height:auto;display:flex;gap:16px;align-items:baseline;line-height:2 }
  td[data-label]::before { content:attr(data-label);color:var(--secondary);font-size:14px;flex:none }
  .person { margin-bottom:6px }
  .actions { padding:8px 0 }
  .badge { line-height:1.4 }
  .chair-btn { padding:0 12px }
  .chair-form { padding:18px 18px 0 }
  .chair-form dl { grid-template-columns:5em minmax(0,1fr);gap:10px }
  .chair-form footer { margin:18px -18px 0;padding:14px 18px }
}
</style>
