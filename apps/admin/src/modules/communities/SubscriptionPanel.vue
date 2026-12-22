<script setup lang="ts">
import SettlementPanel from './SettlementPanel.vue'
import { computed,onMounted,onUnmounted,ref,watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { billingDraft } from './plan-draft'
import { openingsApi,type Opening } from '../../services/community-openings'
import { errorMessage } from '../../services/admin'
import { officeApi,officeError,type OfficeTypes } from '../../services/office'
const props=defineProps<{opening?:Opening;group?:string;token?:string}>()
const emit=defineEmits<{changed:[]}>()
const platform=!!props.opening
type Input=OfficeTypes['PlanRequest']
type Data=OfficeTypes['Subscription']
type Action=NonNullable<Input['action']>
const actions:Record<Action,string>={trial:'开通试用',extend:'试用延期',buy:'购买套餐',renew:'续费或升降级',add:'本期增购',next:'下期补购'}
const payment={pending:'待平台核款',paid:'已收款',free:'免费',closed:'已关闭'}
const money=(v:number)=>'¥'+(v/100).toFixed(2)
const cycle=(m:number)=>m===12?'年付':m===3?'季付':m===1?'月付':'试用'
const data=ref<Data>(),error=ref(''),notice=ref(''),busy=ref(false),offset=ref(0)
const payer=ref(''),channel=ref<'manual'|'bank'>('manual')
const action=ref<Action>(),tier=ref(0),months=ref(1),extra=ref(0)
const quote=computed(()=>data.value?.pending??data.value?.preview)
const choosePlan=computed(()=>action.value==='buy'||action.value==='renew')
const available=computed(()=>{
  const s=data.value,items:Action[]=[]
  if(!s || s.pending) return items
  if(s.status==='已归档') return s.recovery==='approved'?['buy' as const]:[]
  if(s.trialAvailable) items.push('trial')
  if(!s.current || s.status==='保留期' || s.status==='试用中') items.push('buy')
  if(s.status==='试用中' && platform) items.push('extend')
  if(s.current?.months && s.status!=='保留期') {
    if(!s.next) items.push('renew')
    if(s.status!=='续费宽限') {
      items.push('add')
      if(s.next) items.push('next')
    }
  }
  return items
})
const periods=computed(()=>[data.value?.current,data.value?.next].filter((v):v is OfficeTypes['PlanTerm']=>!!v))
const itemText=(q:OfficeTypes['PlanQuote'])=>[actions[q.action]+' · '+q.name+' '+cycle(q.months),q.start+' 至 '+q.end,
  '基础 '+q.base+' 人 · 增购后共 '+(q.base+q.extra)+' 人',
  q.price?'原价 '+money(q.price)+' · 减免 '+money(q.discount):'',
  q.quantity?'增购 '+money(q.unit)+' × '+q.quantity+' 人 × '+q.billed+'/'+q.duration+' 天 = '+money(q.seatsFee):'',
  q.gift && q.months?'付费至 '+q.paidEnd+'，另赠 '+q.gift+' 天':'',
  '合计 '+money(q.total)].filter(Boolean).join('\n')
let alive=true
onUnmounted(()=>{alive=false})
function choose(a?:Action) {
  if(busy.value) return
  channel.value=data.value?.catalog.billing?.manual?'manual':'bank'
  action.value=a;tier.value=data.value?.current?.tier??0;months.value=data.value?.current?.months||1
  extra.value=a==='add'||a==='next'?1:0
  error.value=notice.value=''
  if(data.value) data.value.preview=undefined
}
const draft=billingDraft('booking:'+props.opening?.id)
const reason=ref(''),receipt=ref(''),received=ref(''),prefix=ref(''),days=ref(1)
const newGroup=computed(()=>platform && data.value?.status==='待开通')
const values=()=>({payer:payer.value,reason:reason.value,receipt:receipt.value,received:received.value,prefix:prefix.value,days:days.value,
  action:action.value,tier:tier.value,months:months.value,extra:extra.value,order:data.value?.pending?.id})
let ready=false
watch(values,v=>{
  if(platform && ready && (v.action || v.reason || v.receipt || v.received || v.prefix) && !draft.save(v)) error.value='草稿仅保存在当前页面'
})
onMounted(async()=>{
  await run('view')
  if(!alive || !platform) return
  if(!data.value) {ready=true;return}
  try {
    const v=await draft.restore<ReturnType<typeof values>>()
    if(v && alive && v.order===data.value.pending?.id && (!v.action || available.value.includes(v.action))) {
      payer.value=v.payer??'';reason.value=v.reason;receipt.value=v.receipt;received.value=v.received;prefix.value=v.prefix
      days.value=v.days;action.value=v.action;tier.value=v.tier;months.value=v.months;extra.value=v.extra
    }
  } catch {error.value='未能读取草稿'}
  ready=true
})
async function run(command:Input['command'],start=0) {
  if(busy.value) return
  const q=quote.value
  const body:Input={command,offset:start,limit:10}
  if(command==='submit' || command==='preview') {
    Object.assign(body,{action:action.value,tier:tier.value,months:months.value,extra:extra.value,
      days:action.value==='extend'?days.value:undefined,prefix:newGroup.value?prefix.value:undefined})
    if(newGroup.value && !/^[A-Z]{2}$/.test(prefix.value)) {error.value='请输入两位大写字母编号前缀';return}
  }
  const change=command!=='view' && command!=='preview'
  if(change && !q) return
  busy.value=true;error.value=notice.value=''
  try {
    if(platform && command!=='view') body.reason=reason.value
    if(command==='submit' && !platform && q?.months) body.channel=channel.value
    if(change && q) {
      body.id=q.id;body.fingerprint=q.fingerprint
      if(platform && command!=='close') {
        if(!body.reason?.trim()) {error.value='请填写办理依据';return}
        if(q.months) {
          if(!/^\d+(\.\d{1,2})?$/.test(received.value) || Math.round(Number(received.value)*100)!==q.total || !receipt.value) {
            error.value='请核对实收金额和流水号';return
          }
          if(!payer.value) {error.value="请填写原付款方";return}
          body.payer=payer.value;body.received=q.total;body.receipt=receipt.value
        }
      }
      const msg=command==='close'?'确认关闭这笔未收款申请？若已有付款，请先联系平台核对。':
        (platform?'确认按上述条件办理':'确认提交')+'「'+data.value?.name+'」的'+actions[q.action]+'，合计 '+money(q.total)+'？'
      if(!await ElMessageBox.confirm(msg,'核对订单',{confirmButtonText:'确认',cancelButtonText:'返回'}).then(()=>true,()=>false) || !alive) return
    }
    const result=props.opening?await openingsApi.subscription(props.opening.id,body):await officeApi(props.token!).subscription(props.group!,body)
    if(!alive) return
    data.value=result;offset.value=start
    if(command!=='preview') action.value=undefined
    if(change) {
      payer.value=receipt.value=reason.value=received.value=prefix.value=''
      if(platform) draft.save(undefined)
      notice.value=command==='close'?'订单已关闭':result.pending?'已提交，请按订单渠道办理。':'办理成功，请核对服务期限和额度。'
      emit('changed')
    }
  } catch(e) {
    if(alive) error.value=(platform?errorMessage(e):officeError(e))+(change?'。如已提交，请先刷新核对订单。':'')
  } finally {busy.value=false}
}
async function handle(body:Input) {
  if(busy.value) return
  busy.value=true;error.value=notice.value=''
  try {
    const result=props.opening?await openingsApi.subscription(props.opening.id,{...body,limit:10}):await officeApi(props.token!).subscription(props.group!,{...body,limit:10})
    if(!alive) return
    data.value=result;offset.value=0;action.value=undefined
    if(!result.refund && !result.image) {notice.value='已更新，请核对最新记录。';emit('changed')}
    return result
  } catch(e) {if(alive) error.value=platform?errorMessage(e):officeError(e)}
  finally {busy.value=false}
}
</script>
<template>
  <section class="sub">
    <header><strong>订阅中心 · {{data?.name}}</strong><el-button :loading="busy" @click="run('view')">刷新订阅</el-button></header>
    <template v-if="data">
      <p v-if="opening">开户申请人 {{opening.applicant}} · {{opening.memberNumber}}</p>
      <p>{{data.status}} · 正式在册 {{data.used}} 人 · 北京时间 {{data.today}}</p>
      <div class="cards">
        <article v-for="(t,i) in periods" :key="t.id">
          <b>{{i?'下期 · 待生效':'本期'}} · {{t.name}} {{cycle(t.months)}}</b>
          <p>{{t.start}} 至 {{t.end}}</p>
          <p v-if="t.paidEnd && t.paidEnd!==t.end">付费至 {{t.paidEnd}}，其后为赠送期</p>
          基础 {{t.base}} 人 ＋ 增购 {{t.extra}} 人
          <p v-if="!data.until">剩余 {{Math.max(0,t.base+t.extra-data.used)}} 人</p>
        </article>
      </div>
      <p v-for="msg in data.alerts" :key="msg" class="warn">{{msg}}</p>
      <p v-if="!platform">提交申请不会自动扣费。微信支付请在小程序办理。</p>
      <div v-if="!quote" class="line">
        <el-button v-for="a in available" :key="a" :disabled="busy" :type="a===action?'primary':'default'" @click="choose(a)">{{actions[a]}}</el-button>
      </div>
      <fieldset v-if="action && !quote" :disabled="busy">
        <label v-if="newGroup">社群编号前缀 <input v-model.trim="prefix" maxlength="2" placeholder="两位大写字母"></label>
        <p v-if="action==='trial'">{{data.catalog.tiers[data.catalog.trialTier].name}} · {{data.catalog.days}} 天 · {{data.catalog.seats}} 人，每个社群限一次</p>
        <label v-if="action==='extend'">追加天数 <input v-model.number="days" type="number" min="1"></label>
        <template v-if="choosePlan">
          <label>套餐 <select v-model="tier"><option v-for="(t,i) in data.catalog.tiers" :key="i" :value="i">{{t.name}} · 基础 {{t.base}} 人</option></select></label>
          <label>周期 <select v-model="months"><option v-for="(m,i) in [1,3,12]" :key="m" :value="m">{{cycle(m)}} · {{data.catalog.tiers[tier].prices[i].price?money(data.catalog.tiers[tier].prices[i].price-data.catalog.tiers[tier].prices[i].discount):'暂未定价'}}</option></select></label>
        </template>
        <label v-if="choosePlan || action==='add' || action==='next'">增购人数 <input v-model.number="extra" type="number" min="0"></label>
        <el-button :disabled="busy" type="primary" @click="run('preview')">核算报价</el-button>
      </fieldset>
      <article v-if="quote">
        <b>{{data.pending?'待平台核款 · '+quote.id:'请核对办理条件'}}</b>
        <p class="detail">{{itemText(quote)}}</p>
        <p v-if="!platform && quote.months && !data.pending && !data.catalog.billing?.manual && !data.catalog.billing?.bank">电脑端暂未开放办理渠道，请联系平台。</p>
        <label v-else-if="!platform && !data.pending && quote.months">收款方式<select v-model="channel"><option v-if="data.catalog.billing?.manual" value="manual">人工开通</option><option v-if="data.catalog.billing?.bank" value="bank">对公转账</option></select></label>
        <div v-if="platform && quote.months && !data.pending" class="line">
          <label>付款方 <input v-model.trim="payer" maxlength="128"></label>
          <label>实收金额（元）<input v-model.trim="received" inputmode="decimal" placeholder="按实际收款填写"></label>
          <label>业务流水号 <input v-model.trim="receipt" maxlength="80" placeholder="唯一收款编号"></label>
        </div>
        <p v-if="data.pending && platform">仅在已核实收到款项后确认。超过报价日期或条件变化时，请先核对，避免重复付款。</p>
      </article>
      <label v-if="platform && !data.pending && (action || quote)" class="reason">办理依据 <input v-model.trim="reason" maxlength="200" placeholder="必填，请说明办理或延期原因"></label>
      <div v-if="quote" class="line">
        <el-button v-if="!data.pending" type="primary" :disabled="busy || (!!quote.months && !platform && !data.catalog.billing?.[channel])" @click="run(data.pending?'confirm':'submit')">{{platform?(quote.months?'确认实收并办理':'确认办理'):(quote.months?'提交办理申请':'确认试用')}}</el-button>
        <el-button v-if="!data.pending" :disabled="busy" @click="data.preview=undefined">返回修改</el-button>
        <el-button v-else :disabled="busy" @click="run('close')">关闭未收款订单</el-button>
      </div>
    </template>
    <el-alert v-if="error" type="error" :title="error" :closable="false"/>
    <el-alert v-if="notice" type="success" :title="notice" :closable="false"/>
    <template v-if="data">
      <SettlementPanel v-if="!newGroup" :platform="platform" :scope="opening?.id || group || ''" :data="data" :busy="busy" :send="handle"/>
      <h4>订单记录</h4>
      <p v-if="!data.orders.length">暂无订单</p>
      <details v-for="o in data.orders" :key="o.quote.id">
        <summary>{{o.created}} · {{actions[o.quote.action]}} · {{payment[o.state]}} · {{o.service}} · {{o.issue}} {{o.channel==='bank'?'对公':o.channel==='wechat'?'微信':'人工'}} · {{money(o.quote.total)}}</summary>
        <p class="detail">{{itemText(o.quote)}}<br>订单号 {{o.quote.id}} <span v-if="o.received!==null"> · 实收 {{money(o.received)}}</span></p>
      </details>
      <footer v-if="offset || data.hasMore"><el-button :disabled="busy || !offset" @click="run('view',offset-10)">上一页</el-button> 第 {{offset/10+1}} 页 <el-button :disabled="busy || !data.hasMore" @click="run('view',offset+10)">下一页</el-button></footer>
    </template>
  </section>
</template>
<style scoped>
.sub{color:#173f36;font-size:14px;line-height:1.65;text-align:left;margin:16px 0}.sub header,.cards,.line,fieldset{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.cards{align-items:stretch}.sub header{justify-content:space-between;font-size:18px}.line,.reason,footer{margin:15px 0}.sub article{flex:1;min-width:200px;padding:16px;border-radius:12px;background:#eff7f3}.sub p{margin:8px 0}.line button{margin:0}.warn{color:#97530c}.detail{white-space:pre-line;overflow-wrap:anywhere}details{padding:12px 0;border-top:1px solid #e1ebe7}summary{cursor:pointer}
label{display:flex;align-items:center;gap:8px}input,select{width:145px;background:white;border:1px solid #c8dcd5;color:#173f36;border-radius:7px;padding:8px;font:inherit}.reason input{flex:1}fieldset{border:none;padding:8px 0}
</style>
