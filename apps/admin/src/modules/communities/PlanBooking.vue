<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { actionLabel, channelLabel, cycle, money, planOptions, type Booking, type Plan, type PlanScope,
  type PlanSend, type Quote } from './office-plan'
import PlanQuoteDetail from './PlanQuoteDetail.vue'
import { useOfficeDraft } from './office-draft'

const props=defineProps<{scope:PlanScope;data:Plan;send:PlanSend;disabled:boolean}>()
const options=computed(()=>planOptions(props.data))
const cycles=[1,3,12]
const channels=computed(()=>(['manual','bank'] as const).filter(k=>props.data.catalog.billing?.[k]))
function defaults(action?:Booking) {
  const plan=action==='next'?props.data.next:props.data.current
  const extra=action==='add'||action==='next'?1:0
  return {action,tier:plan?.tier??0,months:plan?.months||1,extra,channel:channels.value.at(0)}
}
const form=ref(defaults())
const key=['booking',props.data.current?.id,props.data.next?.id].join(':')
const {warning,ready,clear}=useOfficeDraft(props.scope,key,form,'「'+props.scope.name+'」还有未提交的套餐选择')
const quote=ref<Quote>(),problem=ref('')
const action=computed(()=>form.value.action)
const purchasing=computed(()=>action.value==='buy'||action.value==='renew')
const tier=computed(()=>props.data.catalog.tiers[form.value.tier])
const rate=computed(()=>tier.value?.prices[cycles.indexOf(form.value.months)])
const selected=computed(()=>action.value==='next'?props.data.next:props.data.current)
const shortfall=computed(()=>Math.max(0,props.data.used-(tier.value?.base??0)-(Number(form.value.extra)||0)))
const blocked=computed(()=>props.disabled||!ready.value)
watch(ready,ok=>{
  if (!ok) return
  const f=form.value
  if (!f || !f.action || !options.value.includes(f.action) || !tier.value || !rate.value) {
    form.value=defaults()
    return
  }
  if (!f.channel || !channels.value.includes(f.channel)) f.channel=channels.value[0]
})
function choose(value?:Booking) {
  form.value=defaults(value)
  quote.value=undefined
  problem.value=''
  if(!value) clear()
}
async function preview(){
  const f=form.value
  if (blocked.value || !f.action || !options.value.includes(f.action)) return
  problem.value=''
  if(f.action!=='trial'){
    if (!Number.isInteger(f.extra) || f.extra>10000000 || f.extra<(purchasing.value?0:1)) {
      problem.value=purchasing.value?'增购人数请填 0 至 10000000 的整数。':'请至少增购 1 人，人数须为整数且不能超过 10000000。'
      return
    }
    if (purchasing.value && !rate.value?.price) {problem.value='这个周期暂未定价，请更换档位或周期。';return}
    if (purchasing.value && shortfall.value) {problem.value='还差 '+shortfall.value+' 个正式会员名额，请增加人数或更换套餐。';return}
    if (f.extra && !rate.value?.unit) {problem.value='该周期尚未设置增购单价，请联系平台。';return}
  }
  const response=await props.send({command:'preview',action:f.action,months:f.months,tier:f.tier,extra:f.extra})
  if (response && response.catalog.version!==props.data.catalog.version) {
    problem.value='平台已更新套餐，请刷新订阅后重新核算。'
    return
  }
  if (response?.preview) {
    quote.value=response.preview
    if (!form.value.channel || !response.catalog.billing?.[form.value.channel]) form.value.channel=undefined
  }
}
async function submit(){
  const q=quote.value,channel=form.value.channel
  if (blocked.value || !q || (q.months && (!channel || !channels.value.includes(channel)))) return
  const reply=await props.send({command:'submit',id:q.id,fingerprint:q.fingerprint,action:q.action,
    tier:q.tier,months:q.months||1,extra:q.quantity,channel:q.months?channel:undefined},
    actionLabel[q.action]+'「'+q.name+'」 · '+q.start+' 至 '+q.end+' · 合计 '+money(q.total)+
    (q.months?'。'+channelLabel(channel)+'，提交申请不会自动扣款。':'。每个社群只能试用一次。'))
  if (reply) choose()
}
</script>
<template>
  <section v-if="options.length" class="desk-card plan-box booking">
    <h2>{{quote?'核对办理条件':'办理套餐'}}</h2>
    <el-alert v-if="warning" type="warning" :title="warning" :closable="false"/>
    <fieldset :disabled="blocked">
      <template v-if="!quote">
        <div class="plan-actions">
          <button v-for="item in options" :key="item" class="daily-button"
            :aria-pressed="action===item" :class="{primary:item===action}" @click="action!==item && choose(item)">
            {{actionLabel[item]}}
          </button>
        </div>
        <div v-if="action" class="plan-edit">
          <p v-if="action==='trial'">{{data.catalog.tiers[data.catalog.trialTier]?.name}} · 免费试用 {{data.catalog.days}} 天，共 {{data.catalog.seats}} 个正式会员名额。每个社群限一次。</p>
          <p v-else-if="action==='renew'">续费从原套餐到期后接续。下期人数单独核算，不自动续购本期增购名额。</p>
          <p v-else-if="action==='buy' && data.status==='试用中'">试用转付费后，剩余试用天数会加到付费期限末尾。</p>
          <p v-else-if="!purchasing && selected">{{selected.name}} · {{cycle(selected.months)}}，本次增购与{{action==='next'?'下期':'本期'}}套餐同步到期，至 {{selected.end}}。</p>
          <div class="plan-actions">
            <template v-if="purchasing">
              <label>套餐档位<select v-model="form.tier">
                <option v-for="(t,i) in data.catalog.tiers" :key="i" :value="i">{{t.name}} · 基础 {{t.base}} 人</option>
              </select></label>
              <label>付费周期<select v-model="form.months">
                <option v-for="(p,i) in tier?.prices" :key="i" :value="cycles[i]">{{cycle(cycles[i])}} · {{p.price?money(p.price-p.discount):'暂未定价'}}</option>
              </select></label>
            </template>
            <label v-if="action!=='trial'">增购人数<input v-model.number="form.extra" type="number" :min="purchasing?0:1" max="10000000" step="1"/></label>
          </div>
          <p v-if="problem" class="plan-error" role="alert">{{problem}}</p>
          <div class="plan-actions">
            <button class="daily-button primary" @click="preview">核算报价</button>
            <button class="desk-link" @click="choose()">取消选择</button>
          </div>
        </div>
        <p class="plan-note">核算报价不会生成订单。{{data.catalog.billing?.wechat?'微信支付请在小程序的订阅中心办理。':''}}</p>
      </template>
      <template v-else>
        <PlanQuoteDetail :quote="quote"/>
        <label v-if="quote.months && channels.length">办理方式
          <select v-model="form.channel">
            <option v-for="method in channels" :key="method" :value="method">{{channelLabel(method)}}</option>
          </select>
        </label>
        <p class="plan-note" v-if="quote.months">{{!channels.length?'电脑端暂无开放的办理渠道，请联系平台。':form.channel==='bank'?'提交后请按订单中的对公账户转账并上传凭证，核款后生效。':'提交后请联系平台人工办理，不会自动扣款。'}}</p>
        <div class="plan-actions">
          <button class="daily-button primary" :disabled="!!quote.months && !form.channel" @click="submit">{{quote.months?'提交办理申请':'确认试用'}}</button>
          <button class="daily-button" @click="quote=undefined">返回修改</button>
        </div>
      </template>
    </fieldset>
  </section>
</template>
