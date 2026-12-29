<script setup lang="ts">
import { computed, ref } from 'vue'
import { actionLabel, canUpload, channelLabel, cycle, money, orderStatus, pendingOrder, planOptions,
  quotaLabel, termLabel, waiting, type PlanScope } from './office-plan'
import { useOfficePlan } from './use-office-plan'
import PlanBooking from './PlanBooking.vue'
import PlanQuoteDetail from './PlanQuoteDetail.vue'
import PlanRecords from './PlanRecords.vue'
import PlanRecovery from './PlanRecovery.vue'
import PlanVoucher from './PlanVoucher.vue'
import DeskIcon from './DeskIcon.vue'
import './daily.css'
import './office-plan.css'

const props=defineProps<{scope:PlanScope;embedded?:boolean}>()
const emit=defineEmits<{denied:[status:number]}>()
const { data,records,page,size,flip,retry,send,refresh,error,notice,historyError,busy,uncertain }=
  useOfficePlan(props.scope,status=>emit('denied',status))
const pending=computed(()=>data.value && pendingOrder(data.value))
const disabled=computed(()=>busy.value||uncertain.value)
const generation=ref(0)
const recoveryKey=computed(()=>[generation.value,data.value?.current?.id,data.value?.next?.id, data.value && waiting(data.value)?.id].join(':'))
const terms=computed(()=>{
  const s=data.value
  if(!s) return []
  return [s.current && {term:s.current,label:termLabel(s)},s.next && {term:s.next,label:'下期 · 待生效'}]
    .filter((v):v is NonNullable<typeof v>=>!!v)
})
async function reload(){
  if (await refresh()) generation.value++
}
async function close(){
  const order=pending.value
  if(!order || order.state!=='pending' || order.proof || disabled.value) return
  await send({command:'close',id:order.quote.id,fingerprint:order.quote.fingerprint},
    '关闭未收款订单 '+order.quote.id+' · '+actionLabel[order.quote.action]+' · '+money(order.quote.total)+'？若已有付款，请先联系平台核对。')
}
void refresh()
</script>
<template>
  <section class="office-plan" :class="{embedded}" aria-label="套餐与订阅">
    <header class="daily-head">
      <h1 v-if="!embedded">套餐与订阅</h1>
      <h2 v-else>套餐与订阅</h2>
      <span v-if="data" class="daily-summary">北京时间 {{data.today}}</span>
      <button class="daily-button refresh" :disabled="busy" @click="reload"><DeskIcon name="refresh"/>{{busy?'处理中…':'刷新订阅'}}</button>
    </header>
    <p v-if="!data && busy" role="status" class="daily-empty">正在读取本社群的服务状态…</p>
    <p v-if="error" role="alert" class="daily-failure">{{error}} <button class="desk-link" :disabled="busy" @click="reload">重新加载</button></p>
    <el-alert v-if="notice" :title="notice" show-icon type="success" @close="notice=''"/>
    <template v-if="data">
      <section class="desk-card plan-box plan-summary">
        <header><h2>当前服务</h2>
          <span class="daily-status" :class="{pending:data.until || data.status==='续费宽限'}">{{data.status}}</span>
          <span>正式在册 <strong>{{data.used}}</strong> 人</span>
        </header>
        <div v-if="terms.length" class="term-grid">
          <article v-for="{term,label} in terms" :key="term.id">
            <div>
              <h3>{{label}} · {{term.name}} {{cycle(term.months)}}</h3>
              <p>{{term.start}} 至 {{term.end}}</p>
              <small v-if="term.paidEnd && term.paidEnd!==term.end">付费至 {{term.paidEnd}}，其后为赠送期</small>
            </div>
            <div>
              <b>名额 {{term.base+term.extra}} 人</b>
              <span v-if="!data.until" class="quota">{{quotaLabel(term,data.used)}}</span>
              <p>基础 {{term.base}} 人 ＋ 增购 {{term.extra}} 人</p>
            </div>
          </article>
        </div>
        <p v-else class="plan-note">本社群还没有生效的套餐。套餐名额只计算正式在册会员，普通成员不占用名额。</p>
        <p class="plan-caution" v-for="msg in data.alerts" :key="msg">{{msg}}</p>
        <p v-if="!data.owner && (data.current?.months || data.until)" class="plan-note">退订、撤回与归档恢复由社群负责人办理。</p>
      </section>
      <section v-if="data.pending" class="desk-card plan-box">
        <h2>当前订单 <span class="daily-status pending">{{pending?orderStatus(pending):'待核对'}}</span></h2>
        <small>订单号 {{data.pending.id}} · {{channelLabel(data.pendingChannel)}}</small>
        <PlanQuoteDetail :quote="data.pending"/>
        <p v-if="!pending" class="plan-caution">暂未取得对应订单，请刷新核对，勿重复付款。</p>
        <template v-else>
          <p v-if="pending.channel==='wechat'" class="plan-note">请在小程序「订阅中心」查看原订单并确认微信支付。若已付款，请先刷新核对。</p>
          <p v-else-if="pending.channel==='manual'" class="plan-note">请联系平台人工办理，确认收款后生效。提交申请不会自动扣款。</p>
          <p v-else-if="pending.proof" class="plan-note">转账凭证已提交，请等待平台核款，勿重复付款。</p>
          <template v-else-if="canUpload(pending)">
            <p class="plan-caution" v-if="data.bankAccount">对公收款账户 {{data.bankAccount}}。转账请注明订单号，已转账请勿再次支付。</p>
            <p v-else class="plan-caution">暂未读取到对公账号，请先联系平台核实，勿重复付款。</p>
            <PlanVoucher :key="pending.proofRevision || pending.quote.id" :scope="scope" :order="pending" :send="send" :disabled="disabled"/>
          </template>
          <button v-if="!pending.proof" class="desk-link" :disabled="disabled" @click="close">关闭未收款订单</button>
        </template>
      </section>
      <PlanBooking v-if="planOptions(data).length" :key="generation" :scope="scope" :data="data" :send="send" :disabled="disabled"/>
      <p v-if="data.orders.some(o=>o.issue && o.issue!=='已转退款')" class="plan-caution">有已收款未生效的订单，请先联系平台核对，勿重复付款。</p>
      <PlanRecovery v-if="data.owner" :key="recoveryKey" :scope="scope" :data="data" :send="send" :disabled="disabled"/>
      <PlanRecords v-if="records" :key="page" :scope="scope" :data="records" :page="page" :size="size" :send="send"
        :busy="busy" :disabled="disabled" :error="historyError" @flip="flip" @retry="retry" />
    </template>
  </section>
</template>
