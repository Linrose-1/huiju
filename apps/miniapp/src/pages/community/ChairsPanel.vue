<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import { api, errorMessage } from '@/services/api'
import type { Chair, Handover, ChairInput, HandoverReply, OfficeTypes } from '@/services/api/types'
import AdminMemberPicker from './AdminMemberPicker.vue'
const props = defineProps<{readOnly?:boolean;  group?: string; name?: string; owner?: boolean; bottom: number }>()
const ask = (content: string) => new Promise<boolean>(resolve => uni.showModal({ title:'请核对', content, success:r=>resolve(r.confirm), fail:()=>resolve(false) }))
const emit = defineEmits<{ changed: [] }>()
const states = { invited:'待接收', review:'待平台审核', accepted:'交接完成', rejected:'未通过或已拒绝', withdrawn:'已撤回', expired:'已过期', invalid:'已失效' }
const chairs = ref<Chair[]>([]), cases = ref<Handover[]>([])
const chosen = ref<Chair>(), password = ref(''), error = ref(''), more = ref(false), busy = ref(false)
let alive = true, revision = 0
onUnmounted(() => { alive = false; password.value = '' })
function date(value: string) { return new Date(value).toLocaleString() }
async function load() {
  if (busy.value) return
  const id = revision
  busy.value = true
  error.value = ''
  try {
    if (props.group) {
      const data = await api.chairs(props.group, chairs.value.length)
      if (!alive || id !== revision) return
      chairs.value.push(...data.items)
      more.value = data.hasMore
    } else {
      const data = await api.handovers(cases.value.length)
      if (!alive || id !== revision) return
      cases.value.push(...data.items)
      more.value = data.hasMore
    }
  } catch (e) { if (id === revision) error.value = errorMessage(e) }
  finally { if (id === revision) busy.value = false }
}
watch(()=>props.bottom,()=>{ if (more.value && !error.value) void load() })
watch(()=>props.group,()=>{
  revision++
  chairs.value = []
  chosen.value = undefined
  password.value = ''
  busy.value = more.value = false
  void load()
},{flush:'sync'})
onMounted(load)
async function run(text: string, submit: () => Promise<unknown>) {
  if (props.readOnly) return
  if (busy.value) return
  const id = revision
  busy.value = true
  error.value = ''
  try {
    if (!await ask(text) || !alive || id !== revision) return
    await submit()
    if (!alive || id !== revision) return
    uni.showToast({ title:'已处理' })
    emit('changed')
  } catch (e) { if (alive && id === revision) error.value = errorMessage(e) }
  finally { if (id === revision) {busy.value = false; password.value = ''} }
}
function appoint(person: OfficeTypes['DelegateDto'] & {communityNumber?:string}) {
  if (!props.group || !props.owner || !alive || busy.value) return
  const id = props.group
  const text = [props.name,person.name,person.communityNumber && '会员编号 '+person.communityNumber,
    '平台用户编号 '+person.number,'确认授予此人会长管理员权限？'].filter(Boolean).join('\n')
  void run(text, () => {
    if (!props.owner || props.group!==id) throw new Error('权限已变化，请重新选择社群')
    return api.changeChair(id, {action:'appoint',number:person.number})
  })
}
function change(action: Exclude<ChairInput['action'],'appoint'>, chair: Chair) {
  const code = chair.number
  if (!props.group || !code) return
  const detail = (chair?.name || '') + '（' + code + '）'
  const text = action === 'transfer' ? '向' + detail + '发起交接？对方须在 24 小时内确认，成功后你将仅保留会长管理员权限。'
    : '撤销' + detail + '的会长管理员权限及待接收的交接？'
  const id = props.group
  void run(text, () => api.changeChair(id, { action, number:code, password: action === 'transfer' ? password.value : undefined }))
}
function reply(item: Handover, action: HandoverReply['action']) {
  if (item.servicePaused) return
  const text = action === 'withdraw' ? '撤回交接' : action === 'decline' ? '拒绝接收' : item.manual ? '确认愿意接收，提交平台审核' : '接任负责人并立即生效'
  void run(item.community + ' · ' + text + '？', () => api.replyHandover(item.communityId, { id:item.id, action }))
}
</script>
<template>
  <view class="office-card">
    <view class="title">{{ group ? '会长管理员' : '我的交接通知 · 全部社群' }}</view>
    <template v-if="group">
      <view class="desc">社群编号 {{ group }}</view>
      <view v-for="chair in chairs" :key="chair.number" class="line">
        <view>{{ chair.name }} · {{ chair.number }} {{ chair.owner ? '（负责人）' : '' }} {{ chair.self ? '本人' : '' }}</view>
        <template v-if="owner && !chair.owner">
          <button class="office-btn link" :disabled="busy || readOnly" @click="chosen = chair; password = ''">交接给此人</button>
          <button class="office-btn link" :disabled="busy || readOnly" @click="change('remove',chair)">撤销权限</button>
          <template v-if="chosen?.number === chair.number">
            <view class="desc">请输入个人电脑密码核验身份。尚未设置时，请先到「社群管理 → 电脑端管理」设置。</view>
            <input class="office-input" v-model="password" password :maxlength="128" placeholder="个人电脑密码" />
            <button class="office-btn primary" :disabled="busy || readOnly || !password" @click="change('transfer',chair)">发起交接</button>
            <button class="office-btn link" @click="chosen = undefined; password = ''">取消</button>
          </template>
        </template>
      </view>
      <template v-if="owner && !readOnly">
        <view class="add-chair">添加会长管理员</view>
        <AdminMemberPicker
          :group="group"
          :bottom="bottom"
          :disabled="busy"
          @pick="appoint"
        />
      </template>
      <view class="desc">原负责人无法操作时，请由其他会长管理员或组织授权代表向平台提供社群编号、原因、组织归属和授权证明、接收人编号。</view>
    </template>
    <template v-else>
      <view v-for="item in cases" :key="item.id" class="line">
        <view>{{ item.community }} · {{ states[item.state] }}</view>
        <view class="desc">{{ item.manual ? '人工交接' : '负责人交接' }} · {{ item.previous }} → {{ item.next }}</view>
        <view class="desc">{{ item.state === 'invited' ? '有效期至 ' + date(item.expiresAt) : '发起于 ' + date(item.createdAt) }} {{ item.decision }}</view>
        <view
          v-if="item.servicePaused"
          class="note"
        >
          社群服务已暂停，暂不能办理交接
        </view>
        <template v-else-if="item.state === 'invited'">
          <template v-if="item.recipient">
            <button class="office-btn primary" :disabled="busy" @click="reply(item,'accept')">确认接收</button>
            <button class="office-btn link" :disabled="busy" @click="reply(item,'decline')">拒绝</button>
          </template>
          <button v-else-if="!item.manual" class="office-btn link" :disabled="busy" @click="reply(item,'withdraw')">撤回交接</button>
        </template>
      </view>
    </template>
    <view v-if="busy" class="desc">正在处理…</view>
    <template v-else-if="error"><view class="note">{{ error }}</view><button class="office-btn link" @click="emit('changed')">刷新重试</button></template>
    <button v-else-if="more" class="office-btn link" @click="load">加载更多</button>
    <view v-else class="desc">{{ group || cases.length ? '已显示全部' : '暂无交接通知' }}</view>
  </view>
</template>
<style scoped>
@import './office.css';
.add-chair{font-size:30rpx;font-weight:650;color:#172832;margin-top:28rpx}
.line{padding:26rpx 0;border-bottom:1rpx solid #e4ece7}.line .link{display:inline-block;padding:0 24rpx 0 0;line-height:60rpx}
</style>
