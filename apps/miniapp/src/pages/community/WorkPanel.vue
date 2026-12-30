<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { api as client, errorMessage as message } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'
import { tabs, workMenu } from './work-menu'
const props = defineProps<{readOnly?:boolean; area?:string;group:string;permissions:string[];bottom:number;initial?:string;upcoming?:boolean;analysis?:boolean}>()
const session=useSessionStore()
async function confirmAction(title:string,content:string) {
  return (await uni.showModal({title,content,confirmText:'确认',cancelText:'取消'})).confirm
}
type Row=OfficeTypes['WorkRow']
type Section=OfficeTypes['WorkInput']['section']
type Fee=OfficeTypes['OfficeFeeInput']
const verbs={register:'认定在册',revoke:'撤销在册',remove:'移出社群',free:'通过免费入会',paid:'核对并通过',unpublish:'下架活动',restore:'恢复活动',
  hideComment:'隐藏评论',hideReview:'隐藏点评',removePost:'下架帖子',restorePost:'恢复帖子',open:'查看名单'}
const menu = computed(() => workMenu(props.permissions).filter(group =>
  group.links.length && (!props.area || props.area === group.area)).map(group=>props.analysis ? {
    ...group, links:group.links.filter(t=>t.key===props.initial || (props.initial==='members.active' && t.key==='members.actions'))
  }:group))
const upcoming=ref(props.upcoming??false)
const rosterFilters=[{key:'active',label:'有效报名'},{key:'cancelled',label:'已取消'},{key:'all',label:'全部报名'}] as const
const rosterStatus=ref<'all'|'active'|'cancelled'>('active')
const section=ref<Section>(),activity=ref<string>(),busy=ref(false),error=ref(''),notice=ref('')
// 看板内嵌的工作区没有 area，继续允许在原处切换栏目。
const daily = computed(() => props.area === '活动' || props.area === '商友圈')
const detail = computed(() => daily.value || props.area === '会费')
const captions:Partial<Record<Section,string>> = {
  'activity.stats':'活动统计', 'activity.list':'全部活动', 'activity.roster':'选择活动查看名单',
  registrations:'报名名单', 'activity.moderate':'活动展示状态', 'activity.feedback':'活动评论', reviews:'活动点评',
  'circle.stats':'内容统计', 'circle.list':'全部帖子', 'circle.review':'展示中的帖子', 'circle.moderate':'帖子展示状态',
  'fees.settings':'入会方式', 'fees.follow':'当前收费申请', 'fees.ledger':'历次收费申请',
}
const caption = computed(() => upcoming.value ? '24 小时内开始' : section.value && captions[section.value])
const rosterDetail = computed(() => daily.value && section.value === 'registrations')
const namedRows = computed(() => daily.value && !rosterDetail.value && !section.value?.endsWith('.stats'))
const rows=ref<Row[]>([]),columns=ref<string[]>([]),more=ref(false),note=ref(''),ready=ref(false)
const target=ref<Row>(),proof=ref(''),reason=ref(''),qr=ref('')
const paid=ref(false),amount=ref(''),instructions=ref(''),version=ref(''),upload=ref<Fee['qr']>()
const reviewing=computed(()=>target.value?.action==='free'||target.value?.action==='paid')
const rejecting=ref(false),proofReady=ref(false),revision=ref(0)
const canDecide=computed(()=>target.value?.action!=='paid'||(!!proof.value&&proofReady.value))
const needReason=computed(()=>rejecting.value||['hideComment','hideReview','removePost','restorePost','unpublish','restore'].includes(target.value?.action||''))
let active=true
onUnmounted(()=>{active=false;close()})
function close() {
  revision.value++
  proofReady.value=rejecting.value=busy.value=false
  proof.value=reason.value=error.value=''
  target.value=undefined
}
watch([()=>props.group,()=>props.permissions.join(','),()=>session.epoch],()=>{
  close()
  rows.value=[]; columns.value=[]; section.value=undefined
  notice.value=note.value=''
  ready.value=more.value=false
},{flush:'sync'})
async function load(append=false) {
  if (!active || !section.value || busy.value || (append && !more.value)) return
  error.value=''
  if (!append) {
    close(); rows.value=[]; columns.value=[]; ready.value=more.value=false
    note.value=qr.value=''; upload.value=undefined
  }
  const turn=revision.value
  busy.value=true
  try {
    const result=await client.officeWork(props.group,{section:section.value,activity:activity.value,upcoming:upcoming.value,status:section.value==='registrations'?rosterStatus.value:undefined,offset:rows.value.length,limit:20})
    if (!active || turn!==revision.value) return
    rows.value.push(...result.items.filter(item=>!rows.value.some(r=>r.id===item.id)))
    columns.value=result.columns; note.value=result.note||''; more.value=result.hasMore; ready.value=true
    if (section.value==='fees.settings') {
      const first=result.items[0]
      paid.value=first?.cells[0]==='收费'
      amount.value=paid.value?first?.cells[1]||'':''
      instructions.value=first?.cells[2]||''; version.value=first?.id||''; qr.value=result.qr||''
    }
  } catch(e) { if(turn===revision.value) error.value=message(e) }
  finally { if(turn===revision.value) busy.value=false }
}
function choose(next:Section,id?:string) {
  if (busy.value) return
  if(next==='fees.review'||next==='members.free'){emit('review',next);return}
  upcoming.value=false
  rosterStatus.value='active'
  section.value=next; activity.value=id; notice.value=''
  void load()
}
function canInspect(row:Row) {
  return row.action==='open' || row.action==='paid' || row.action==='free'
}
async function start(row:Row) {
  if (!active || busy.value || !row.action) return
  if (row.action==='free' && !props.permissions.includes('members.free')) return
  if (row.action==='paid' && !props.permissions.includes('fees.review')) return
  if (row.action==='open') return choose('registrations',row.id)
  if (props.readOnly && !canInspect(row)) return
  close(); notice.value=''; target.value=row
  if (row.action!=='paid') return
  const turn=revision.value
  busy.value=true
  try {
    const {image}=await client.officeProof(props.group,{target:row.id})
    if (turn!==revision.value) return
    proof.value=image
    if (!image) error.value='缴费凭证未加载，请重试'
  } catch(e) { if(turn===revision.value) error.value=message(e) }
  finally { if(turn===revision.value) busy.value=false }
}
function onProofImage(event:{currentTarget:unknown}, success:boolean) {
  const target=event.currentTarget as {dataset?:{revision?:number|string}} | null
  const turn=target?.dataset?.revision
  if (turn!==undefined) proofRendered(turn,success)
}
function proofRendered(turn:number|string, success:boolean) {
  if (Number(turn)!==revision.value || !proof.value || target.value?.action!=='paid') return
  proofReady.value=success
  if (!success) {
    proof.value=''
    error.value='缴费凭证无法显示，请重新加载'
  }
}
function setRejecting(value:boolean) {
  if (props.readOnly || busy.value || !reviewing.value || !canDecide.value) return
  rejecting.value=value
  reason.value=error.value=''
}
async function submit() {
  if (props.readOnly) return
  const row=target.value
  if (!active || !row?.action || row.action==='open' || busy.value || !canDecide.value) return
  const reject=reviewing.value && rejecting.value
  const detail=needReason.value?reason.value.trim():''
  if (needReason.value && (!detail || Array.from(detail).length>500)) {
    error.value=reject?'请填写 1 至 500 字的不通过原因':'请填写 1 至 500 字的处理原因'
    return
  }
  const turn=revision.value,group=props.group
  const action=reject?(row.action==='free'?'rejectFree':'rejectPaid'):row.action
  const title=reject?'确认不通过这份申请？':'确认'+verbs[row.action]
  const content=row.cells.slice(0,2).join(' · ')+(reject?
    '\n向申请人展示的原因\n'+detail+(row.action==='paid'?'\n此操作不会退款。':''):'')
  busy.value=true;error.value=''
  try {
    if (!await confirmAction(title,content) || !active || turn!==revision.value || !canDecide.value) return
    await client.officeAct(group,{target:row.id,action,reason:detail})
    if (turn!==revision.value) return
    notice.value=reject?'已标记为不通过，申请人可查看原因并重新申请':'处理成功'
  } catch(e) { if(turn===revision.value) error.value=message(e);return }
  finally { if(turn===revision.value) busy.value=false }
  await load()
}
async function saveFee() {
  if (props.readOnly) return
  if (busy.value) return
  if (paid.value && (!/^\d{1,8}(\.\d{1,2})?$/.test(amount.value) || Number(amount.value)<=0)) {error.value='请输入正确的收费金额';return}
  const input:Fee={mode:paid.value?'paid':'free',amountCents:paid.value?Math.round(Number(amount.value)*100):0,
    instructions:paid.value?instructions.value:'',version:version.value,qr:paid.value?upload.value:undefined}
  busy.value=true
  try {
    if (!await confirmAction('确认更新会费和收款设置',paid.value?'每人 '+amount.value+' 元，请核实收款方':'改为免费入会') || !active) return
    await client.officeFee(props.group,input)
    notice.value='会费设置已保存'
  } catch(e) { error.value=message(e);return }
  finally { busy.value=false }
  await load()
}
function useQr(base64:string) {
  const mimeType=base64.startsWith('iVBOR')?'image/png':base64.startsWith('/9j/')?'image/jpeg':undefined
  if (!mimeType || base64.length>2796204) {error.value='请选择 2 MB 以内的 PNG 或 JPG 收款码';return}
  upload.value={base64,mimeType}; qr.value='data:'+mimeType+';base64,'+base64; error.value=''
}
const emit=defineEmits<{picking:[value:boolean];review:[section:string]}>()
async function pickImage() {
  if (props.readOnly) return
  if (busy.value) return
  busy.value=true; emit('picking',true)
  try {
    const result=await uni.chooseImage({count:1,sizeType:['original'],sourceType:['album']})
    const path=result.tempFilePaths[0]
    if (path) useQr(await new Promise<string>((resolve,reject)=>uni.getFileSystemManager().readFile({
      filePath:path,encoding:'base64',success:r=>resolve(String(r.data)),fail:reject})))
  } catch(e) {if (!String((e as {errMsg?:string})?.errMsg).includes('cancel')) error.value='无法读取收款码，请重新选择'}
  finally {busy.value=false;emit('picking',false)}
}
watch(()=>props.bottom,()=>{if (!target.value && !error.value) void load(true)})

if (props.initial) {
  const initial=tabs.find(t=>t.section===props.initial && props.permissions.includes(t.key))
  if(initial) {section.value=initial.section;void load()}
}
</script>
<template>
  <view v-if="menu.length" class="office-card" :class="{'work-detail':detail}">
    <template v-if="!detail">
      <view class="title">{{ area ? area + '管理' : '日常管理' }}</view>
      <view v-for="group in menu" :key="group.area" class="bar">
        <text v-if="!area" class="area">{{ group.area }}</text>
        <button class="office-btn" v-for="link in group.links" :key="link.section" :disabled="busy" :class="{primary:section===link.section || (link.section==='activity.roster' && section==='registrations')}" @click="choose(link.section)">{{ link.label }}</button>
      </view>
    </template>
    <view v-if="section" class="entry">
      <view v-if="!target" class="bar">
        <text v-if="detail" class="work-caption">{{caption}}</text>
        <button class="office-btn" v-if="upcoming" :disabled="busy" @click="choose('activity.list')">{{detail?'查看全部':'24 小时内开始 · 查看全部'}}</button>
        <button class="office-btn" v-if="section==='registrations'" :disabled="busy" @click="choose('activity.roster')">返回场次</button>
        <button class="office-btn" :disabled="busy" @click="load()">{{detail && error && !ready ? '重新加载' : '刷新'}}</button>
      </view>
      <view v-if="!target && section==='registrations'" class="bar">
        <button class="office-btn" v-for="s in rosterFilters" :key="s.key" :disabled="busy" :class="{primary:rosterStatus===s.key}" @click="rosterStatus=s.key;load()">{{s.label}}</button>
      </view>
      <view v-if="note" class="desc">{{ area==='会费' && section==='fees.follow' ? '查看会员当前的收费申请进度，暂不含到期和续费记录。' : note }}</view>
      <view v-if="notice" class="desc">{{ notice }}</view>
      <view v-if="target && target.action" class="entry">
        <view class="title">{{ target.action==='free'?'免费入会审核':target.action==='paid'?'收费入会审核':verbs[target.action] }}</view>
        <view v-for="(value,index) in target.cells" :key="index">{{ columns[index] }} · {{ value }}</view>
        <image mode="widthFix" v-if="proof" :key="revision" class="picture" :src="proof" :data-revision="revision"
          @load="onProofImage($event,true)" @error="onProofImage($event,false)" />
        <view v-if="proof && !proofReady" class="desc">正在显示缴费凭证…</view>
        <view v-if="rejecting" class="note">不通过原因将展示给申请人，请说明需要补充或修改的内容。{{target.action==='paid'?'此操作不会退款。':''}}</view>
        <textarea class="office-textarea" v-if="needReason" v-model="reason" :disabled="readOnly || busy"
          :placeholder="rejecting?'填写不通过原因（1 至 500 字）':'填写处理原因'" :maxlength="500" />
        <view class="bar">
          <template v-if="canDecide && !readOnly">
            <button class="office-btn primary" :disabled="readOnly || busy" @click="submit">{{ rejecting?'确认不通过':verbs[target.action] }}</button>
            <button v-if="reviewing" class="office-btn" :disabled="readOnly || busy" @click="setRejecting(!rejecting)">{{ rejecting?'取消不通过':'不通过' }}</button>
          </template>
          <button
            v-else-if="target.action==='paid' && !proof"
            class="office-btn"
            :disabled="busy"
            @click="start(target)"
          >
            重新加载凭证
          </button>
          <button class="office-btn" :disabled="busy" @click="close">返回列表</button>
        </view>
      </view>
      <view v-else-if="section==='fees.settings' && ready && readOnly">
        <view>{{ !version ? '暂未设置入会方式' : paid ? '收费入会' : '免费入会' }}</view>
        <template v-if="paid">
          <view>每人会费 {{ amount }} 元</view>
          <view v-if="instructions" class="fee-instructions">
            线下收款说明 · {{ instructions }}
          </view>
          <image
            v-if="qr"
            mode="widthFix"
            :src="qr"
            class="picture"
          />
        </template>
        <view class="desc">重新开通后可调整会费和收款设置。</view>
      </view>
      <view v-else-if="section==='fees.settings' && ready">
        <view class="bar">
          <button
            class="office-btn"
            :disabled="readOnly || busy"
            :class="{primary:!paid}"
            @click="paid=false"
          >
            免费入会
          </button>
          <button
            class="office-btn"
            :disabled="readOnly || busy"
            :class="{primary:paid}"
            @click="paid=true"
          >
            收费入会
          </button>
        </view>
        <template v-if="paid">
          <view>每人会费（元）</view>
          <input class="office-input" v-model="amount" :disabled="readOnly" placeholder="请输入金额" :maxlength="11" />
          <view>线下收款说明</view>
          <textarea class="office-textarea" v-model="instructions" :disabled="readOnly" placeholder="请填写缴费方式及核对说明" :maxlength="1000" />
          <view>收款码</view>
          <image mode="widthFix" v-if="qr" :src="qr" class="picture" />
          <button class="office-btn" :disabled="readOnly || busy" @click="pickImage">选择收款码</button>
        </template>
        <view class="bar"><button :disabled="readOnly || busy" class="office-btn primary" @click="saveFee">保存会费设置</button></view>
      </view>
      <template v-else-if="ready">
        <view v-for="row in rows" :key="row.id" class="entry">
          <view v-if="rosterDetail" class="roster-head">
            <text class="row-title">{{row.cells[1] || '未填写名称'}}</text>
            <text class="attendance" :class="row.cells[2]==='已到场'?'arrived':'desc'">{{row.cells[2]}}</text>
          </view>
          <view class="grid">
            <template v-for="(value,index) in row.cells" :key="index">
              <view v-if="namedRows && index===0 && value" class="row-title">{{value}}</view>
              <view v-else-if="!rosterDetail || (index!==1 && index!==2)"><text class="desc">{{ columns[index] }} · </text>{{ value }}</view>
            </template>
          </view>
          <view
            v-if="row.action && (!readOnly || canInspect(row))"
            class="bar"
          >
            <button
              class="office-btn"
              :disabled="busy"
              @click="start(row)"
            >
              {{ row.action==='paid' ? (readOnly?'查看凭证':'核对凭证') : row.action==='free' ? (readOnly?'查看申请':'审核申请') : verbs[row.action] }}
            </button>
          </view>
        </view>
        <button class="office-btn" v-if="more" :disabled="busy" @click="load(true)">{{error?'重试加载':'加载更多'}}</button>
        <view v-else-if="!busy" class="desc">{{ rows.length?'已显示全部':area==='会费'?'暂无收费入会申请':'暂无记录' }}</view>
      </template>
      <view v-if="busy" class="desc">正在处理…</view>
      <view v-if="error" class="note">{{ error }}</view>
    </view>
  </view>
</template>
<style scoped>
@import "./office.css";
.office-card { overflow-wrap: anywhere; line-height: 1.6; color: #172832 }
.office-card.work-detail { border:1rpx solid #ecefeb; border-radius:18rpx; padding:0 26rpx }
.work-detail > .entry { padding:0 0 12rpx; border-top:0 }
.work-caption { flex:1; font-size:30rpx; font-weight:650 }
.row-title { font-size:30rpx; font-weight:600 }
.roster-head { display:flex; gap:16rpx; justify-content:space-between; align-items:center; margin-bottom:12rpx }
.attendance { flex-shrink:0; font-size:26rpx; margin:0 }
.arrived { color:#15533f }
.bar { display: flex; align-items: center; flex-wrap: wrap; gap: 16rpx; margin: 20rpx 0 }
.entry { border-top: 1rpx solid #d9e0dd; padding: 24rpx 0 }
.office-card .office-btn { margin: 0; padding: 14rpx 22rpx; font-size: 27rpx; line-height: 1.6; background: #edf5f1; border: 0; border-radius: 16rpx; color: #15533f }
.office-card .office-btn::after { border: 0 }
.office-card .office-btn.primary { background: #15533f; color: #fff }
.area { font-weight: 600; min-width: 100rpx }
.grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(380rpx,1fr)); gap: 12rpx }
.fee-instructions { white-space: pre-wrap; overflow-wrap: anywhere }
.picture { display: block; width: 100%; margin: 24rpx 0 }
.office-card .office-textarea { display: block; width: 100%; box-sizing: border-box; min-height: 180rpx; margin: 20rpx 0 }
</style>
