<script setup lang="ts">
import { ref,watch,onUnmounted } from 'vue'
import { ElMessageBox,ElMessage } from 'element-plus'
import { errorMessage } from '../../services/admin'
import { openingsApi } from '../../services/community-openings'
import { billingDraft } from './plan-draft'
import type { OfficeTypes } from '../../services/office'
type Catalog=OfficeTypes['PlanCatalog']
const emit = defineEmits<{ changed: [] }>()
defineExpose({ edit })
const draft=billingDraft('catalog'),busy=ref(false),error=ref(''),open=ref(false),config=ref<Catalog>()
const priceFields=['price','discount','unit'] as const
const labels={price:'套餐价',discount:'减免',unit:'单人增购'}
let alive=true
onUnmounted(()=>{alive=false})
function convert(c:Catalog,toCents:boolean) {
  const result:Catalog=JSON.parse(JSON.stringify(c))
  for(const t of result.tiers) for(const p of t.prices) for(const key of priceFields) {
    if(p[key]==null) p[key]=0
    p[key]=toCents?Math.round(p[key]*100):p[key]/100
  }
  if(result.billing) {
    const n=result.billing.threshold
    result.billing.threshold=typeof n==='number'?(toCents?Math.round(n*100):n/100):undefined
  }
  return result
}
watch(config,v=>{if(open.value && v && !draft.save(v)) error.value='草稿暂时只能保存在本页'},{deep:true,flush:'sync'})
async function edit() {
  if(busy.value) return
  busy.value=true;error.value=''
  try {
    const latest=await openingsApi.plans()
    if(!alive) return
    const saved=await draft.restore<Catalog>()
    if(!alive) return
    if(saved && saved.version!==latest.version) error.value='平台配置已更新，请对照当前价格重新填写。'
    if(saved && saved.version!==latest.version) draft.save(undefined)
    config.value=saved?.version===latest.version?saved:convert(latest,false)
    open.value=true
  } catch(e){if(alive) ElMessage.error(errorMessage(e))}
  finally {busy.value=false}
}
async function save() {
  if(!config.value || busy.value) return
  busy.value=true
  try {
    const c=convert(config.value,true)
    if(!await ElMessageBox.confirm('新设置用于后续报价。已成交订单、已经开始的试用或宽限期不变。','确认更新套餐',{confirmButtonText:'保存',cancelButtonText:'取消'}).then(()=>true,()=>false) || !alive) return
    await openingsApi.configure(c)
    draft.save(undefined)
    if(alive) {open.value=false;ElMessage.success('套餐与试用设置已保存');emit('changed')}
  } catch(e){if(alive) error.value=errorMessage(e)}
  finally {busy.value=false}
}
</script>
<template>
  <el-dialog v-model="open" width="min(930px,96vw)" title="套餐与试用设置" :close-on-click-modal="false" :show-close="!busy">
    <fieldset v-if="config" :disabled="busy">
      <div class="line">
        <label><input v-model="config.trial" type="checkbox" @change="config.self=config.trial && config.self">允许试用</label>
        <label><input v-model="config.self" type="checkbox" :disabled="!config.trial">开放会长自助试用</label>
        <label>试用档位 <select v-model="config.trialTier"><option v-for="(t,i) in config.tiers" :key="i" :value="i">{{t.name}}</option></select></label>
        <label>试用天数 <input v-model.number="config.days" type="number" min="1"></label>
        <label>试用人数 <input v-model.number="config.seats" type="number" min="0"></label>
        <label>续费宽限天数 <input v-model.number="config.grace" type="number" min="0"></label>
      </div>
      <p>单位为元。减免按每期固定金额填写，单人增购价按完整周期填写。价格为 0 时不开放对应购买。</p>
      <section v-if="config.billing">
        <strong>订阅收款与退订</strong>
        <div class="line">
          <label><input type="checkbox" v-model="config.billing.manual">人工开通</label>
          <label><input type="checkbox" v-model="config.billing.bank">对公转账</label>
          <label><input type="checkbox" v-model="config.billing.wechat">微信支付（小程序）</label>
          <label>保留天数<input type="number" min="1" max="3650" v-model.number="config.billing.retention"></label>
        </div>
        <label v-if="config.billing.bank">对公收款信息<input style="flex:1" v-model.trim="config.billing.account" maxlength="200" placeholder="户名、开户行及账号"></label>
        <div class="line">
          <label>退款审核<select v-model="config.billing.review"><option value="manual">全部人工</option><option value="auto">自动审核</option><option value="conditional">按条件</option></select></label>
          <label v-if="config.billing.review==='conditional'">自动审核上限（元）<input v-model.number="config.billing.threshold" type="number" min="0" step=".01"></label>
        </div>
        <p>按条件时，仅无异常且未超过上限的下期取消可自动审核。未填上限转人工。对公和人工收款仍需财务实际退款。</p>
      </section>
      <div class="plans">
        <section v-for="(tier,i) in config.tiers" :key="i">
          <label>第 {{i+1}} 档 <input v-model.trim="tier.name" maxlength="32"></label>
          <label>基础人数 <input v-model.number="tier.base" type="number" min="0"></label>
          <div v-for="(rate,j) in tier.prices" :key="j">
            <strong>{{['月付','季付','年付'][j]}}</strong>
            <label v-for="key in priceFields" :key="key">{{labels[key]}} <input v-model.number="rate[key]" type="number" step="0.01" min="0"></label>
          </div>
        </section>
      </div>
    </fieldset>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template #footer><el-button :disabled="busy" @click="open=false">稍后继续</el-button><el-button type="primary" :loading="busy" @click="save">保存设置</el-button></template>
  </el-dialog>
</template>
<style scoped>
fieldset{border:0;margin:0;padding:0}.line,.plans{display:flex;flex-wrap:wrap;gap:14px}.plans section{flex:1;min-width:200px;padding:15px;background:#f4f8f7;border-radius:12px}
.plans section div{border-top:1px solid #d5e5e1;margin-top:10px;padding-top:10px}label{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:4px 0}
input:not([type=checkbox]),select{width:108px;padding:5px 8px;border:1px solid #cddbd7;border-radius:6px;color:#163e34}.line input[type=number]{width:68px}strong{color:#18614f}
</style>
