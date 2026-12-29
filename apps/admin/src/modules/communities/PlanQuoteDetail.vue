<script setup lang="ts">
import { actionLabel,cycle,money,type Quote } from './office-plan'
defineProps<{quote:Quote}>()
</script>
<template>
  <dl class="plan-details">
    <dt>办理事项</dt>
    <dd>{{actionLabel[quote.action]}} · {{quote.name}} · {{cycle(quote.months)}}</dd>
    <dt>服务期限</dt><dd>{{quote.start}} 至 {{quote.end}}
      <small v-if="quote.months && quote.gift">付费至 {{quote.paidEnd}}，另赠 {{quote.gift}} 天</small>
    </dd>
    <dt>正式会员名额</dt>
    <dd>基础 {{quote.base}} 人 ＋ 增购 {{quote.extra}} 人，合计 {{quote.base+quote.extra}} 人</dd>
    <template v-if="quote.price">
      <dt>套餐费用</dt><dd>{{money(quote.price)}}<template v-if="quote.discount">，减免 {{money(quote.discount)}}</template></dd>
    </template>
    <template v-if="quote.quantity">
      <dt>本次增购</dt>
      <dd>{{money(quote.unit)}} × {{quote.quantity}} 人 × {{quote.billed}} / {{quote.duration}} 天 ＝ {{money(quote.seatsFee)}}</dd>
    </template>
    <dt>合计</dt><dd><strong>{{money(quote.total)}}</strong></dd>
  </dl>
</template>
