<script setup lang="ts">
import { computed,onMounted,ref,watch } from 'vue'
import { ElMessageBox,ElMessage } from 'element-plus'
import { billingDraft } from './plan-draft'
import type { OfficeTypes } from '../../services/office'
type Input=OfficeTypes['PlanRequest']
type Data=OfficeTypes['Subscription']
const props=defineProps<{data:Data;platform:boolean;scope:string;busy:boolean;send:(input:Input)=>Promise<Data|undefined>}>()
const labels:Record<string,string>={manual:'人工',bank:'对公',wechat:'微信',future:'取消下期',whole:'整体退订',restore:'归档恢复',unapplied:'异常收款退回',
  waiting:'待审核',approved:'已通过',denied:'已拒绝',withdrawn:'已撤回',processing:'渠道处理中',failed:'退款失败',done:'已退',zero:'无需退款',due:'待退款',cancelled:'已取消'}
const money=(v:number)=>'¥'+(v/100).toFixed(2)
const impact='当日计为已使用。整体退订获批立即停服，次日起待审期间暂停新增业务。仅取消下期不影响本期。'
const blank=()=>({reason:'',payer:'',receipt:'',paidAt:'',amount:'',disputed:false})
const form=ref(blank()),image=ref(''),view=ref(''),extra=ref<string>(),saving=ref(false)
const draft=billingDraft('settlement:'+props.scope)
const pending=computed(()=>props.data.reviews?.find(r=>r.state==='waiting'))
const cash=computed(()=>props.data.orders.filter(o=>o.channel!=='wechat' && o.state==='pending'||o.issue && o.issue!=='已转退款'||o.state==='closed' && (o.channel==='bank' || o.channel==='manual' && props.platform)))
const draftValue=()=>({...form.value})
watch(draftValue,v=>{if(props.platform && !saving.value) draft.save(v)},{flush:'sync'})
onMounted(async()=>{
  if(!props.platform) return
  const saved=await draft.restore<ReturnType<typeof blank>>().catch(()=>undefined)
  if(saved) form.value=saved
})
function file(event:globalThis.Event) {
  const input=event.target as globalThis.HTMLInputElement,f=input.files?.[0]
  image.value=''
  if(!f) return
  if(f.size>2900000){ElMessage.error('凭证请压缩至 2.9 MB 以内');return}
  const reader=new globalThis.FileReader()
  reader.onload=()=>{if(input.files?.[0]===f) image.value=String(reader.result)}
  reader.readAsDataURL(f)
}
async function act(command:Input['command'],id?:string,kind?:Input['kind'],line?:OfficeTypes['PlanOrder']) {
  if(saving.value || props.busy) return
  const f=form.value,r=props.data.refund
  const body:Input={offset:0,limit:10,command,id,kind,reason:f.reason||undefined}
  if(command==='refundPreview') extra.value=id
  if(command==='request'||command==='supplement') Object.assign(body,{fingerprint:r?.fingerprint,disputed:f.disputed})
  const late=line?.channel==='bank' && line.state==='closed'
  const bankSlip=command==='reconcile' && late && !line.proof
  if(line?.proofRevision) body.proofRevision=line.proofRevision
  if(command==='proof' || command==='settle' || bankSlip) body.proof=image.value
  if(command==='proof' && !f.payer) return ElMessage.error('请填写原付款方')
  if(command==='proof'||command==='reconcile'||command==='settle') body.payer=line?.payer||f.payer
  if(command==='settle') body.paidAt=f.paidAt
  if(command==='cover') {
    body.payer=f.payer;body.receipt=f.receipt;body.received=Math.round(Number(f.amount)*100)
    if(!body.payer || !body.receipt || !body.received) return ElMessage.error('请填写补款方、补款实际金额和新流水')
  }
  if(command==='settle'||command==='reconcile') {
    body.receipt=line?.receipt||f.receipt
    body.received=line?.received??Math.round(Number(f.amount)*100)
    if(!body.receipt||!body.received||!body.payer) return ElMessage.error('请填写付款方、实际金额和流水')
  }
  if(['returnProof','cover','approve','deny','restore','reconcile','settle','failed','alternative','verify','returnPayment','retry'].includes(command) && !f.reason)
    return ElMessage.error('请先在办理信息中填写原因或核查依据')
  if((bankSlip || ['settle','proof'].includes(command)) && !body.proof) return ElMessage.error('请先选择凭证')
  if(command==='settle' && !body.paidAt) return ElMessage.error('请填写实际退款时间')
  saving.value=true
  try {
    if(!['refundPreview','voucher'].includes(command)) {
      const action:Record<string,string>={cover:'确认仅收名额差价，补足额度并生效',withdraw:'撤回申请',request:impact,supplement:'确认补充退费',approve:'审核通过，退订将停服，微信退款将提交渠道',deny:'拒绝申请',
        restore:'已核实申请人身份，提交恢复申请',returnProof:'退回凭证，请付款方按原因补正。原凭证保留，暂不核款',
        proof:late?'补交已转账凭证，原订单保持关闭，请勿重复付款':'上传转账凭证，等待平台核实到账',
        settle:'确认已线下退款并登记凭证',reconcile:late?'登记关单后到账，转异常核对，不开通服务':'确认实际到账，按原订单办理',
        failed:'记录明确退款失败',retry:'确认原退款失败，重试未退部分',alternative:'提交替代收款信息',verify:'已复核原付款方、原路不可用原因和替代收款信息',returnPayment:'退回未生效实收款'}
      const amount=body.received??(command==='request'||command==='supplement'?r?.total:undefined)
      const msg=[props.data.name,action[command],amount!=null?money(amount):'',id,body.payer,body.receipt,body.reason].filter(Boolean).join(' · ')
      if(!await ElMessageBox.confirm(msg,'请再次核对',{confirmButtonText:'确认',cancelButtonText:'返回'}).then(()=>true,()=>false)) return
    }
    const result=await props.send(body)
    if(!result) return
    if(command==='voucher') view.value=result.image??''
    else if(command!=='refundPreview') {
      form.value=blank();image.value='';view.value=''
      if(props.platform) draft.save(undefined)
      if(command==='returnProof') ElMessage.success('已退回，等待付款方补正')
      if(command==='proof') ElMessage.success('凭证已提交，请等待财务核款')
    }
  } finally {saving.value=false}
}
</script>
<template>
  <section class="funds">
    <h4>收退款与服务恢复</h4>
    <fieldset :disabled="busy || saving">
      <p v-if="data.pendingChannel==='bank'">对公收款 · {{data.bankAccount}}。请注明订单号，上传凭证后等待核款。</p>
      <div v-if="platform || data.owner || cash.some(o=>o.channel==='bank')" class="fields">
        <label v-if="platform || data.owner" class="wide">办理信息<input v-model.trim="form.reason" maxlength="200" placeholder="原因、争议说明或核查依据"></label>
        <template v-if="platform || cash.some(o=>o.channel==='bank' && !o.proof)">
          <label>原付款方<input v-model.trim="form.payer" maxlength="128"></label>
          <label v-if="platform">实际金额（元）<input v-model.trim="form.amount" type="number" min="0.01" step="0.01"></label>
          <label v-if="platform">本次流水<input v-model.trim="form.receipt" maxlength="80"></label>
          <label v-if="platform">退款时间（北京）<input v-model="form.paidAt" type="datetime-local"></label>
          <label class="wide">凭证<input :key="image?'selected':'empty'" type="file" accept="image/jpeg,image/png" @change="file"><span v-if="image">已选</span></label>
        </template>
      </div>
      <div v-for="o in cash" :key="o.quote.id" class="box">
        {{labels[o.channel]}} · {{o.quote.id}} · 应收 {{money(o.quote.total)}} {{o.state==='closed'?'已关闭，限晚到账登记':''}}
        <p v-if="o.issue">{{o.issue}} · 实收 {{money(o.received || 0)}}，请勿重复支付</p>
        <p v-if="o.payer">{{o.payer}} {{o.receipt}}</p>
        <p v-if="o.correction">请补正后重新上传 · {{o.correction}}</p>
        <p v-if="o.state==='closed' && o.channel==='bank' && !o.proof">{{platform?'核实晚到账后，填写实收信息并上传银行回单。':'仅已转账时补交凭证，请勿再次转账。'}}</p>
        <el-button v-if="platform && o.proof" @click="act('voucher',o.quote.id,undefined,o)">查看转账凭证</el-button>
        <el-button v-if="platform && o.channel==='bank' && o.proof && !o.receipt" @click="act('returnProof',o.quote.id,undefined,o)">退回补正</el-button>
        <el-button v-if="!platform && !o.proof && o.channel==='bank'" @click="act('proof',o.quote.id,undefined,o)">{{o.correction?'重新提交凭证':o.state==='closed'?'补交转账凭证':'上传转账凭证'}}</el-button>
        <span v-if="!platform && o.proof && !o.issue">凭证已交，等待核款</span>
        <el-button v-if="platform && (o.proof || o.channel==='manual' || o.state==='closed') && o.channel!=='wechat'" @click="act('reconcile',o.quote.id,undefined,o)">{{o.state==='closed'?'登记晚到账':o.issue?'按原实收重核':'确认到账'}}</el-button>
        <el-button v-if="platform && o.channel==='wechat' && o.issue" @click="act('reconcile',o.quote.id,undefined,o)">按原实收重核</el-button>
        <p v-if="platform && o.issue?.includes('额度不足') && data.used>o.quote.base+o.quote.extra && o.quote.unit && data.catalog.billing?.manual">
          仅补 {{data.used-o.quote.base-o.quote.extra}} 人，共 {{money((data.used-o.quote.base-o.quote.extra)*o.quote.unit)}}。
          <el-button @click="act('cover',o.quote.id)">核对补款</el-button>
        </p>
        <el-button v-if="platform && o.issue" @click="act('returnPayment',o.quote.id)">原单退回</el-button>
      </div>
      <p v-if="data.status==='已归档' && data.recovery!=='approved'">须核验归属、申请人权限和数据可恢复性。审核前请勿付款。</p>
      <el-button v-if="(data.owner || platform) && data.status==='已归档' && !pending && data.recovery!=='approved'" @click="act('restore')">{{platform?'登记授权代表申请':'申请恢复'}}</el-button>
      <template v-if="data.owner && !pending && data.current?.months && !data.until">
        <el-button @click="act('refundPreview',undefined,'whole')">核算整体退订</el-button>
        <el-button v-if="data.next" @click="act('refundPreview',undefined,'future')">核算取消下期</el-button>
      </template>
      <article v-if="data.refund">
        <b>{{labels[data.refund.kind]}} · 本次可退 {{money(data.refund.total)}}</b>
        <p v-for="p in data.refund.parts" :key="p.order">{{p.order}} · 实付 {{money(p.paid)}} · 剩 {{p.remaining}}/{{p.duration}} 天 · {{p.explanation}} · 退 {{money(p.amount)}}</p>
        <p>{{impact}}</p>
        <label><input type="checkbox" v-model="form.disputed">有争议，转人工</label>
        <el-button v-if="data.refund.parts.length" type="primary" @click="act(extra?'supplement':'request',extra,data.refund.kind==='whole'?'whole':'future')">{{extra?'确认补充明细':'确认申请'}}</el-button>
        <p v-else>无补充明细</p>
      </article>
      <article v-for="r in data.reviews" :key="r.id">
        <b>{{r.requested}} · {{labels[r.kind]}} · {{labels[r.state]}}</b>
        <p>{{r.reason}} {{r.decision}}</p>
        <p v-if="r.lines.length">申请 {{money(r.total)}} · 已退 {{money(r.returned)}} <span v-if="r.state==='approved'">· 未退 {{money(r.total-r.returned)}}</span></p>
        <div v-for="l in r.lines" :key="l.id" class="box">
          {{labels[l.channel]}} · {{l.order}} · 实付 {{money(l.paid)}} · 退 {{money(l.amount)}} · {{labels[l.state]}}
          <p>{{l.explanation}} {{l.note}} {{l.paidAt}} {{l.receipt}}</p>
          <template v-if="platform">
            原流水 {{l.original}} · 原付款方 {{l.payer || '需财务核对'}}
            <el-button v-if="l.state==='done' && (l.channel!=='wechat'||l.verified)" @click="act('voucher',l.id)">退款凭证</el-button>
            <div v-if="l.state==='due'||l.state==='failed'">
              <p v-if="l.alternative">替代方式 {{l.alternative}} · {{l.verified?'已复核':'待另一位高级管理员复核'}}</p>
              <el-button v-if="l.state==='failed'&&!l.alternative" @click="act('retry',l.id)">重试未退部分</el-button>
              <el-button v-if="(l.channel!=='wechat'||l.state==='failed')&&!l.verified" @click="act('alternative',l.id)">登记替代方式</el-button>
              <el-button v-if="l.alternative&&!l.verified" @click="act('verify',l.id)">复核替代方式</el-button>
              <template v-if="l.verified||l.channel!=='wechat'&&!l.alternative">
                <el-button @click="act('settle',l.id)">登记实际退款</el-button>
                <el-button @click="act('failed',l.id)">登记失败</el-button>
              </template>
            </div>
          </template>
        </div>
        <template v-if="r.state==='waiting'">
          <el-button v-if="data.owner && r.kind==='whole'" @click="act('refundPreview',r.id,'whole')">核对新增到账</el-button>
          <el-button v-if="data.owner" @click="act('withdraw',r.id)">撤回申请</el-button>
          <template v-if="platform">
            <el-button type="primary" @click="act('approve',r.id)">审核通过</el-button>
            <el-button @click="act('deny',r.id)">拒绝</el-button>
          </template>
        </template>
      </article>
    </fieldset>
    <el-dialog title="核对凭证" :model-value="!!view" append-to-body @close="view=''"><img :src="view" style="width:100%" alt="财务凭证"></el-dialog>
  </section>
</template>
<style scoped>
.funds{overflow-wrap:anywhere}fieldset{border:0;min-width:0;display:block;padding:0;margin:0}.fields{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}.wide{width:100%}
label{display:flex;align-items:center;gap:6px}input{border:1px solid #b9d4ca;border-radius:6px;padding:7px;width:130px}.wide input{flex:1}
article,.box{margin:12px 0;padding:12px;border-radius:10px;background:#f0f7f4}.box{background:white;border:1px solid #dce9e4}
button{margin:5px 6px 5px 0!important}p{margin:6px 0}
</style>
