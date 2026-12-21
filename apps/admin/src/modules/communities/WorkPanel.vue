<script setup lang="ts">
import { ref, computed, onUnmounted } from 'vue'
import TableDownload from './TableDownload.vue'
import { ElMessageBox } from 'element-plus'
import { officeApi, officeError as message, type OfficeTypes } from '../../services/office'
const props = defineProps<{group:string;permissions:string[];token:string;initial?:string;upcoming?:boolean}>()
const client = officeApi(props.token)
async function confirmAction(title:string,content:string) {
  return ElMessageBox.confirm(content,title,{type:'warning',confirmButtonText:'确认',cancelButtonText:'取消'}).then(()=>true,()=>false)
}
type Row=OfficeTypes['WorkRow']
type Section=OfficeTypes['WorkInput']['section']
type Fee=OfficeTypes['OfficeFeeInput']
const tabs:{area:string;key:string;section:Section;label:string}[]=[
  {area:'会员',key:'members.stats',section:'members.stats',label:'会员统计'},
  {area:'会员',key:'members.active',section:'members.active',label:'活跃统计'},
  {area:'会员',key:'members.list',section:'members.list',label:'会员名单'},
  {area:'会员',key:'members.profile',section:'members.profile',label:'基础资料'},
  {area:'会员',key:'members.rank',section:'members.rank',label:'邀请贡献'},
  {area:'会员',key:'members.links',section:'members.links',label:'邀请链路'},
  {area:'会员',key:'members.actions',section:'members.actions',label:'活跃明细'},
  {area:'会员',key:'members.free',section:'members.free',label:'免费入会审核'},
  {area:'会员',key:'members.register',section:'members.register',label:'认定在册'},
  {area:'会员',key:'members.revoke',section:'members.revoke',label:'撤销在册'},
  {area:'会员',key:'members.remove',section:'members.remove',label:'移除普通成员'},
  {area:'活动',key:'activity.stats',section:'activity.stats',label:'活动统计'},
  {area:'活动',key:'activity.list',section:'activity.list',label:'场次详情'},
  {area:'活动',key:'activity.roster',section:'activity.roster',label:'报名与到场'},
  {area:'活动',key:'activity.moderate',section:'activity.moderate',label:'下架与恢复'},
  {area:'活动',key:'activity.feedback',section:'activity.feedback',label:'评论处置'},
  {area:'活动',key:'activity.feedback',section:'reviews',label:'点评处置'},
  {area:'商友圈',key:'circle.stats',section:'circle.stats',label:'内容统计'},
  {area:'商友圈',key:'circle.list',section:'circle.list',label:'内容列表'},
  {area:'商友圈',key:'circle.review',section:'circle.review',label:'内容审核'},
  {area:'商友圈',key:'circle.moderate',section:'circle.moderate',label:'违规处置'},
  {area:'会费',key:'fees.follow',section:'fees.follow',label:'会费跟进'},
  {area:'会费',key:'fees.review',section:'fees.review',label:'收费入会审核'},
  {area:'会费',key:'fees.ledger',section:'fees.ledger',label:'金额明细'},
  {area:'会费',key:'fees.settings',section:'fees.settings',label:'会费与收款'},
]
const verbs={register:'认定在册',revoke:'撤销在册',remove:'移出社群',free:'通过免费入会',paid:'核对并通过',unpublish:'下架活动',restore:'恢复活动',
  hideComment:'隐藏评论',hideReview:'隐藏点评',removePost:'下架帖子',restorePost:'恢复帖子',open:'查看名单'}
const menu=computed(()=>['会员','活动','商友圈','会费'].map(area=>({area,
  links:tabs.filter(tab=>tab.area===area && props.permissions.includes(tab.key))})).filter(group=>group.links.length))
const upcoming=ref(props.upcoming??false)
const rosterFilters=[{key:'active',label:'有效报名'},{key:'cancelled',label:'已取消'},{key:'all',label:'全部报名'}] as const
const rosterStatus=ref<'all'|'active'|'cancelled'>('active')
const section=ref<Section>(),activity=ref<string>(),busy=ref(false),error=ref(''),notice=ref('')
const rows=ref<Row[]>([]),columns=ref<string[]>([]),more=ref(false),note=ref(''),ready=ref(false)
const target=ref<Row>(),proof=ref(''),reason=ref(''),qr=ref('')
const paid=ref(false),amount=ref(''),instructions=ref(''),version=ref(''),upload=ref<Fee['qr']>()
const needReason=computed(()=>['hideComment','hideReview','removePost','restorePost','unpublish','restore'].includes(target.value?.action||''))
let active=true
onUnmounted(()=>{active=false})
function close() {
  proof.value=reason.value=error.value=''
  target.value=undefined
}
async function load(append=false) {
  if (!section.value || busy.value || (append && !more.value)) return
  busy.value=true
  error.value=''
  if (!append) {
    close(); rows.value=[]; columns.value=[]; ready.value=more.value=false
    note.value=qr.value=''; upload.value=undefined
  }
  try {
    const result=await client.officeWork(props.group,{section:section.value,activity:activity.value,upcoming:upcoming.value,status:section.value==='registrations'?rosterStatus.value:undefined,offset:rows.value.length,limit:20})
    if (!active) return
    rows.value.push(...result.items.filter(item=>!rows.value.some(r=>r.id===item.id)))
    columns.value=result.columns; note.value=result.note||''; more.value=result.hasMore; ready.value=true
    if (section.value==='fees.settings') {
      const first=result.items[0]
      paid.value=first?.cells[0]==='收费'
      amount.value=paid.value?first?.cells[1]||'':''
      instructions.value=first?.cells[2]||''; version.value=first?.id||''; qr.value=result.qr||''
    }
  } catch(e) { error.value=message(e) }
  finally { busy.value=false }
}
function choose(next:Section,id?:string) {
  if (busy.value) return
  upcoming.value=false
  rosterStatus.value='active'
  section.value=next; activity.value=id; notice.value=''
  void load()
}
async function start(row:Row) {
  if (busy.value || !row.action) return
  if (row.action==='open') return choose('registrations',row.id)
  close(); notice.value=''; target.value=row
  if (row.action!=='paid') return
  busy.value=true
  try { proof.value=(await client.officeProof(props.group,{target:row.id})).image }
  catch(e) { error.value=message(e) }
  finally { busy.value=false }
}
async function submit() {
  const row=target.value
  if (!row?.action || row.action==='open' || busy.value || (row.action==='paid' && !proof.value)) return
  if (needReason.value && !reason.value.trim()) {error.value='请填写处理原因';return}
  busy.value=true
  try {
    if (!await confirmAction('确认'+verbs[row.action],row.cells.slice(0,2).join(' · ')) || !active) return
    await client.officeAct(props.group,{target:row.id,action:row.action,reason:reason.value.trim()})
    notice.value='处理成功'
  } catch(e) { error.value=message(e);return }
  finally { busy.value=false }
  await load()
}
async function saveFee() {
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
async function pickImage(event:globalThis.Event) {
  const file=(event.target as globalThis.HTMLInputElement).files?.[0]
  if (!file || busy.value) return
  busy.value=true
  try {
    if (file.size>2097152) {error.value='图片不能超过 2 MB';return}
    const bytes=new Uint8Array(await file.arrayBuffer())
    let data=''
    for (const byte of bytes) data+=String.fromCharCode(byte)
    useQr(globalThis.btoa(data))
  } catch {error.value='图片读取失败，请重试'}
  finally {busy.value=false}
}
const canExport=computed(()=>{
  const key=section.value==='members.list'||section.value==='members.actions'?'members.export':
    section.value==='registrations'?'activity.export':section.value==='fees.ledger'?'fees.export':''
  return props.permissions.includes(key)
})
const exportColumns=computed(()=>columns.value.filter((_,i)=>i!==3 ||
  !(section.value==='members.list' && columns.value[3]==='身份（主要在前）' || section.value==='registrations')))
async function exportWork(format:'excel'|'image',fields:number[]) {
  const result=await client.officeWork(props.group,{section:section.value!,activity:activity.value,offset:0,limit:100,download:true,
    status:section.value==='registrations'?rosterStatus.value:undefined,format,fields,expected:exportColumns.value})
  return {columns:result.columns,cells:result.items.map(row=>row.cells),file:result.file}
}
function csvCell(value:string) {
  const safe=/^[\s\uFEFF]*[=+@-]/.test(value)?"'"+value:value
  return '"'+safe.replaceAll('"','""')+'"'
}
async function download() {
  if (busy.value || !canExport.value || !section.value) return
  busy.value=true;error.value=''
  const cells:string[][]=[]
  try {
    if (!await confirmAction('导出当前数据','请妥善保管，仅用于本社群管理') || !active) return
    let offset=0
    while (active) {
      const page=await client.officeWork(props.group,{section:section.value,activity:activity.value,offset,limit:100,status:section.value==='registrations'?rosterStatus.value:undefined,download:true})
      if (!active) return
      if (!offset) cells.push(page.columns)
      if (page.columns.join('\n')!==cells[0].join('\n')) {error.value='权限或字段已变化，请刷新后再导出';return}
      cells.push(...page.items.map(row=>row.cells))
      if (!page.hasMore) break
      offset+=page.items.length
    }
    const link=globalThis.document.createElement('a')
    const csv=cells.map(row=>row.map(csvCell).join(',')).join('\r\n')
    const url=globalThis.URL.createObjectURL(new globalThis.Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}))
    link.href=url;link.download='社群-'+section.value+'.csv';link.click()
    globalThis.setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000)
    notice.value='已生成 '+(cells.length-1)+' 条记录'
  } catch(e) { error.value=message(e) }
  finally {busy.value=false}
}

if (props.initial) {
  const initial=tabs.find(t=>(props.initial==='first' || t.section===props.initial) && props.permissions.includes(t.key))
  if(initial) {section.value=initial.section;void load()}
}
</script>
<template>
  <div v-if="menu.length" class="sheet">
    <div class="title">日常管理</div>
    <div v-for="group in menu" :key="group.area" class="bar">
      <span class="area">{{ group.area }}</span>
      <button v-for="link in group.links" :key="link.section" :disabled="busy" :class="{primary:section===link.section || (link.section==='activity.roster' && section==='registrations')}" @click="choose(link.section)">{{ link.label }}</button>
    </div>
    <div v-if="section" class="entry">
      <div v-if="!target" class="bar">
        <button v-if="upcoming" :disabled="busy" @click="choose('activity.list')">24 小时内开始 · 查看全部</button>
        <button v-if="section==='registrations'" :disabled="busy" @click="choose('activity.roster')">返回场次</button>
        <button :disabled="busy" @click="load()">刷新</button>
        <div v-if="section==='registrations'" class="bar">
          <button v-for="s in rosterFilters" :key="s.key" :disabled="busy" :class="{primary:rosterStatus===s.key}" @click="rosterStatus=s.key;load()">{{s.label}}</button>
        </div>
        <button v-if="canExport && ready && rows.length" :disabled="busy" @click="download">导出当前列表</button>
        <TableDownload v-if="canExport && ready && rows.length && !busy" :request="exportWork" :columns="exportColumns" :title="(note && section==='registrations'?note+' · 报名名单':'社群明细')"/>
      </div>
      <div v-if="note" class="desc">{{ note }}</div>
      <div v-if="notice" class="desc">{{ notice }}</div>
      <div v-if="target && target.action" class="entry">
        <div class="title">{{ verbs[target.action] }}</div>
        <div v-for="(value,index) in target.cells" :key="index">{{ columns[index] }} · {{ value }}</div>
        <img alt="缴费凭证" v-if="proof" class="picture" :src="proof" />
        <textarea v-if="needReason" v-model="reason" placeholder="填写处理原因" :maxlength="500" />
        <div class="bar">
          <button v-if="target.action!=='paid'||proof" class="primary" :disabled="busy" @click="submit">{{ verbs[target.action] }}</button>
          <button v-else :disabled="busy" @click="start(target)">重新加载凭证</button>
          <button :disabled="busy" @click="close">返回列表</button>
        </div>
      </div>
      <div v-else-if="section==='fees.settings' && ready">
        <div class="bar">
          <button :disabled="busy" :class="{primary:!paid}" @click="paid=false">免费入会</button>
          <button :disabled="busy" :class="{primary:paid}" @click="paid=true">收费入会</button>
        </div>
        <template v-if="paid">
          <div>每人会费（元）</div>
          <input v-model="amount" placeholder="请输入金额" :maxlength="11" />
          <div>线下收款说明</div>
          <textarea v-model="instructions" placeholder="请填写缴费方式及核对说明" :maxlength="1000" />
          <div>收款码</div>
          <img alt="收款码" v-if="qr" :src="qr" class="picture" />
          <input type="file" :disabled="busy" accept="image/png,image/jpeg" @change="pickImage" />
        </template>
        <div class="bar"><button :disabled="busy" class="primary" @click="saveFee">保存会费设置</button></div>
      </div>
      <template v-else-if="ready">
        <div v-for="row in rows" :key="row.id" class="entry">
          <div class="grid">
            <div v-for="(value,index) in row.cells" :key="index"><span class="desc">{{ columns[index] }} · </span>{{ value }}</div>
          </div>
          <div v-if="row.action" class="bar"><button :disabled="busy" @click="start(row)">{{ row.action==='paid'?'核对凭证':verbs[row.action] }}</button></div>
        </div>
        <button v-if="more" :disabled="busy" @click="load(true)">{{error?'重试加载':'加载更多'}}</button>
        <div v-else-if="!busy" class="desc">{{ rows.length?'已显示全部':'暂无记录' }}</div>
      </template>
      <div v-if="busy" class="desc">正在处理…</div>
      <div v-if="error" class="note">{{ error }}</div>
    </div>
  </div>
</template>
<style scoped>
.sheet{border-top:1px solid #e1ebe5;padding:20px 0}.title{font-size:18px;font-weight:600}.desc,.note{font-size:14px;color:#597168;margin:10px 0}.note{color:#a54a21}input,textarea{padding:9px;border:1px solid #cddbd5;border-radius:6px;width:240px;max-width:100%;box-sizing:border-box}
.sheet{overflow-wrap:anywhere;line-height:1.6}.bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0}
.entry{border-top:1px solid #e4ede7;padding:12px 0}.sheet button{cursor:pointer;margin:0;padding:6px 12px;font-size:14px;line-height:1.65;background:#f0f6f3;border:0;border-radius:8px;color:#186849}
.sheet button::after{border:0}.sheet button.primary{background:#14684a;color:white}.sheet button.danger{background:#fff2ef;color:#9f3424}
.sheet button[disabled]{opacity:.5}.sheet button:hover{filter:brightness(.96)}
.area{font-weight:600;min-width:52px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:6px}.picture{display:block;width:100%;max-width:420px;margin:12px 0}.sheet textarea{display:block;width:100%;box-sizing:border-box;min-height:92px;margin:10px 0}
</style>
