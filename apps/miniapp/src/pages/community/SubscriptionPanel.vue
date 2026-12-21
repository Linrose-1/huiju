<script setup lang="ts">
import { computed,onMounted,onUnmounted,ref,watch } from 'vue'
import { api,errorMessage } from '@/services/api'
import type { OfficeTypes } from '@/services/api/types'
const props=defineProps<{group:string;bottom:number}>()
type Input=OfficeTypes['PlanRequest']
type Data=OfficeTypes['Subscription']
type Action=NonNullable<Input['action']>
const actions:Record<Action,string>={trial:'开通试用',extend:'试用延期',buy:'购买套餐',renew:'续费或升降级',add:'本期增购',next:'下期补购'}
const payment={pending:'待平台核款',paid:'已收款',free:'免费',closed:'已关闭'}
const money=(v:number)=>'¥'+(v/100).toFixed(2)
const cycle=(m:number)=>m===12?'年付':m===3?'季付':m===1?'月付':'试用'
const data=ref<Data>(),error=ref(''),notice=ref(''),busy=ref(false),expanded=ref('')
const action=ref<Action>(),tier=ref(0),months=ref(1),extra=ref(0)
const quote=computed(()=>data.value?.pending??data.value?.preview)
const choosePlan=computed(()=>action.value==='buy'||action.value==='renew')
const available=computed(()=>{
  const s=data.value,items:Action[]=[]
  if(!s || s.pending) return items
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
  action.value=a;tier.value=data.value?.current?.tier??0;months.value=data.value?.current?.months||1
  extra.value=a==='add'||a==='next'?1:0
  error.value=notice.value=''
  if(data.value) data.value.preview=undefined
}
const tiers=computed(()=>data.value?.catalog.tiers.map(t=>t.name+' · 基础 '+t.base+' 人')??[])
const cycles=[1,3,12]
const cycleOptions=computed(()=>data.value?.catalog.tiers[tier.value]?.prices.map((p,i)=>cycle(cycles[i])+' · '+(p.price?money(p.price-p.discount):'暂未定价'))??[])
const appendFailed=ref(false)
onMounted(()=>void run('view'))
watch(()=>props.bottom,()=>{if(!error.value && data.value?.hasMore && !action.value) void run('view',true)})
async function run(command:Input['command'],append=false) {
  if(busy.value || (append && !data.value?.hasMore)) return
  const q=quote.value
  const body:Input={command,limit:8,offset:append?data.value?.orders.length??0:0}
  if(command==='submit'||command==='preview') Object.assign(body,{action:action.value,tier:tier.value,months:months.value,extra:Number(extra.value)})
  const change=command==='submit'||command==='close'
  if(change && !q) return
  busy.value=true;error.value=notice.value=''
  try {
    if(change && q) {
      const content=command==='close'?'只关闭未收款申请，已付款请先联系平台核对。':
        data.value?.name+' · '+actions[q.action]+'，合计 '+money(q.total)+(q.months?'，由平台人工办理。':'，确认立即生效？')
      const ok=await new Promise<boolean>(resolve=>uni.showModal({title:'核对订阅',content,success:r=>resolve(r.confirm),fail:()=>resolve(false)}))
      if(!ok || !alive) return
      body.id=q.id;body.fingerprint=q.fingerprint
    }
    const result=await api.subscription(props.group,body)
    if(!alive) return
    if(append && data.value) {
      const ids=new Set(data.value.orders.map(r=>r.quote.id))
      result.orders=[...data.value.orders,...result.orders.filter(r=>!ids.has(r.quote.id))]
    }
    data.value=result
    if(command!=='preview') action.value=undefined
    if(change) notice.value=command==='close'?'订单已关闭':result.pending?'申请已提交，请联系平台办理。':'试用已开通'
  } catch(e) {
    if(alive) {appendFailed.value=append;error.value=errorMessage(e)+(change?'。请先刷新核对订单。':'')}
  } finally {busy.value=false}
}
</script>
<template>
  <view class="sub">
    <view class="row"><text class="title">订阅中心</text><button :disabled="busy" @click="run('view')">刷新订阅</button></view>
    <template v-if="data">
      <view>{{data.name}} · {{data.status}} · 正式在册 {{data.used}} 人</view>
      <view v-for="(t,i) in periods" :key="t.id" class="card">
        <view class="title">{{i?'下期 · 待生效':'本期'}} · {{t.name}} {{cycle(t.months)}}</view>
        <view>{{t.start}} 至 {{t.end}}</view>
        <view v-if="t.paidEnd && t.paidEnd!==t.end">付费至 {{t.paidEnd}}，其后为赠送期</view>
        <view>基础 {{t.base}} 人 ＋ 增购 {{t.extra}} 人</view>
        <view v-if="data.status!=='保留期'">剩余 {{Math.max(0,t.base+t.extra-data.used)}} 人</view>
      </view>
      <view v-for="msg in data.alerts" :key="msg" class="warn">{{msg}}</view>
      <view class="note">付费申请由平台核对后办理，提交申请不会自动扣费。</view>
      <view v-if="!quote" class="row">
        <button v-for="a in available" :key="a" :class="{primary:a===action}" :disabled="busy" @click="choose(a)">{{actions[a]}}</button>
      </view>
      <view v-if="action && !quote" class="card">
        <view v-if="action==='trial'">{{data.catalog.tiers[data.catalog.trialTier].name}} · {{data.catalog.days}} 天 · {{data.catalog.seats}} 人，每个社群限一次</view>
        <template v-if="choosePlan">
          <picker :disabled="busy" :range="tiers" :value="tier" @change="tier=Number($event.detail.value)"><view>套餐 · {{tiers[tier]}} ﹀</view></picker>
          <picker :disabled="busy" :range="cycleOptions" :value="cycles.indexOf(months)" @change="months=cycles[Number($event.detail.value)]"><view>周期 · {{cycleOptions[cycles.indexOf(months)]}} ﹀</view></picker>
        </template>
        <label v-if="action!=='trial'" class="row">增购人数<input v-model="extra" :disabled="busy" type="number" :maxlength="8"/></label>
        <button class="primary" :disabled="busy" @click="run('preview')">核算报价</button>
      </view>
      <view v-if="quote" class="card">
        <view class="title">{{data.pending?'待平台核款':'请核对办理条件'}}</view>
        <view class="detail">{{itemText(quote)}}</view>
        <view v-if="data.pending" class="note">订单号 {{quote.id}}</view>
        <view v-if="!data.pending" class="row">
          <button class="primary" :disabled="busy" @click="run('submit')">{{quote.months?'提交办理申请':'确认试用'}}</button>
          <button :disabled="busy" @click="data.preview=undefined">返回修改</button>
        </view>
        <button v-else :disabled="busy" @click="run('close')">关闭未收款订单</button>
      </view>
    </template>
    <view v-if="notice">{{notice}}</view>
    <view v-if="error" class="warn">{{error}}<button :disabled="busy" @click="run('view',appendFailed)">重新加载</button></view>
    <view class="title">订单记录</view>
    <template v-if="data">
      <view v-for="o in data.orders" :key="o.quote.id" class="order" @click="expanded=expanded===o.quote.id?'':o.quote.id">
        <view>{{actions[o.quote.action]}} · {{payment[o.state]}} · {{o.service}} ﹀</view>
        <view class="note">{{o.created}} · {{money(o.quote.total)}}</view>
        <view v-if="expanded===o.quote.id" class="detail">{{itemText(o.quote)}}<view>订单号 {{o.quote.id}}</view><view v-if="o.received!==null">实收 {{money(o.received)}}</view></view>
      </view>
      <view v-if="!busy && !error" class="note">{{!data.orders.length?'暂无订单':data.hasMore?'上拉加载更多':'已显示全部订单'}}</view>
    </template>
    <view v-if="busy" class="note">{{data?'正在更新订阅…':'正在加载…'}}</view>
  </view>
</template>
<style scoped>
.sub{font-size:28rpx;color:#173f36;line-height:1.75;overflow-wrap:anywhere}.title{font-size:31rpx;font-weight:650;margin:18rpx 0}.row{display:flex;flex-wrap:wrap;gap:16rpx;align-items:center;margin:18rpx 0}.card{padding:22rpx;background:#f1f7f4;border-radius:20rpx;margin:16rpx 0}.note{font-size:25rpx;color:#59736a;margin:12rpx 0}.warn{color:#97530c}.detail{white-space:pre-line;padding:12rpx 0}.order{border-top:1rpx solid #d8e2df;padding:18rpx 0}
button{min-height:84rpx;font-size:28rpx;line-height:84rpx;background:#e5f3ed;color:#17634f;margin:0;padding:0 22rpx}button.primary{background:#18654f;color:white}input,picker{background:white;border-radius:12rpx;line-height:82rpx;padding:0 16rpx;margin:10rpx 0}input{width:210rpx;height:82rpx}
</style>
