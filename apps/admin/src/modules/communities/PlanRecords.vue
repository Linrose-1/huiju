<script setup lang="ts">
import { ref } from 'vue'
import { actionLabel, canUpload, channelLabel, money, orderStatus, refundSource, reviewLabel, stateLabel, type Order,
  type Plan, type PlanScope,type PlanSend } from './office-plan'
import PlanQuoteDetail from './PlanQuoteDetail.vue'
import PlanVoucher from './PlanVoucher.vue'
defineProps<{data:Plan;scope:PlanScope;send:PlanSend;page:number;size:number;error:string;busy:boolean;disabled:boolean}>()
const emit=defineEmits<{flip:[page:number];retry:[]}>()
const expanded=ref(new Set<string>())
function toggle(e:globalThis.Event,id:string) {
  if ((e.target as globalThis.HTMLDetailsElement).open) expanded.value.add(id)
  else expanded.value.delete(id)
}
const late=(o:Order)=>o.state==='closed' && canUpload(o)
</script>
<template>
  <section class="desk-card plan-box plan-records">
    <h2>订单记录</h2>
    <p v-if="!data.orders.length" class="plan-note">{{page===1?'暂无订单。':'本页没有更多订单。'}}</p>
    <div v-else class="plan-row plan-columns">
      <span>办理时间</span><span>办理事项</span><span>方式</span><span>订单金额</span><span>订单状态</span><span>服务状态</span>
    </div>
    <details v-for="o in data.orders" :key="o.quote.id" @toggle="toggle($event,o.quote.id)">
      <summary>
        <span class="plan-row">
          <time>{{o.created.slice(0,16)}}</time>
          <b>{{actionLabel[o.quote.action]}} · {{o.quote.name}}</b>
          <span>{{o.state==='free'?'免费':channelLabel(o.channel)}}</span>
          <b>{{money(o.quote.total)}}</b>
          <span>{{orderStatus(o)}}</span>
          <span>{{o.service}}</span>
        </span>
      </summary>
      <div class="plan-edit">
        <span>订单号 {{o.quote.id}}</span>
        <PlanQuoteDetail :quote="o.quote"/>
        <p v-if="o.received!=null">实收 {{money(o.received)}}</p>
        <p v-if="o.issue" class="plan-caution">{{o.issue}}，请勿重复付款。</p>
        <p v-else-if="o.state==='pending'">请在本页当前订单中继续办理。</p>
        <PlanVoucher v-if="late(o) && expanded.has(o.quote.id)" :key="o.proofRevision || o.quote.id"
          :order="o" :scope="scope" :send="send" :disabled="disabled" />
      </div>
    </details>
    <h2>退订、退款与恢复记录</h2>
    <p v-if="!data.reviews?.length" class="plan-note">{{page===1?'暂无相关申请。':'本页没有更多申请。'}}</p>
    <details v-for="r in data.reviews" :key="r.id">
      <summary>
        <span class="plan-row review">
          <time>{{r.requested}}</time><b>{{reviewLabel(r.kind)}}</b><span>{{stateLabel(r.state)}}</span>
          <span v-if="r.lines.length">申请 {{money(r.total)}}</span>
          <span v-if="r.lines.length">已退 {{money(r.returned)}}</span>
          <span v-if="r.lines.length && r.state==='approved'">待退 {{money(r.total-r.returned)}}</span>
        </span>
      </summary>
      <div class="plan-edit">
        <p>办理说明 {{r.reason}}</p>
        <p v-if="r.decision">处理结果 {{r.decision}}</p>
        <div class="plan-line" v-for="line in r.lines" :key="line.id">
          <div class="refund-head">
            <b>{{refundSource(data.orders,line.order)}} · {{channelLabel(line.channel)}}</b>
            <b>{{stateLabel(line.state)}} · {{money(line.amount)}}</b>
          </div>
          <p>实付 {{money(line.paid)}} · 剩 {{line.remaining}} / {{line.duration}} 天 · {{line.explanation}}</p>
          <small>订单号 {{line.order}} {{line.note}} {{line.paidAt}} {{line.receipt}}</small>
        </div>
      </div>
    </details>
    <p v-if="error" role="alert" class="daily-failure">{{error}} <button class="desk-link" :disabled="busy" @click="emit('retry')">重试加载</button></p>
    <footer v-if="data.hasMore || page>1" class="daily-pager">
      <span>第 {{page}} 页 · 两类记录各 {{size}} 条 / 页</span>
      <span v-if="!data.hasMore">已显示全部</span>
      <nav aria-label="办理记录翻页">
        <button class="daily-button" :disabled="busy || page<=1" @click="emit('flip',page-1)">上一页</button>
        <button class="daily-button" :disabled="busy || !data.hasMore" @click="emit('flip',page+1)">下一页</button>
      </nav>
    </footer>
  </section>
</template>
