import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'

test('社群管理卡片不继承全局大面板高度，组件样式使用微信支持的选择器', () => {
  const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  const office = name => source('pages/community/' + name)
  const components = ['AdmissionPanel', 'AdminMemberPicker', 'ChairOverview', 'BoardPanel', 'ChairsPanel', 'DelegatePanel', 'PolicyPanel',
    'ServiceNotice', 'OfficePeople', 'SubscriptionPanel', 'TitleAssignment', 'WorkPanel'].map(name => office(name + '.vue'))
  components.push(source('components/business/MemberTitles.vue'))
  const styles = [office('office.css'), ...components.map(file => file.split('<style scoped>')[1])]
  for (const style of styles) {
    for (const [, selectors] of style.matchAll(/(?:^|[;}])\s*([^{};]+)\{/g)) {
      assert.doesNotMatch(selectors, /(?:^|[\s,>])(?:button|input|textarea|picker|text|label|select)\b|\[|#/)
    }
  }
  for (const file of [...components, ...['manage', 'join', 'spaces', 'discover', 'confirm', 'opening'].map(name => office(name + '.vue'))]) {
    assert.doesNotMatch(file, /class="[^"]*\bsheet\b/)
  }
  assert.match(office('manage.vue'), /class="office-card"/)
  assert.match(office('DelegatePanel.vue'), /进入运营看板/)
})

const workMenu = {}
const menuScript = readFileSync(new URL('../src/pages/community/work-menu.ts',import.meta.url),'utf8')
new Function('exports', ts.transpileModule(menuScript, {compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
}}).outputText)(workMenu)

function panel(name,variables,api,permissions=[],answers=[],initial={},hooks={}) {
  const file=readFileSync(new URL('../src/pages/community/'+name+'.vue',import.meta.url),'utf8')
  const script=file.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code=ts.transpileModule(script+'\nexport { '+variables+' }',{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const props=vue.reactive({group:'group-a',bottom:0,permissions,...initial})
  let dispose
  const messages=[]
  const deps={
    './work-menu':workMenu,'@/stores/session':{useSessionStore:()=>hooks.session??{epoch:1}},
    '@/services/wechat/subscribe':{choosePaymentProof:hooks.choose??(async()=> 'chosen-image')},
    vue:{...vue,inject:(key,fallback)=>hooks.provided?.[key]??fallback,onMounted:()=>{},onUnmounted:fn=>{dispose=fn}},
    '@/services/api':{api,errorMessage:e=>e.message},
    '@/services/api/environment':{API_BASE_URL:hooks.environment??'https://one.invalid'},
  }
  const page={}
  new Function('exports','require','defineProps','defineEmits','uni',code)(page,key=>deps[key],()=>props,()=>hooks.emit??(()=>{}),
    {...hooks.storage,pageScrollTo:options=>hooks.scroll?.(options),showModal:async options=>{messages.push(options);if(hooks.modal) return hooks.modal(options);const result={confirm:answers.shift()};options.success?.(result);return result}})
  return {page,dispose,messages,props}
}

test('运营设置改回原值不再询问恢复，草稿按账号、环境、社群和版本区分',async()=>{
  const drafts=new Map()
  const storage={
    getStorageSync:key=>drafts.get(key),
    setStorageSync:(key,value)=>drafts.set(key,value),
    removeStorageSync:key=>drafts.delete(key),
  }
  const original={version:1,mode:'private',join:'default',invite:'default',circleName:''}
  const open=async({owner='owner',environment,group='group-a',version=1,modal}={})=>{
    const screen=panel('PolicyPanel','load,form',{policy:async()=>({...original,version})},
      [],[],{group},{session:{member:{id:owner}},environment,storage,modal})
    await screen.page.load()
    return screen
  }
  const first=await open()
  first.page.form.value.join='review'
  await vue.nextTick()
  assert.equal(drafts.size,1)
  first.page.form.value.join='default'
  await vue.nextTick()
  assert.equal(drafts.size,0)
  first.page.form.value.circleName='共读会'
  await vue.nextTick()
  first.dispose()
  for(const args of [{owner:'other'},{environment:'https://two.invalid'},{group:'group-b'},{version:2}]){
    const screen=await open(args)
    assert.equal(screen.messages.length,0)
    screen.dispose()
  }
  const failed=await open({modal:options=>options.fail()})
  assert.equal(failed.page.form.value.circleName,'')
  failed.dispose()
  assert.equal(drafts.size,1)
  const restored=await open({modal:options=>options.success({confirm:true})})
  assert.equal(restored.page.form.value.circleName,'共读会')
  restored.dispose()
  const discarded=await open({modal:options=>options.success({confirm:false,cancel:true})})
  assert.equal(discarded.page.form.value.circleName,'')
  assert.equal(drafts.size,0)
  discarded.dispose()
  assert.equal((await open()).messages.length,0)
})

test('identity changes keep the main title first, exclude disabled entries and require consent',async()=>{
  const calls=[]
  const person={name:'李',number:'M1',memberId:'m',revision:'r8',titles:[{id:'a',name:'会员'}]}
  const {page}=panel('TitleAssignment','select,preview,confirming,save,summary,options,editing,solo',{
    titleRoster:async(group,offset,memberId)=>{
      assert.deepEqual([group,offset,memberId],['group-a',0,'m'])
      return {items:[person],version:7,hasMore:false}
    },
    titleCatalog:async()=>({items:[{id:'b',name:'理事',active:true},{id:'c',name:'停用',active:false}],settings:{version:7},hasMore:false}),
    titleAssign:async (group,input)=>{calls.push([group,input])},
  },['members.title'],[],{mode:'edit',target:'m',name:'示例商会'})
  await setImmediate()
  assert.deepEqual(page.options.value.map(row=>row.id),['b'])
  page.select(page.options.value[0],true)
  page.preview()
  assert.equal(page.confirming.value,true)
  assert.equal(page.solo.value.number,'M1')
  assert.match(page.summary.value,/主要 理事、兼任 会员/)
  page.confirming.value=false
  await page.save()
  assert.equal(calls.length,0)
  assert.equal(page.editing.value,true)
  page.preview()
  await page.save()
  assert.deepEqual(calls,[['group-a',{version:7,ids:['b','a'],targets:[{memberId:'m',revision:'r8'}]}]])
  assert.equal(page.editing.value,false)
})

test('订阅提示匹配开放渠道、所选报价和未结订单，试用不提示转账',()=>{
  const {page}=panel('SubscriptionPanel','data,channel,paymentHint',{})
  page.data.value={catalog:{billing:{manual:true}}}
  assert.match(page.paymentHint.value,/人工办理/)
  page.data.value.catalog.billing.bank=true
  assert.equal(page.paymentHint.value,'')
  page.data.value.preview={months:1}
  page.channel.value='bank'
  assert.match(page.paymentHint.value,/对公转账/)
  page.data.value.preview.months=0
  assert.equal(page.paymentHint.value,'')
  page.data.value.pending={months:1}
  page.data.value.pendingChannel='wechat'
  assert.match(page.paymentHint.value,/微信支付/)
})

test('closed bank orders resubmit only their own proof revision after confirmation',async()=>{
  const calls=[]
  const {page,messages}=panel('SubscriptionPanel','data,settle,latePayers,payer,error',{
    subscription:async (group,input)=>{calls.push(input);return {orders:[]}},
  },[],[false,true])
  page.data.value={name:'示例',orders:[{quote:{id:'closed'},state:'closed',channel:'bank',proofRevision:'corrected'}]}
  page.payer.value='另一张订单'
  await page.settle('proof','closed')
  assert.match(page.error.value,/付款方/)
  page.latePayers.value.closed='已转账单位'
  await page.settle('proof','closed')
  assert.equal(calls.length,0)
  assert.match(messages[0].content,/订单保持关闭.*closed.*已转账单位/)
  await page.settle('proof','closed')
  assert.equal(calls.length,1)
  assert.equal(calls[0].proofRevision,'corrected')
  assert.equal(calls[0].payer,'已转账单位')
  assert.equal(calls[0].proof,'chosen-image')
  assert.equal(page.payer.value,'另一张订单')
})

test('退订核算展示本次报价，切换账号、社群或刷新订单后丢弃迟到结果',async()=>{
  const session={epoch:1}, calls=[]
  let finish
  const {page,props,messages}=panel('SubscriptionPanel','data,settle,busy,error',{
    subscription:(group,body)=>new Promise(resolve=>{calls.push({group,body});finish=resolve}),
  },[],[],{},{session})
  const result={orders:[],refund:{kind:'whole',total:12258,fingerprint:'december'}}
  page.data.value={orders:[]}
  const preview=page.settle('refundPreview',undefined,'whole')
  assert.equal(page.busy.value,true)
  await page.settle('refundPreview',undefined,'whole')
  assert.equal(calls.length,1)
  assert.equal(calls[0].group,'group-a')
  assert.equal(calls[0].body.kind,'whole')
  assert.equal(calls[0].body.command,'refundPreview')
  finish(result)
  await preview
  assert.equal(page.data.value.refund.total,12258)
  assert.equal(page.busy.value,false)
  for(const change of [()=>session.epoch++,()=>{props.group='group-b'},()=>{page.data.value={orders:[]}}]) {
    page.data.value={orders:[]}
    const late=page.settle('refundPreview',undefined,'whole')
    change()
    finish(result)
    await late
    assert.equal(page.data.value.refund,undefined)
  }
  await page.settle('request',undefined,'whole')
  assert.match(page.error.value,/重新核算/)
  assert.equal(calls.length,4)
  assert.equal(messages.length,0)
})

test('从整体退订切换到增购，旧的金额、理由和争议选项不会带到下一次申请',async()=>{
  const calls=[]
  const {page,messages}=panel('SubscriptionPanel','data,choose,settle,reason,disputed,shownRefund,error',{
    subscription:async (_,input)=>{calls.push(input);return {orders:[]}},
  })
  page.data.value={orders:[],catalog:{},refund:{kind:'whole',total:9032,fingerprint:'old'}}
  page.reason.value='服务到期后暂停'
  page.disputed.value=true
  page.shownRefund.value='old'
  page.choose('add')
  assert.equal(page.data.value.refund,undefined)
  assert.equal(page.reason.value,'')
  assert.equal(page.disputed.value,false)
  assert.equal(page.shownRefund.value,'')
  await page.settle('request',undefined,'whole')
  assert.match(page.error.value,/重新核算/)
  assert.equal(calls.length,0)
  assert.equal(messages.length,0)
})

test('重新核算另一种退款失败时，不能拿上一份报价提交或发送旧的理由',async()=>{
  const calls=[]
  const {page,messages}=panel('SubscriptionPanel','data,settle,reason,disputed,error',{
    subscription:async (_,input)=>{calls.push(input);throw new Error('暂时无法核算')},
  })
  page.data.value={orders:[],refund:{kind:'whole',total:9032,fingerprint:'old'}}
  page.reason.value='退订旧方案'
  page.disputed.value=true
  await page.settle('refundPreview',undefined,'future')
  assert.equal(calls[0].reason,undefined)
  assert.equal(page.data.value.refund,undefined)
  assert.equal(page.disputed.value,false)
  assert.equal(page.reason.value,'')
  await page.settle('request',undefined,'whole')
  assert.match(page.error.value,/重新核算/)
  assert.equal(calls.length,1)
  assert.equal(messages.length,0)
})

test('zero refund still needs explicit shutdown confirmation and keeps the server fingerprint',async()=>{
  const calls=[]
  const {page,messages}=panel('SubscriptionPanel','data,settle',{
    subscription:async (group,input)=>{calls.push(input);return {orders:[]}},
  },[],[false,true])
  page.data.value={orders:[],name:'测试社群',refund:{kind:'whole',total:0,fingerprint:'frozen'}}
  await page.settle('request',undefined,'whole')
  assert.equal(calls.length,0)
  assert.match(messages[0].content,/停服/)
  await page.settle('request',undefined,'whole')
  assert.equal(calls[0].fingerprint,'frozen')
})

test('subscription respects current and future terms and submits only after the chair accepts the quote',async()=>{
  const calls=[]
  const current={name:'基础档',tier:0,months:1,base:100,extra:3}
  const q={...current,id:'q',fingerprint:'v',quantity:2,action:'add',total:800,unit:1200,billed:10,duration:30}
  const {page}=panel('SubscriptionPanel','data,available,choose,run,extra,quote,periods',{
    subscription:async (id,input)=>{
      calls.push({id,input})
      return {name:'示例',catalog:{billing:{bank:true}},current,next:{...current,extra:1},orders:[],status:'生效中',
        preview:input.command==='preview'?q:undefined,pending:input.command==='submit'?q:undefined}
    },
  },[],[false,true])
  await page.run('view')
  assert.deepEqual(page.available.value,['add','next'])
  assert.deepEqual(page.periods.value.map(t=>t.extra),[3,1])
  page.choose('add')
  page.extra.value=2
  await page.run('preview')
  await page.run('submit')
  assert.equal(calls.length,2)
  await page.run('submit')
  assert.equal(calls[2].id,'group-a')
  assert.equal(calls[2].input.channel,'bank')
  assert.deepEqual([calls[2].input.id,calls[2].input.fingerprint,calls[2].input.extra],['q','v',2])
  assert.equal(page.data.value.pending.total,800)
  assert.deepEqual(page.available.value,[])
})

test('ops board scopes navigation, guards duplicate pagination and ignores stale group responses',async()=>{
  let finish
  const calls=[]
  const response={metrics:[],details:[{key:'added',label:'新增',downloadable:false}],asOf:47,charts:[],rows:[{cells:['1']}],hasMore:true}
  const {page,dispose}=panel('BoardPanel','tabs,period,load,view,openDetail,details,page,move',{
    board:async (group,input)=>{
      calls.push({group,input})
      if(input.offset || input.area==='growth') return new Promise(resolve=>{finish=resolve})
      return response
    },
  },['board.entry','board.summary','members.stats'])
  assert.deepEqual(page.tabs.value.map(t=>t.key),['overview','growth'])
  assert.equal(page.period.value,'week')
  await page.load()
  page.openDetail(response.details[0])
  await vue.nextTick()
  assert.equal(calls[1].input.asOf,47)
  const pending=page.details(true)
  await page.details(true)
  assert.equal(calls.length,3)
  dispose()
  finish(response)
  await pending
  assert.equal(page.page.value.rows.length,1)
})
const sample={number:'member-1',role:'assistant',name:'示例会员',revision:'',permissions:[]}
function picker(api) {
  const events=[]
  const harness=panel('AdminMemberPicker','search,rows,browse,pick,more,error,checkError,open,close',api,[],[],{disabled:false},{emit:(...args)=>events.push(args)})
  return {...harness,events}
}
test('同名选择使用平台编号复核，会员编号只用来辨认，旧编号方式仍可用', async()=>{
  const second={name:'陈珂',number:'P02',communityNumber:'S09'}
  const calls=[]
  const {page,events}=picker({
    delegateCandidates:async(...args)=>{calls.push(args);return {items:[{name:'陈珂',number:'P01',communityNumber:'S07'},second],hasMore:false}},
    candidate:async(group,number)=>{calls.push([group,number]);return {...sample,name:'陈珂',number}},
  })
  page.search.value=' 陈珂 '
  await page.browse()
  assert.equal(page.rows.value.length,2)
  await page.pick(page.rows.value[1])
  assert.deepEqual(calls,[['group-a','陈珂',0],['group-a','P02']])
  assert.equal(events[0][1].communityNumber,'S09')
  page.search.value='P01'
  await page.pick()
  assert.equal(events[1][1].number,'P01')
})
test('候选分页重试使用原偏移，搜索更换、切群、取消或销毁后丢弃旧结果',async()=>{
  let resolve
  const pending=()=>new Promise(done=>{resolve=done})
  const row={number:'P01',communityNumber:'S01',name:'小桃'}
  let tries=0
  const {page,props,events,dispose}=picker({
    delegateCandidates:async(group,search,offset)=>{
      if(search==='旧') return pending()
      if(!offset)return {items:[row],hasMore:true}
      assert.equal(offset,1)
      if(!tries++)throw new Error('请重试')
      return {items:[row,{...row,number:'P02'}],hasMore:false}
    },
    candidate:pending,
  })
  page.search.value='旧'
  const old=page.browse()
  page.search.value='小桃'
  await page.browse()
  resolve({items:[],hasMore:false})
  await old
  assert.equal(page.rows.value.length,1)
  await page.browse(true)
  assert.equal(page.rows.value.length,1)
  assert.equal(page.error.value,'请重试')
  await page.browse(true)
  assert.equal(page.rows.value.length,2)
  assert.equal(page.more.value,false)
  for(const reason of ['name','close','switch','dispose']){
    const task=page.pick(row)
    if(reason==='switch')props.group='group-b'
    if(reason==='close')page.close()
    if(reason==='dispose')dispose()
    resolve({...sample,...row,name:reason==='name'?'已改名':row.name})
    await task
    if(reason==='name')assert.match(page.checkError.value,/已变化/)
  }
  assert.equal(page.open.value,false)
  assert.deepEqual(events,[])
})
test('负责人添加会长先核对人和群，取消、权限变化不写入，确认只传用户编号',async()=>{
  const calls=[]
  const {page,props,messages}=panel('ChairsPanel','appoint',{changeChair:async(...args)=>calls.push(args)},[],[false,true,true],
    {owner:true,name:'滨江读书会'},{storage:{showToast(){}}})
  const person={name:'陈珂',number:'P02',communityNumber:'S09'}
  page.appoint(person)
  await setImmediate()
  assert.match(messages[0].content,/滨江读书会[\s\S]*陈珂[\s\S]*会员编号 S09[\s\S]*平台用户编号 P02/)
  page.appoint(person)
  props.owner=false
  await setImmediate()
  page.appoint(person)
  assert.equal(messages.length,2)
  assert.deepEqual(calls,[])
  props.owner=true
  page.appoint(person)
  await setImmediate()
  assert.deepEqual(calls,[['group-a',{action:'appoint',number:'P02'}]])
})
const catalog=[
  {key:'members.list',group:'会员',preset:true,sensitive:false,label:'名单'},
  {key:'members.actions',group:'会员',preset:false,sensitive:false,label:'活跃明细'},
  {key:'members.contact',group:'会员',preset:false,sensitive:true,label:'联系方式'},
]
async function editor(answers=[]) {
  const calls=[]
  const {page,messages}=panel('DelegatePanel','edit,select,batch,toggle,save,checked,error,target',{
    delegates:async()=>({catalog,items:[],hasMore:false}),
    changeDelegate:async (group,input)=>{calls.push([group,input]);throw new Error('授权已过期')},
  },[],answers)
  await vue.nextTick()
  page.edit(sample)
  return {page,messages,calls}
}
test('新增零权限助理与清空旧权限文案不同，确认前可按模块核对敏感项',async()=>{
  const {page,messages}=panel('DelegatePanel','edit,groups,toggle,save',{
    delegates:async()=>({catalog,items:[],hasMore:false}),
  },[],[false,false],{name:'滨江读书会'})
  await vue.nextTick()
  page.edit({...sample,communityNumber:'S02'})
  await page.save('appoint')
  assert.match(messages[0].content,/滨江读书会.*会员编号 S02[\s\S]*助理管理员.*暂不授予管理权限/)
  page.edit({...sample,revision:'saved',permissions:['members.contact']})
  assert.equal(page.groups.value[0].summary,'联系方式（敏感）')
  page.toggle('members.contact')
  await page.save('edit')
  assert.match(messages[1].content,/清空原有管理权限/)
})
test('权限变更记录按北京时间显示至分钟，不展示接口原始 UTC 时间',()=>{
  const file=readFileSync(new URL('../src/pages/community/DelegatePanel.vue',import.meta.url),'utf8')
  assert.match(file,/import \{ dateTime \} from '@\/services\/presentation'/)
  assert.match(file,/\{\{\s*dateTime\(event\.time\)\s*\}\} · 操作人/)
  const source=readFileSync(new URL('../src/services/presentation.ts',import.meta.url),'utf8')
  const presentation={}
  new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(presentation)
  assert.equal(presentation.dateTime('2026-12-25T03:20:32.640Z'),'2026.12.25 11:20')
  assert.equal(presentation.dateTime('2026-12-31T16:02:59.999Z'),'2027.01.01 00:02')
})
test('operator defaults apply once, regular toggles preserve sensitive choices and switching to assistant resets',async()=>{
  const {page}=await editor()
  page.select('operator')
  assert.deepEqual(page.checked.value,['members.list'])
  page.batch('会员',true)
  assert.deepEqual(page.checked.value,['members.list','members.actions'])
  page.toggle('members.contact')
  page.batch('会员',false)
  assert.deepEqual(page.checked.value,['members.contact'])
  page.select('assistant')
  assert.deepEqual(page.checked.value,[])
  page.edit({...sample,role:'operator',revision:'saved',permissions:['members.actions']})
  assert.deepEqual(page.checked.value,['members.actions'])
})
test('sensitive confirmation cancel prevents write, conflicts preserve the editor and only new keys are confirmed',async()=>{
  const {page,messages,calls}=await editor([true,false,true,true])
  page.toggle('members.contact')
  await page.save('appoint')
  assert.equal(calls.length,0)
  assert.match(messages[1].content,/联系方式/)
  await page.save('appoint')
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0][1].confirmed,['members.contact'])
  assert.match(page.error.value,/已过期/)
  assert.equal(page.target.value.number,sample.number)
  assert.deepEqual(page.checked.value,['members.contact'])
})
test('work menu separates view, audit and export and ignores late results after a switch',async()=>{
  let release
  const opened=[]
  const {page,dispose}=panel('WorkPanel','menu,choose,rows',{
    officeWork:()=>new Promise(resolve=>{release=resolve}),
  },['activity.stats','activity.export','fees.review'],[],{},{emit:(...args)=>opened.push(args)})
  assert.deepEqual(page.menu.value.flatMap(group=>group.links.map(link=>link.key)),['activity.stats','fees.review'])
  page.choose('fees.review')
  assert.deepEqual(opened,[['review','fees.review']])
  page.choose('activity.stats')
  dispose()
  release({items:[{id:'old',cells:['private']}],columns:['name'],hasMore:false})
  await vue.nextTick()
  assert.deepEqual(page.rows.value,[])
})
test('switching communities while confirmation is pending cancels the operation',async()=>{
  const calls=[]
  const {page,dispose}=panel('WorkPanel','start,submit',{officeAct:async()=>calls.push('submitted')},['members.register'],[true])
  await page.start({id:'member',cells:['test'],action:'register'})
  const task=page.submit()
  dispose()
  await task
  assert.deepEqual(calls,[])
})

test('management shortcuts expose only actionable work and stay within the selected module', () => {
  assert.deepEqual(workMenu.workMenu(['members.join','members.title','activity.roster','fees.export','circle.review'])
    .map(entry=>entry.area), ['会员','活动','商友圈'])
  assert.deepEqual(workMenu.workMenu(['members.contact','activity.answers']), [])
  const {page}=panel('WorkPanel','menu',{},['members.remove','fees.review','activity.roster'],[],{area:'会费'})
  assert.deepEqual(page.menu.value.flatMap(group=>group.links.map(link=>link.key)),['fees.review'])
})

test('chair defaults to month, opens seven authorized topics, preserves period on analysis and resets on ops',async()=>{
  const calls=[]
  const scrolls=[]
  const {page}=panel('BoardPanel','tabs,topics,period,area,move,load,main,switchBoard,changePeriod,range,alerts',{
    board:async (group,input)=>{
      calls.push({group,input})
      return {range:'2024-12-29 至 2025-01-04',current:[{label:'剩余名额',value:'0',area:'service'},
        {label:'请续费',value:'查看订阅',area:'service'}],metrics:[],charts:[],details:[]}
    }
  },['board.entry','board.summary','board.tasks','members.stats','members.active','members.rank','activity.stats','circle.stats','fees.ledger'],[],{chair:true},{scroll:options=>scrolls.push(options)})
  assert.equal(page.period.value,'month')
  assert.equal(page.main.value,true)
  assert.deepEqual(page.topics.value.map(t=>t.key),['growth','rank','active','activity','circle','fees','service'])
  await page.load()
  assert.equal(page.range.value,'2024/12/29 – 2025/01/04')
  assert.deepEqual(page.alerts.value.map(item=>item.label),['请续费'])
  page.changePeriod('last')
  page.move('active')
  assert.equal(scrolls.at(-1)?.scrollTop,0)
  assert.equal(calls.at(-1).input.period,'last')
  assert.equal(calls.at(-1).input.area,'active')
  page.switchBoard('ops')
  assert.equal(calls.at(-1).input.period,'week')
  assert.equal(calls.at(-1).input.board,'ops')
  assert.equal(page.main.value,false)
  const count=calls.length
  page.move('service')
  page.move('rank')
  assert.equal(calls.length,count)
  assert.equal(page.area.value,'overview')
})

test('overview keeps cents, current capacity and active days distinct from missing data',()=>{
  const view={
    current:[{label:'社群成员',value:'16'},{label:'正式在册',value:'8'},
      {label:'剩余名额',value:'0',area:'service'},{label:'名额上限',value:'8',area:'service'},
      {label:'请续费',value:'查看订阅',area:'service'}],
    metrics:[{label:'活跃会员',value:'0'},{label:'发布场次',value:'—'},{label:'已核对实收（元）',value:'123456.03'}],
    charts:[{label:'首次加入',points:[]},{label:'活跃会员',points:[{label:'2026-01-01',value:0}]}],
  }
  const {page,props}=panel('ChairOverview','metrics,registered,members,remaining,capacity,graph',{},[],[],{view})
  assert.deepEqual(page.metrics.value.map(item=>item.value),['0','—','¥123,456.03'])
  assert.deepEqual([page.members.value,page.registered.value,page.capacity.value,page.remaining.value],['16','8','8','0'])
  assert.equal(page.graph.value.ticks[0].date,'01/01')
  assert.equal(page.graph.value.ticks[0].value,0)
  props.view.charts[1].points=Array.from({length:23},(_,i)=>({label:'2026-01-'+String(i+1).padStart(2,'0'),value:i}))
  assert.equal(page.graph.value.segments.length,22)
  assert.equal(page.graph.value.ticks.length,5)
  assert.equal(page.graph.value.ticks.at(-1).date,'01/23')
  props.view.charts=[]
  props.view.metrics[2].value='0.00'
  assert.equal(page.graph.value,undefined)
  assert.equal(page.metrics.value[2].value,'¥0')
  props.view.metrics=[]
  assert.deepEqual(page.metrics.value.map(item=>item.value),['—','—','—'])
})

function office(api,options={},runtime={}) {
  api.communityAccess ??= async()=>({ canViewRoster:false, canRecognizeMembers:false })
  const source=readFileSync(new URL('../src/pages/community/manage.vue',import.meta.url),'utf8')
  const script=source.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code=ts.transpileModule(script+'\nexport {load,selected,section,menu,pick,switchGroup,hide,checking,checkRights,choosing,ready,personal,rows,changed,notice,password,repeat,save,error,needLogin,onPickImage,roster,canOpenRoster,showRoster,loadRoster}',{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText
  const session=vue.reactive({epoch:1}), page={}, titles=[], paths=[], provided={}, lifecycle={}, destinations=[], messages=[]
  const timers={setInterval:fn=>(lifecycle.poll=fn),clearInterval:()=>{lifecycle.poll=undefined}}
  const deps={
    vue:{...vue,provide:(key,value)=>{provided[key]=value}},'./work-menu':workMenu,'@/stores/session':{useSessionStore:()=>session},
    '@/services/navigation':{
      routes:{communityManagement:'/pages/community/manage',communityMembers:'/pages/community/members'},
      requireProfile:async path=>{paths.push(path);return true},navigate:path=>destinations.push(path),
    },
    '@/services/api':{api,errorMessage:e=>e.message},
    '@dcloudio/uni-app':{onLoad:fn=>fn(options),onShow:fn=>{lifecycle.show=fn},onHide:fn=>{lifecycle.hide=fn},
      onUnload:fn=>{lifecycle.unload=fn},onPullDownRefresh(){},onReachBottom(){}},
  }
  new Function('exports','require','uni','globalThis',code)(page,key=>deps[key],{
    ...runtime,pageScrollTo(){},setNavigationBarTitle:({title})=>titles.push(title),showToast:({title})=>messages.push(title),
  },timers)
  return {page,session,titles,paths,provided,lifecycle,destinations,messages}
}
const officeSummary=(id,permissions=['board.entry','board.summary'])=>({
  communityId:id,name:'社群'+id,permissions,registered:false,joined:true,owner:false,role:'operator',revision:'a',operatingMode:'private',
})
test('服务状态改变不需要权限版本变化，返回时不沿用旧限制',async()=>{
  const current=officeSummary('A')
  const restricted={...current,restriction:{status:'保留期',cause:'整体退订',until:'2027-01-10'}}
  let state=current
  const api={offices:async()=>({items:[state],hasMore:false}),officeAccess:async()=>state}
  const h=office(api,{group:'A'})
  await h.lifecycle.show()
  assert.equal(h.page.selected.value.restriction,undefined)
  state=restricted
  await h.page.checkRights()
  assert.deepEqual(h.page.selected.value.restriction,restricted.restriction)
  assert.match(h.page.changed.value,/服务状态/)
  state=current
  await h.page.pick(h.page.rows.value[0])
  assert.equal(h.page.selected.value.restriction,undefined)
  assert.equal(workMenu.canOpenPanel('plan','','',restricted),false)
  assert.equal(workMenu.canOpenPanel('plan','','',{...restricted,role:'chair'}),true)
  h.lifecycle.unload()
})

test('保留期与归档提示只为有订阅入口的会长显示办理操作，切换社群时不残留',()=>{
  const restriction={status:'保留期',cause:'试用结束',until:'2027-04-16'}
  const {page,props}=panel('ServiceNotice','restriction,archived,canManage',{},[],[],{
    row:{role:'chair',permissions:['board.entry'],restriction},
  })
  assert.deepEqual(page.restriction.value,restriction)
  assert.equal(page.archived.value,false)
  assert.equal(page.canManage.value,true)
  props.row.permissions=[]
  assert.equal(page.canManage.value,false)
  for(const role of ['operator','assistant']) {
    props.row={role,permissions:['board.entry'],restriction}
    assert.equal(page.canManage.value,false)
  }
  props.row={role:'chair',permissions:['board.entry'],restriction:{...restriction,status:'已归档'}}
  assert.equal(page.archived.value,true)
  props.row={role:'operator',permissions:['board.entry']}
  assert.equal(page.restriction.value,undefined)
  assert.equal(page.archived.value,false)
})

test('保留期直达编辑页不打开写入表单，职务历史和会员详情仍可读',()=>{
  const restriction={status:'保留期',cause:'整体退订',until:'2027-04-16'}
  const {page,props}=panel('OfficeContent','readOnly,unavailable,blockedEdit',{},[],[],{
    row:{permissions:['members.title'],restriction},panel:'batch',
  })
  for (const [path,blocked] of [['batch',true],['edit',true],['titles',false],['person',false]]) {
    props.panel=path
    assert.equal(page.readOnly.value,true)
    assert.equal(page.blockedEdit.value,blocked)
    assert.equal(page.unavailable.value,false)
  }
  props.row.restriction.status='已归档'
  assert.equal(page.unavailable.value,true)
  props.panel='plan'
  assert.equal(page.unavailable.value,false)
  props.panel='edit'
  props.row.restriction=undefined
  assert.equal(page.readOnly.value,false)
  assert.equal(page.blockedEdit.value,false)
})

test('保留期管理员仍可核对授权，选角色、勾选、全选、清空和解除均不生效',async()=>{
  const changes=[]
  const {page,messages,dispose}=panel('DelegatePanel','role,checked,edit,select,toggle,batch,save',{
    delegates:async()=>({catalog,items:[],hasMore:false}),
    changeDelegate:async(...args)=>changes.push(args),
  },[],[],{readOnly:true})
  await vue.nextTick()
  page.edit({...sample,role:'operator',revision:'granted',permissions:['members.list']})
  page.select('assistant')
  page.toggle('members.contact')
  page.batch('会员',true)
  page.batch('会员',false)
  for(const action of ['edit','clear','remove']) await page.save(action)
  assert.equal(page.role.value,'operator')
  assert.deepEqual(page.checked.value,['members.list'])
  assert.deepEqual([changes,messages],[[],[]])
  dispose()
})

test('保留期保留凭证和名单查询，禁止审核、设置会费和处置内容',async()=>{
  const requests=[]
  const {page,messages,dispose}=panel('WorkPanel','start,submit,saveFee,pickImage,target,proof',{
    officeAct:async()=>requests.push('act'),officeFee:async()=>requests.push('fee'),
    officeProof:async()=>{requests.push('proof');return {image:'receipt'}},
  },['circle.moderate','fees.review','fees.settings'],[true],{readOnly:true})
  await page.start({id:'post',cells:['帖子'],action:'removePost'})
  assert.equal(page.target.value,undefined)
  await page.start({id:'payment',cells:['王女士'],action:'paid'})
  assert.equal(page.proof.value,'receipt')
  await page.submit()
  await page.saveFee()
  await page.pickImage()
  assert.deepEqual(requests,['proof'])
  assert.deepEqual(messages,[])
  dispose()
})

test('保留期只读运营设置时保留未提交草稿，不触发恢复确认',async()=>{
  const calls=[]
  const original={version:1,mode:'private',join:'default',invite:'default',circleName:''}
  const {page,messages,dispose}=panel('PolicyPanel','load,form,save',{
    policy:async()=>({...original}),savePolicy:async()=>calls.push('save'),
  },[],[],{readOnly:true},{session:{member:{id:'owner'}},storage:{
    getStorageSync(){calls.push('read');return JSON.stringify({...original,join:'review'})},
    setStorageSync(){calls.push('write')},removeStorageSync(){calls.push('clear')},
  }})
  await page.load()
  await page.save()
  assert.deepEqual(page.form.value,original)
  assert.deepEqual(calls,[])
  assert.deepEqual(messages,[])
  dispose()
})
test('看板审核返回仅恢复本页选择，按最新权限和原周期重新取数',async()=>{
  const row={...officeSummary('A',['board.entry','board.summary','board.tasks','members.join','members.free','fees.review']),role:'chair'}
  const calls=[],events=[]
  const api={
    offices:async()=>({items:[row],hasMore:false}),
    board:async(group,input)=>{calls.push(input);return {updated:'2026-03-12 10:00',tasks:[{count:calls.length}]}},
  }
  const h=office(api,{panel:'board',group:'A'})
  const mount=()=>panel('BoardPanel','switchBoard,move,handleTask,load,view,changePeriod,from,to,comparing',
    api,row.permissions,[],{group:'A',chair:true},{provided:h.provided,emit:(...event)=>events.push(event)})
  await h.lifecycle.show()
  let screen=mount()
  screen.page.switchBoard('ops')
  for(const [key,area,period] of [['members.join','overview','week'],['members.free','tasks','custom'],['fees.review','overview','month']]){
    if(area==='tasks'){
      screen.page.move('tasks')
      screen.page.changePeriod('custom')
      screen.page.from.value='2026-03-01'
      screen.page.to.value='2026-03-12'
      await screen.page.load()
    }
    if(key==='fees.review'){screen.page.switchBoard('chair');screen.page.comparing.value=true}
    screen.page.handleTask(key)
    assert.deepEqual(events.at(-1),['review',key])
    h.lifecycle.hide()
    screen.dispose()
    assert.equal(h.page.selected.value,undefined)
    await h.lifecycle.show()
    screen=mount()
    assert.equal(screen.page.view.value,undefined)
    await screen.page.load()
    const params=calls.at(-1)
    assert.deepEqual([params.board,params.area,params.period],[key==='fees.review'?'chair':'ops',area,period])
    if(period==='custom') assert.deepEqual([params.from,params.to],['2026-03-01','2026-03-12'])
    assert.equal(screen.page.comparing.value,key==='fees.review')
    assert.equal(screen.page.view.value.tasks[0].count,calls.length)
    assert.equal(h.provided.officeBoardReturn.value,undefined)
  }
  screen.dispose()
  h.lifecycle.unload()
})
test('看板选择不跨账号、社群、角色或授权范围恢复',async()=>{
  for(const change of ['account','group','role','revision','permissions','removed']){
    const row={...officeSummary('A',['board.entry','board.summary','board.tasks','members.join']),role:'chair'}
    const api={offices:async()=>({items:[row],hasMore:false}),board:async()=>({})}
    const h=office(api,{panel:'board',group:'A'})
    await h.lifecycle.show()
    const screen=panel('BoardPanel','switchBoard,move,handleTask',api,row.permissions,[],{group:'A',chair:true},h)
    screen.page.switchBoard('ops')
    screen.page.move('tasks')
    screen.page.handleTask('members.join')
    assert.ok(h.provided.officeBoardReturn.value)
    h.lifecycle.hide()
    screen.dispose()
    if(change==='account') h.session.epoch++
    if(change==='role') row.role='operator'
    if(change==='revision') row.revision='b'
    if(change==='permissions') row.permissions=row.permissions.filter(p=>p!=='board.tasks')
    if(change==='removed') api.offices=async()=>({items:[],hasMore:false})
    await h.lifecycle.show()
    if(change==='group'){
      const other=panel('BoardPanel','board,period,area',api,row.permissions,[],{group:'B',chair:true},h)
      assert.deepEqual([other.page.board.value,other.page.period.value,other.page.area.value],['chair','month','overview'])
      other.dispose()
    }
    assert.equal(h.provided.officeBoardReturn.value,undefined,change)
    h.lifecycle.unload()
  }
})
test('从切换页返回按新社群重查权限，取消或过期选择不影响当前管理社群',async()=>{
  const a=officeSummary('A'), b=officeSummary('B',['members.title'])
  const api={offices:async()=>({items:[a,b],hasMore:false}),officeAccess:async()=>b}
  const listeners=new Map()
  let options,back=0
  const runtime={
    $once:(event,fn)=>listeners.set(event,fn),$off:event=>listeners.delete(event),
    $emit:(event,value)=>{listeners.get(event)?.(value);listeners.delete(event)},
    navigateTo:({url})=>{options=Object.fromEntries(new URL(url,'https://example.test').searchParams)},
    navigateBack:()=>{back++},
  }
  const home=office(api,{},runtime)
  await home.lifecycle.show()
  home.page.switchGroup()
  home.lifecycle.hide()
  assert.equal(options.panel,'switch')
  const picker=office(api,options,runtime)
  await picker.lifecycle.show()
  await picker.page.pick(picker.page.rows.value[1])
  assert.equal(back,1)
  picker.lifecycle.unload()
  await home.lifecycle.show()
  assert.equal(home.page.selected.value.communityId,'B')
  assert.equal(home.titles.at(-1),'调整会员职务')
  home.page.switchGroup()
  home.lifecycle.hide()
  await home.lifecycle.show()
  assert.equal(listeners.size,0)
  runtime.$emit('office-switch:'+options.picker,'A')
  await home.page.load()
  assert.equal(home.page.selected.value.communityId,'B')
})
test('只有学加名单授权也能进入原会员管理，查看与认定不混用，点击时撤权不跳转',async()=>{
  let access={canViewRoster:true,canRecognizeMembers:false}
  const {page,lifecycle,destinations,messages}=office({
    offices:async()=>({items:[],hasMore:false}),
    communityAccess:async()=>access,
  })
  await lifecycle.show()
  assert.equal(page.showRoster.value,true)
  assert.equal(page.roster.value,'view')
  assert.equal(page.selected.value,undefined)
  assert.deepEqual(page.menu.value,[])
  await page.loadRoster(true)
  assert.deepEqual(destinations,['/pages/community/members'])
  lifecycle.hide()
  assert.equal(page.showRoster.value,false)
  access={canViewRoster:true,canRecognizeMembers:true}
  await lifecycle.show()
  assert.equal(page.roster.value,'manage')
  access={canViewRoster:false,canRecognizeMembers:false}
  await page.loadRoster(true)
  assert.equal(page.showRoster.value,false)
  assert.match(messages[0],/已无权/)
  assert.equal(destinations.length,1)
})

test('管理其他社群时学加名单只在切换页出现，不把认定权限授予当前社群',async()=>{
  const a=officeSummary('A',['members.list']), b=officeSummary('B',['activity.stats'])
  let allow=true
  const {page,lifecycle,destinations}=office({
    offices:async()=>({items:[a,b],hasMore:false}),officeAccess:async()=>b,
    communityAccess:async()=>({canViewRoster:allow,canRecognizeMembers:allow}),
  })
  await lifecycle.show()
  assert.equal(page.canOpenRoster.value,true)
  assert.equal(page.showRoster.value,false)
  assert.deepEqual(page.menu.value.flatMap(item=>item.links.map(tab=>tab.key)),['members.list'])
  await page.loadRoster(true)
  assert.deepEqual(destinations,[])
  page.choosing.value=true
  assert.equal(page.showRoster.value,true)
  await page.loadRoster(true)
  assert.deepEqual(destinations,['/pages/community/members'])
  assert.equal(page.selected.value.communityId,'A')
  allow=false
  await page.pick(page.rows.value[1])
  assert.equal(page.selected.value.communityId,'B')
  page.choosing.value=true
  assert.equal(page.showRoster.value,false)
})

test('学加和其他社群的授权独立加载，单个接口失败时另一条路径仍可使用',async()=>{
  let offline=true
  const {page,lifecycle,destinations}=office({
    offices:async()=>{
      if(!offline) throw new Error('office offline')
      return {items:[officeSummary('A')],hasMore:false}
    },
    communityAccess:async()=>{
      if(offline) throw new Error('roster offline')
      return {canViewRoster:true,canRecognizeMembers:false}
    },
  })
  await lifecycle.show()
  assert.equal(page.selected.value.communityId,'A')
  assert.equal(page.roster.value,'error')
  assert.equal(page.error.value,'')
  page.choosing.value=true
  assert.equal(page.showRoster.value,true)
  offline=false
  await page.loadRoster()
  assert.equal(page.roster.value,'view')
  lifecycle.hide()
  await lifecycle.show()
  assert.equal(page.error.value,'office offline')
  assert.equal(page.showRoster.value,true)
  await page.loadRoster(true)
  assert.deepEqual(destinations,['/pages/community/members'])
})

test('学加入口在离页、换号或切换社群后丢弃迟到授权，不重复跳转',async()=>{
  for(const change of ['hide','account','switch']) {
    let resolve,reads=0
    const granted={canViewRoster:true,canRecognizeMembers:true}
    const {page,session,lifecycle,destinations}=office({
      offices:async()=>({items:[officeSummary('A')],hasMore:false}),
      officeAccess:async()=>officeSummary('A'),
      communityAccess:async()=>++reads===1?granted:reads===2?new Promise(done=>{resolve=done}):{canViewRoster:false},
    })
    await lifecycle.show()
    page.choosing.value=true
    const pending=page.loadRoster(true)
    await page.loadRoster(true)
    assert.equal(reads,2)
    if(change==='account') session.epoch++
    else if(change==='switch') await page.pick(page.rows.value[0])
    else lifecycle.hide()
    resolve(granted)
    await pending
    assert.equal(page.canOpenRoster.value,false)
    assert.deepEqual(destinations,[])
  }
})

test('management return follows the previous group beyond page one and never reuses a revoked selection',async()=>{
  let visible=true
  const calls=[]
  const original=officeSummary('B',['fees.review'])
  const {page}=office({
    offices:async offset=>{
      calls.push(offset)
      return offset ? {items:visible?[original]:[],hasMore:false} : {items:[officeSummary('A')],hasMore:true}
    },
    officeAccess:async()=>original,
  })
  await page.load()
  assert.equal(page.selected.value.communityId,'A')
  page.choosing.value=true
  await page.load(true)
  await page.pick(page.rows.value[1])
  assert.equal(page.section.value,'会费')
  page.hide()
  await page.load()
  assert.deepEqual(calls,[0,1,0,1])
  assert.equal(page.selected.value.communityId,'B')
  visible=false
  await page.load()
  assert.equal(page.selected.value,undefined)
  assert.equal(page.choosing.value,true)
  assert.match(page.changed.value,/重新选择/)
})

test('partial and full permission changes stop the old module, account changes discard pending selection',async()=>{
  let summary=officeSummary('A')
  let resolve
  const {page,session}=office({
    offices:async()=>({items:[summary],hasMore:false}),
    officeAccess:async id=>id==='A'?summary:new Promise(done=>{resolve=done}),
  })
  await page.load()
  summary={...summary,revision:'b',permissions:['activity.roster']}
  await page.checkRights()
  assert.equal(page.section.value,'活动')
  summary={...summary,revision:'c',permissions:[]}
  await page.checkRights()
  assert.deepEqual(page.menu.value,[])
  assert.equal(page.section.value,'')
  const switching=page.pick(officeSummary('B'))
  assert.equal(page.selected.value,undefined)
  session.epoch++
  resolve(officeSummary('B'))
  await switching
  assert.equal(page.selected.value,undefined)
  assert.deepEqual(page.rows.value,[])
})

test('交接记录按本人读取，不需要管理员权限，也不能提交密码',async()=>{
  let queried=false
  const fail=async()=>{queried=true}
  const {page,paths,titles}=office({offices:fail,communityAccess:fail,officePassword:fail},{panel:'handover'})
  await page.load()
  assert.equal(page.personal.value,true)
  assert.equal(page.ready.value,true)
  assert.deepEqual(paths,['/pages/community/manage?panel=handover'])
  assert.deepEqual(titles,['负责人交接'])
  page.password.value=page.repeat.value='not submitted'
  await page.save()
  assert.equal(queried,false)
})

test('电脑端管理旧链接仍校验授权，普通会员、空授权、仅学加名单均不可进入',async()=>{
  for(const items of [[],[officeSummary('a',[])]]) {
    const {page,lifecycle}=office({offices:async()=>({items,hasMore:false}),
      communityAccess:async()=>({canViewRoster:true,canRecognizeMembers:true})},{panel:'computer'})
    await lifecycle.show()
    assert.equal(page.ready.value,false)
    assert.match(page.error.value,/没有社群管理权限/)
    assert.equal(page.showRoster.value,false)
  }
})

test('有管理权限时兼容电脑端旧链接，离开页清除密码',async()=>{
  const {page,paths,titles,lifecycle}=office({
    offices:async()=>({items:[officeSummary('A',['members.title'])],hasMore:false}),
  },{panel:'computer'})
  await lifecycle.show()
  assert.equal(page.ready.value,true)
  assert.deepEqual(paths,['/pages/community/manage?panel=computer'])
  assert.deepEqual(titles,['电脑端管理'])
  page.password.value='mismatch'
  await page.save()
  assert.match(page.notice.value,/相同/)
  page.hide()
  assert.equal(page.password.value,'')
})

test('电脑端管理按路径指定社群复核，撤权后不改密码也不跳到其他社群',async()=>{
  let granted=true,writes=0
  const row=()=>officeSummary('B',granted?['members.list']:[])
  const {page,lifecycle,paths}=office({
    offices:async()=>({items:[officeSummary('A'),row()],hasMore:false}),
    officeAccess:async id=>{assert.equal(id,'B');return row()},
    officePassword:async()=>{writes++},
  },{panel:'computer',group:'B'})
  await lifecycle.show()
  assert.equal(page.selected.value.communityId,'B')
  assert.deepEqual(paths,['/pages/community/manage?panel=computer&group=B'])
  page.password.value=page.repeat.value='test input'
  await page.save()
  assert.equal(writes,1)
  assert.equal(page.password.value,'')
  page.password.value=page.repeat.value='another input'
  granted=false
  await page.save()
  assert.equal(writes,1)
  assert.equal(page.selected.value,undefined)
  assert.equal(page.ready.value,false)
  assert.equal(page.password.value,'')
})

test('a foreground 401 clears the workspace, offers sign-in and resumes permission checks on retry',async()=>{
  const original=officeSummary('A'), replacement=officeSummary('B')
  let expired=false
  const {page,session,paths,lifecycle}=office({
    offices:async()=>({items:[expired?replacement:original],hasMore:false}),
    officeAccess:async()=>{
      if(expired) return replacement
      expired=true
      session.epoch++
      throw Object.assign(new Error('过期'),{status:401})
    },
  })
  await lifecycle.show()
  await lifecycle.poll()
  assert.equal(page.needLogin.value,true)
  assert.match(page.error.value,/重新登录/)
  assert.equal(page.selected.value,undefined)
  assert.equal(page.ready.value,false)
  assert.equal(lifecycle.poll,undefined)
  await page.load()
  assert.equal(paths.length,2)
  assert.equal(page.ready.value,true)
  assert.equal(page.needLogin.value,false)
  assert.equal(page.selected.value.communityId,'B')
  assert.equal(await lifecycle.poll(),true)
})

async function pickProof({modal}={}) {
  const group={...officeSummary('group-a'),role:'chair'}
  let choose,reject,grant,loads=0
  const calls=[],picking=[]
  const {page,session,provided,lifecycle}=office({
    offices:async()=>{loads++;return {items:[group],hasMore:false}},
    officeAccess:()=>new Promise(resolve=>{grant=resolve}),
  })
  await lifecycle.show()
  const proof=panel('SubscriptionPanel','data,payer,settle,busy,error',{
    subscription:async (id,body)=>{calls.push({id,body});return {orders:[]}},
  },[],[true],{},{
    session,provided,modal,
    choose:()=>new Promise((resolve,fail)=>{choose=resolve;reject=fail}),
    emit:(name,value)=>{assert.equal(name,'picking');picking.push(value);page.onPickImage(value)},
  })
  proof.page.data.value={name:'社群 A',orders:[{quote:{id:'order'},state:'pending',channel:'bank',proofRevision:'v2'}]}
  proof.page.payer.value='付款单位'
  const task=proof.page.settle('proof','order')
  assert.deepEqual(picking,[true])
  lifecycle.hide()
  assert.equal(page.selected.value.communityId,group.communityId)
  return {page,session,lifecycle,proof,calls,task,picking,loads:()=>loads,choose,reject,grant:(revision='a')=>grant({...group,revision})}
}

test('the board forwards subscription picker events and waits for both the foreground and current grant',async()=>{
  const board=readFileSync(new URL('../src/pages/community/BoardPanel.vue',import.meta.url),'utf8')
  assert.match(board,/<SubscriptionPanel [^>]*@picking="emit\('picking',\$event\)"/)
  for(const callbackFirst of [true,false]) {
    const h=await pickProof()
    if(callbackFirst) h.choose('receipt')
    await vue.nextTick()
    assert.equal(h.proof.messages.length,0)
    const show=h.lifecycle.show()
    assert.equal(h.proof.messages.length,0)
    h.grant()
    await show
    if(!callbackFirst) h.choose('receipt')
    await h.task
    assert.equal(h.loads(),1)
    assert.deepEqual(h.picking,[true,false])
    assert.equal(h.proof.messages.length,1)
    assert.equal(h.calls.length,1)
    assert.equal(h.calls[0].id,'group-a')
    assert.equal(h.calls[0].body.id,'order')
    assert.equal(h.calls[0].body.proofRevision,'v2')
    assert.equal(h.calls[0].body.proof,'receipt')
  }
})

test('cancel before onShow preserves the subscription screen and releases the picker lock',async()=>{
  const h=await pickProof()
  h.reject(new Error('未选择凭证'))
  await h.task
  const show=h.lifecycle.show()
  h.grant()
  await show
  assert.equal(h.loads(),1)
  assert.deepEqual(h.picking,[true,false])
  assert.equal(h.proof.page.busy.value,false)
  assert.equal(h.proof.messages.length,0)
  assert.equal(h.calls.length,0)
  h.lifecycle.hide()
  assert.equal(h.page.selected.value,undefined)
})

test('unload, account switch and revoked permissions during picking cancel proof confirmation',async()=>{
  for(const cause of ['unload','account','grant']) {
    const h=await pickProof()
    h.choose('receipt')
    await vue.nextTick()
    if(cause==='unload') h.lifecycle.unload()
    if(cause==='account') h.session.epoch++
    if(cause==='grant') {
      const show=h.lifecycle.show()
      h.grant('revoked')
      await show
    }
    await h.task
    assert.equal(h.proof.messages.length,0)
    assert.equal(h.calls.length,0)
    assert.equal(h.proof.page.busy.value,false)
  }
})

test('a pending proof confirmation cannot submit after hide or account change',async()=>{
  for(const cause of ['hide','account']) {
    let confirm
    const h=await pickProof({modal:options=>{confirm=()=>options.success({confirm:true})}})
    const show=h.lifecycle.show()
    h.grant()
    await show
    h.choose('receipt')
    await vue.nextTick()
    assert.equal(h.proof.messages.length,1)
    if(cause==='hide') h.lifecycle.hide()
    else h.session.epoch++
    confirm()
    await h.task
    assert.equal(h.calls.length,0)
  }
})
