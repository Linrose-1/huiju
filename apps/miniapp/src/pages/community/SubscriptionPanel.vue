<script setup lang="ts">
import { computed,inject,onMounted,onUnmounted,ref,watch } from 'vue'
import { choosePaymentProof,paySubscription } from '@/services/wechat/subscribe'
import { api,errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
import { useSessionStore } from '@/stores/session'
const props=defineProps<{group:string;bottom:number}>()
const emit=defineEmits<{picking:[value:boolean]}>()
const session=useSessionStore()
// The opening page also uses this component, without a management permission check.
const proofAccess=inject('officeProofAccess',ref<boolean|null>(true))
type Input=OfficeTypes['PlanRequest']
type Data=OfficeTypes['Subscription']
type Action=NonNullable<Input['action']>
const actions:Record<Action,string>={trial:'开通试用',extend:'试用延期',buy:'购买套餐',renew:'续费或升降级',add:'本期增购',next:'下期补购'}
const payment={pending:'待平台核款',paid:'已收款',free:'免费',closed:'已关闭'}
const labels:Record<string,string>={manual:'人工',bank:'对公',wechat:'微信',future:'取消下期',whole:'整体退订',restore:'归档恢复',unapplied:'异常收款退回',
  waiting:'待审核',approved:'已通过',denied:'已拒绝',withdrawn:'已撤回',processing:'渠道处理中',failed:'退款失败',done:'已退',zero:'无需退款',due:'待退款',cancelled:'已取消'}
const money=(v:number)=>'¥'+(v/100).toFixed(2)
const refundImpact=(kind:string)=>kind==='future'
  ? '仅取消下期套餐，本期服务不受影响。'
  : '申请当天计为已使用。次日起如仍待审核，暂停新增业务。审核通过后立即停服。'
const daysLeft=(part:OfficeTypes['RefundPart'])=>part.duration>0
  ? '剩余 '+part.remaining+' 天 / 共 '+part.duration+' 天'
  : ''
const channel=ref<'wechat'|'bank'|'manual'>('manual')
const payer=ref(''),reason=ref(''),disputed=ref(false),extraReview=ref<string>()
const waiting=computed(()=>data.value?.reviews?.find(r=>r.state==='waiting'))
const pendingBank=computed(()=>data.value?.orders.find(o=>o.quote.id===data.value?.pending?.id))
const submitted=computed(()=>pendingBank.value?.proof)
const latePayers=ref<Record<string,string>>({})
const channels=computed(()=> (['manual','bank','wechat'] as const).filter(k=>data.value?.catalog.billing?.[k]))
const cycle=(m:number)=>m===12?'年付':m===3?'季付':m===1?'月付':'试用'
const data=ref<Data>(),error=ref(''),notice=ref(''),busy=ref(false),expanded=ref('')
const shownPending=ref(''),shownRefund=ref(''),shownReview=ref('')
const refundOpen=computed(()=>!!data.value?.refund && shownRefund.value===data.value.refund.fingerprint)
function toggleRefund() {
  shownRefund.value=refundOpen.value?'':data.value?.refund?.fingerprint??''
}
const action=ref<Action>(),tier=ref(0),months=ref(1),extra=ref(0)
const quote=computed(()=>data.value?.pending??data.value?.preview)
const paymentHint=computed(()=>{
  if (quote.value && !quote.value.months) return ''
  const method=data.value?.pending ? data.value.pendingChannel
    : quote.value && channels.value.includes(channel.value) ? channel.value
    : channels.value.length===1 ? channels.value[0] : undefined
  if(method==='bank') return '对公转账核款后生效。'
  if(method==='manual' && !data.value?.pending) return '请联系平台人工办理。'
  if(method==='wechat') return '请在订单中确认微信支付。'
  return ''
})
const choosePlan=computed(()=>action.value==='buy'||action.value==='renew')
const available=computed(()=>{
  const s=data.value,items:Action[]=[]
  if(!s || s.pending) return items
  if(s.status==='已开通') return items
  if(s.status==='已归档') return s.recovery==='approved'?['buy' as const]:[]
  if(s.trialAvailable) items.push('trial')
  if(!s.current || s.status==='保留期' || s.status==='试用中') items.push('buy')

  if(s.current?.months && s.status!=='保留期') {
    if(!s.next) items.push('renew')
    if(s.status!=='续费宽限') {
      items.push('add')
      if(s.next) items.push('next')
    }
  }
  return items
})
const currentLabel=computed(()=>{
  const plan=data.value
  if (plan?.until || plan?.status==='已归档' || plan?.status==='保留期') return '上期'
  return plan?.status==='续费宽限' ? '到期套餐' : '本期'
})
const periods=computed(()=>[data.value?.current,data.value?.next].filter((v):v is OfficeTypes['PlanTerm']=>!!v))
const itemText=(q:OfficeTypes['PlanQuote'])=>[actions[q.action]+' · '+q.name+' '+cycle(q.months),q.start+' 至 '+q.end,
  '基础 '+q.base+' 人 · 增购后共 '+(q.base+q.extra)+' 人',
  q.price?'原价 '+money(q.price)+' · 减免 '+money(q.discount):'',
  q.quantity?'增购 '+money(q.unit)+' × '+q.quantity+' 人 × '+q.billed+'/'+q.duration+' 天 = '+money(q.seatsFee):'',
  q.gift && q.months?'付费至 '+q.paidEnd+'，另赠 '+q.gift+' 天':'',
  '合计 '+money(q.total)].filter(Boolean).join('\n')
let alive=true
let resumeProof: ((allowed:boolean)=>void) | undefined
function finishWaiting(allowed:boolean) {
  resumeProof?.(allowed)
  resumeProof=undefined
}
watch(proofAccess,allowed=>{ if(allowed!==null) finishWaiting(allowed) },{flush:'sync'})
onUnmounted(()=>{alive=false;finishWaiting(false)})
function clearRefundPreview(keepNote=false) {
  if(data.value) data.value.refund=undefined
  extraReview.value=undefined
  shownRefund.value=''
  if(!keepNote) {reason.value='';disputed.value=false}
}
function choose(a?:Action) {
  if(busy.value) return
  clearRefundPreview()
  channel.value=channels.value[0]??'manual'
  action.value=a;tier.value=data.value?.current?.tier??0;months.value=data.value?.current?.months||1
  extra.value=a==='add'||a==='next'?1:0
  error.value=notice.value=''
  if(data.value) data.value.preview=undefined
}
const tiers=computed(()=>data.value?.catalog.tiers.map(t=>t.name+' · 基础 '+t.base+' 人')??[])
const prefix=ref('')
const cycles=[1,3,12]
const cycleOptions=computed(()=>data.value?.catalog.tiers[tier.value]?.prices.map((p,i)=>cycle(cycles[i])+' · '+(p.price?money(p.price-p.discount):'暂未定价'))??[])
const appendFailed=ref(false)
onMounted(()=>void run('view'))
watch(()=>props.bottom,()=>{if(!error.value && data.value?.hasMore && !action.value) void run('view',true)})
async function run(command:Input['command'],append=false) {
  if(busy.value || (append && !data.value?.hasMore)) return
  const q=quote.value
  const body:Input={command,limit:8,offset:append?Math.max(data.value?.orders.length??0,data.value?.reviews?.length??0):0}
  if(command==='submit'||command==='preview') Object.assign(body,{action:action.value,tier:tier.value,months:months.value,extra:Number(extra.value)})
  if(data.value?.status==='待开通' && (command==='preview'||command==='submit')) {
    body.prefix=prefix.value.trim().toUpperCase()
    if(!/^[A-Z]{2}$/.test(body.prefix)){error.value='请填写两位社群编号前缀';return}
  }
  const change=command==='submit'||command==='close'
  if(change && !q) return
  busy.value=true;error.value=notice.value=''
  try {
    if(command==='submit' && q?.months) body.channel=channel.value
    if(change && q) {
      const content=command==='close'?'只关闭未收款申请，已付款请先联系平台核对。':
        data.value?.name+' · '+actions[q.action]+'，合计 '+money(q.total)+(q.months?'，选择'+labels[channel.value]+'办理。':'，确认立即生效？')
      const ok=await new Promise<boolean>(resolve=>uni.showModal({title:'核对订阅',content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
      if(!ok || !alive) return
      body.id=q.id;body.fingerprint=q.fingerprint
    }
    const result=await api.subscription(props.group,body)
    if(!alive) return
    if(append && data.value) {
      const existing=data.value.reviews??[]
      result.reviews=[...existing,...(result.reviews??[]).filter(r=>!existing.some(x=>x.id===r.id))]
      const ids=new Set(data.value.orders.map(r=>r.quote.id))
      result.orders=[...data.value.orders,...result.orders.filter(r=>!ids.has(r.quote.id))]
    }
    data.value=result
    if(command!=='preview') action.value=undefined
    if(change) notice.value=command==='close'?'订单已关闭':result.pending?'已提交，请按订单渠道办理。':'试用已开通'
  } catch(e) {
    if(alive) {appendFailed.value=append;error.value=errorMessage(e)+(change?'。请先刷新核对订单。':'')}
  } finally {busy.value=false}
}
// 在同步作用域捕获账号与社群，避免微信端将异步函数内的块级变量提升后遮蔽会话。
function settlementContext(source:Data) {
  const group=props.group, epoch=session.epoch
  return {group,current:()=>alive && group===props.group && epoch===session.epoch && data.value===source}
}
function confirmSettlement(title:string,body:Input,late:boolean,refund:Data['refund']) {
  const content=body.command==='restore'?'提交归档恢复审核，审核通过后仍需重新购买。':
    body.command==='withdraw'?'撤回申请，原期限不顺延。':
    body.command==='proof'?[(late?'补交凭证，订单保持关闭，请勿重复付款。':'提交凭证，等待平台核款。'),body.id,body.payer].join(' · '):
    refund ? labels[refund.kind]+' · 可退 '+money(refund.total)+'。'+refundImpact(refund.kind) : ''
  if (!content) return false
  return new Promise<boolean>(resolve=>uni.showModal({title,content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
}
async function settle(command:Input['command'],id?:string,kind?:Input['kind']) {
  if(!data.value || busy.value) return
  const {group,current}=settlementContext(data.value)
  const order=data.value.orders.find(o=>o.quote.id===id)
  const late=order?.state==='closed'
  const refund=data.value.refund
  let result:Data
  const body:Input={command,id,kind,offset:0,limit:8}
  if(command==='request'||command==='supplement'||command==='restore') body.reason=reason.value||undefined
  busy.value=true;error.value=notice.value='';appendFailed.value=false
  try {
    if(command==='refundPreview') {
      // 新核算开始即撤掉旧报价，失败时也不能把整期和下期的确认按钮混用。
      clearRefundPreview(refund?.kind===kind && extraReview.value===id)
    }
    if(command==='proof') {
      if(!order || order.channel!=='bank' || order.proof){error.value='请刷新并核对原订单';return}
      body.payer=(late?latePayers.value[order.quote.id]:payer.value)?.trim()
      if(!body.payer){error.value='请填写原付款方';return}
      body.proofRevision=order.proofRevision
      emit('picking',true)
      try {
        body.proof=await choosePaymentProof()
        if(!current()) return
        if(proofAccess.value===null) await new Promise<boolean>(resolve=>{resumeProof=resolve})
        if(!current() || !proofAccess.value) return
      } finally { emit('picking',false) }
    }
    if(command==='restore' && !body.reason){error.value='请填写归属和恢复申请说明';return}
    if(command==='request'||command==='supplement') {
      if (!refund || refund.kind!==kind || extraReview.value!==id) {error.value='请先重新核算退订金额';return}
      body.disputed=disputed.value;body.fingerprint=refund.fingerprint
    }
    if(!['refundPreview','query','pay'].includes(command)) {
      if(!await confirmSettlement(data.value.name,body,late,refund) || !current() || (command==='proof' && !proofAccess.value)) return
    }
    result=await api.subscription(group,body)
    if(!current()) return
    if(result.payment) {
      await paySubscription(result.payment)
      if(!current()) return
      result=await api.subscription(group,{command:'query',id,offset:0,limit:8})
      if(!current()) return
    }
    if(command==='refundPreview') extraReview.value=id
    else {
      if(command==='proof' && id && late) delete latePayers.value[id]
      else payer.value=''
      reason.value='';disputed.value=false
      notice.value=command==='proof'?'已提交凭证，等待平台核款，请勿重复转账。':result.pendingChannel==='wechat'?'尚未确认到账，请先查询原订单，勿重复支付':'请核对最新记录。'
    }
    action.value=undefined;data.value=result
  } catch(e) {if(current()) error.value=errorMessage(e)+'。请刷新核对原单。'}
  finally {busy.value=false}
}
</script>
<template>
  <view class="sub">
    <view class="row"><text class="title">订阅中心</text><button class="plan-btn" :disabled="busy" @click="run('view')">刷新订阅</button></view>
    <template v-if="data">
      <view>{{data.name}} · {{data.status}} · 正式在册 {{data.used}} 人</view>
      <view v-for="(t,i) in periods" :key="t.id" class="card">
        <view class="title">{{ i ? '下期 · 待生效' : currentLabel }} · {{t.name}} {{cycle(t.months)}}</view>
        <view>{{t.start}} 至 {{t.end}}</view>
        <view v-if="t.paidEnd && t.paidEnd!==t.end">付费至 {{t.paidEnd}}，其后为赠送期</view>
        <view>基础 {{t.base}} 人 ＋ 增购 {{t.extra}} 人</view>
        <view v-if="!data.until">剩余 {{Math.max(0,t.base+t.extra-data.used)}} 人</view>
      </view>
      <view v-for="msg in data.alerts" :key="msg" class="warn">{{msg}}</view>
      <view class="note">提交申请不会自动扣费。{{ paymentHint }}</view>
      <view v-if="!quote" class="row">
        <button class="plan-btn" v-for="a in available" :key="a" :class="{primary:a===action}" :disabled="busy" @click="choose(a)">{{actions[a]}}</button>
      </view>
      <view v-if="action && !quote" class="card">
        <view v-if="action==='trial'">{{data.catalog.tiers[data.catalog.trialTier].name}} · {{data.catalog.days}} 天 · {{data.catalog.seats}} 人，每个社群限一次</view>
        <view v-if="data.status==='待开通'">编号前缀（社群名称前两个字的拼音首字母）<input class="plan-input" v-model="prefix" :maxlength="2" placeholder="例如 SH"/></view>
        <template v-if="choosePlan">
          <picker class="plan-picker" :disabled="busy" :range="tiers" :value="tier" @change="tier=Number($event.detail.value)"><view>套餐 · {{tiers[tier]}} ﹀</view></picker>
          <picker class="plan-picker" :disabled="busy" :range="cycleOptions" :value="cycles.indexOf(months)" @change="months=cycles[Number($event.detail.value)]"><view>周期 · {{cycleOptions[cycles.indexOf(months)]}} ﹀</view></picker>
        </template>
        <label v-if="action!=='trial'" class="row">增购人数<input class="plan-input" v-model="extra" :disabled="busy" type="number" :maxlength="8"/></label>
        <button class="plan-btn primary" :disabled="busy" @click="run('preview')">核算报价</button>
      </view>
      <view v-if="quote" class="card">
        <view class="title">{{data.pending?'待平台核款':'请核对办理条件'}}</view>
        <view class="detail">{{itemText(quote)}}</view>
        <button
          v-if="data.pending && data.pendingChannel!=='bank'"
          class="detail-link"
          @click="shownPending=shownPending===quote.id?'':quote.id"
        >
          {{ shownPending===quote.id?'收起订单号':'查看订单号' }}
        </button>
        <view
          v-if="data.pending && data.pendingChannel!=='bank' && shownPending===quote.id"
          class="number"
        >
          <text user-select>订单号 {{ quote.id }}</text>
        </view>
        <view v-if="!data.pending" class="row">
          <view v-if="quote.months" class="row">
            <button class="plan-btn" v-for="c in channels" :key="c" :class="{primary:channel===c}" @click="channel=c">{{labels[c]}}</button>
            <text v-if="!channels.length">暂未开放支付</text>
          </view>
          <button class="plan-btn primary" :disabled="busy || (!!quote.months && !channels.length)" @click="run('submit')">{{quote.months?'提交办理申请':'确认试用'}}</button>
          <button class="plan-btn" :disabled="busy" @click="data.preview=undefined">返回修改</button>
        </view>
        <view v-else>
          <view v-if="data.pendingChannel==='bank'">
            <view>对公转账 · {{ data.bankAccount }}</view>
            <view class="number">
              转账时请注明以下订单号
              <view><text user-select>{{ quote.id }}</text></view>
            </view>
            <view v-if="pendingBank?.correction" class="warn">请补正后重新上传 · {{pendingBank.correction}}</view>
            <view v-if="submitted">已上传凭证，等待平台核款。</view>
            <view v-else>
              <input class="plan-input" v-model="payer" placeholder="原付款方" :maxlength="128"/>
              <button class="plan-btn" :disabled="busy" @click="settle('proof',quote.id)">{{pendingBank?.correction?'重新提交凭证':'上传转账凭证'}}</button>
            </view>
          </view>
          <view v-else-if="data.pendingChannel==='wechat'" class="row">
            <button v-if="data.catalog.billing?.wechat" class="plan-btn primary" :disabled="busy" @click="settle('pay',quote.id)">微信支付</button>
            <button class="plan-btn" :disabled="busy" @click="settle('query',quote.id)">查询到账</button>
          </view>
          <view v-else>请联系平台人工办理。</view>
          <button class="plan-btn" v-if="!submitted" :disabled="busy" @click="run('close')">关闭未收款订单</button>
        </view>
      </view>
    </template>
    <template v-if="data">
      <view v-if="data.owner && data.status==='已归档' && !waiting && data.recovery!=='approved'" class="card">
        归档后须核实身份、归属和数据可恢复性。通过后方可重新购买。
        <input class="plan-input" v-model="reason" placeholder="归属与恢复说明" :maxlength="200"/>
        <button class="plan-btn" :disabled="busy" @click="settle('restore')">申请恢复</button>
      </view>
      <view v-if="data.owner && !waiting && data.current?.months && !data.until" class="row">
        <button class="plan-btn" :disabled="busy" @click="settle('refundPreview',undefined,'whole')">核算整体退订</button>
        <button class="plan-btn" v-if="data.next" :disabled="busy" @click="settle('refundPreview',undefined,'future')">核算取消下期</button>
      </view>
      <view
        v-if="data.refund"
        class="card refund"
      >
        <view class="summary">
          <text class="heading">{{ extraReview?'新增到账':labels[data.refund.kind] }} · 可退金额</text>
          <text class="amount">{{ money(data.refund.total) }}</text>
        </view>
        <view v-if="data.refund.parts.length">
          <view class="warn">{{ refundImpact(data.refund.kind) }}</view>
          <view
            v-for="(p,i) in data.refund.parts"
            :key="p.order"
            class="part"
          >
            <view class="summary">
              <text>
                <text v-if="data.refund.parts.length>1">第 {{ i+1 }} 笔 · </text>实付 {{ money(p.paid) }}
              </text>
              <text v-if="data.refund.parts.length>1">可退 {{ money(p.amount) }}</text>
              <text v-else>{{ daysLeft(p) }}</text>
            </view>
            <view v-if="data.refund.parts.length>1">{{ daysLeft(p) }}</view>
            <view class="meta">{{ p.explanation }}</view>
            <view
              v-if="refundOpen"
              class="number"
            >
              <text user-select>{{ labels[p.channel] }} · 订单号 {{ p.order }}</text>
            </view>
          </view>
          <button
            class="detail-link"
            @click="toggleRefund"
          >
            {{ refundOpen?'收起订单号':'查看订单号' }}
          </button>
          <input class="plan-input" v-model="reason" placeholder="补充说明（选填）" :maxlength="200"/>
          <view @click="disputed=!disputed">{{disputed?'☑':'□'}} 有争议，转人工</view>
          <button class="plan-btn" :disabled="busy" @click="settle(extraReview?'supplement':'request',extraReview,data.refund.kind==='whole'?'whole':'future')">{{extraReview?'确认补充明细':'确认申请'}}</button>
        </view>
        <view v-else>无补充明细</view>
      </view>
      <view
        v-for="r in data.reviews"
        :key="r.id"
        class="order"
      >
        <view class="summary">
          <text class="heading">{{ labels[r.kind] }} · {{ labels[r.state] }}</text>
          <text class="meta">{{ r.requested }}</text>
        </view>
        <view v-if="r.lines.length">
          申请 {{ money(r.total) }} · 已退 {{ money(r.returned) }}
          <text v-if="r.state==='approved'"> · 未退 {{ money(r.total-r.returned) }}</text>
        </view>
        <view v-if="r.reason || r.decision">{{ r.reason }} {{ r.decision }}</view>
        <view v-if="r.lines.length">
          <view
            v-for="l in r.lines"
            :key="l.id"
            class="meta"
          >
            <view :class="{warn:l.state==='failed'}">{{ labels[l.channel] }} · {{ money(l.amount) }} · {{ labels[l.state] }} {{ l.note }} {{ l.paidAt }}</view>
            <view
              v-if="shownReview===r.id"
              class="number"
            >
              <view>实付 {{ money(l.paid) }} <text v-if="l.duration">· {{ daysLeft(l) }}</text></view>
              <view>{{ l.explanation }}</view>
              <text user-select>订单号 {{ l.order }}</text>
            </view>
          </view>
          <button
            class="detail-link"
            @click="shownReview=shownReview===r.id?'':r.id"
          >
            {{ shownReview===r.id?'收起退款明细':'查看退款明细' }}
          </button>
        </view>
        <view v-if="data.owner && r.state==='waiting'" class="row">
          <button class="plan-btn" v-if="r.kind==='whole'" :disabled="busy" @click="settle('refundPreview',r.id,'whole')">核对新增到账</button>
          <button class="plan-btn" :disabled="busy" @click="settle('withdraw',r.id)">撤回申请</button>
        </view>
      </view>
    </template>
    <view v-if="notice">{{notice}}</view>
    <view v-if="error" class="warn">{{error}}<button class="plan-btn" :disabled="busy" @click="run('view',appendFailed)">重新加载</button></view>
    <view class="title">订单记录</view>
    <template v-if="data">
      <view
        v-for="o in data.orders"
        :key="o.quote.id"
        class="order"
      >
        <view
          class="order-toggle"
          @click="expanded=expanded===o.quote.id?'':o.quote.id"
        >
          <view class="summary">
            <text class="heading">{{ actions[o.quote.action] }} · {{ o.quote.name }}</text>
            <text class="amount">{{ money(o.quote.total) }}</text>
          </view>
          <view>
            {{ payment[o.state] }}<text v-if="o.service && o.service!==payment[o.state]"> · {{ o.service }}</text> · {{ labels[o.channel] || '人工' }}
          </view>
          <view
            v-if="o.issue"
            class="warn"
          >
            {{ o.issue }}
          </view>
          <view class="summary">
            <text class="meta">{{ o.created }}</text>
            <text class="expander">{{ expanded===o.quote.id?'收起详情':'订单详情' }}</text>
          </view>
        </view>
        <view
          v-if="expanded===o.quote.id"
          class="detail"
        >
          {{ itemText(o.quote) }}
          <view v-if="o.received!==null">实收 {{ money(o.received) }}</view>
          <view class="number"><text user-select>订单号 {{ o.quote.id }}</text></view>
        </view>
        <view v-if="o.channel==='bank' && o.state==='closed'" class="card" @click.stop>
          <view v-if="o.proof">已补交凭证，等待平台核款。</view>
          <view v-else>
            <view class="warn">订单已关闭，仅已转账时补交凭证，请勿再次转账。</view>
            <view v-if="o.correction">补正原因 · {{o.correction}}</view>
            <input class="plan-input" v-model="latePayers[o.quote.id]" placeholder="原付款方" :maxlength="128"/>
            <button class="plan-btn" :disabled="busy" @click="settle('proof',o.quote.id)">{{o.correction?'重新提交凭证':'补交转账凭证'}}</button>
          </view>
        </view>
      </view>
      <view v-if="!busy && !error" class="note">{{!data.orders.length?'暂无订单':data.hasMore?'上拉加载更多':'已显示全部订单'}}</view>
    </template>
    <view v-if="busy" class="note">{{data?'正在更新订阅…':'正在加载…'}}</view>
  </view>
</template>
<style scoped>
.sub{font-size:28rpx;color:#173f36;line-height:1.75;overflow-wrap:anywhere}.title{font-size:31rpx;font-weight:650;margin:18rpx 0}.row{display:flex;flex-wrap:wrap;gap:16rpx;align-items:center;margin:18rpx 0}.card{padding:22rpx;background:#f1f7f4;border-radius:20rpx;margin:16rpx 0}.note{font-size:25rpx;color:#59736a;margin:12rpx 0}.warn{color:#97530c}.detail{white-space:pre-line;padding:12rpx 0}.order{border-top:1rpx solid #d8e2df;padding:18rpx 0}
.plan-btn{min-height:84rpx;font-size:28rpx;line-height:84rpx;background:#e5f3ed;color:#17634f;margin:0;padding:0 22rpx}.plan-btn.primary{background:#18654f;color:white}.plan-input,.plan-picker{background:white;border-radius:12rpx;line-height:82rpx;padding:0 16rpx;margin:10rpx 0}.plan-input{width:210rpx;height:82rpx}
.order,.refund{color:#172832}
.order{border-color:#EDF0EE;padding:22rpx 0}
.refund{background:#EDF5F1}
.summary{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;column-gap:16rpx}
.heading{font-weight:600;font-size:30rpx}
.amount{font-size:32rpx;font-weight:650;color:#15533F}
.part{border-top:1rpx solid #D9E0DD;padding-top:14rpx;margin-top:14rpx}
.meta,.number{font-size:26rpx;color:#616D7D}
.number{padding:10rpx 0;word-break:break-all}
.expander,.detail-link{color:#15533F;font-size:27rpx}
.detail-link{background:transparent;padding:0;text-align:left;line-height:80rpx;margin:0}
.detail-link::after{border:none}
.refund .plan-input{box-sizing:border-box;width:100%;margin-top:0}
</style>
