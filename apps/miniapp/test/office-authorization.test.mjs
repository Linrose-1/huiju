import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'

test('社群管理卡片不继承全局大面板高度，组件样式使用微信支持的选择器', () => {
  const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
  const office = name => source('pages/community/' + name)
  const components = ['AdmissionPanel', 'BoardPanel', 'ChairsPanel', 'DelegatePanel', 'PolicyPanel',
    'SubscriptionPanel', 'TitleAssignment', 'WorkPanel'].map(name => office(name + '.vue'))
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

function panel(name,variables,api,permissions=[],answers=[]) {
  const file=readFileSync(new URL('../src/pages/community/'+name+'.vue',import.meta.url),'utf8')
  const script=file.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code=ts.transpileModule(script+'\nexport { '+variables+' }',{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const props=vue.reactive({group:'group-a',bottom:0,permissions})
  let dispose
  const messages=[]
  const deps={'@/services/wechat/subscribe':{choosePaymentProof:async()=> 'chosen-image'},vue:{...vue,onMounted:()=>{},onUnmounted:fn=>{dispose=fn}},'@/services/api':{api,errorMessage:e=>e.message}}
  const page={}
  new Function('exports','require','defineProps','defineEmits','uni',code)(page,key=>deps[key],()=>props,()=>()=>{},
    {showModal:async options=>{messages.push(options);const result={confirm:answers.shift()};options.success?.(result);return result}})
  return {page,dispose,messages,props}
}

test('identity changes keep the main title first, exclude disabled entries and require consent',async()=>{
  const calls=[]
  const person={name:'李',number:'M1',memberId:'m',revision:8,titles:[{id:'a',name:'会员'}]}
  const {page,messages}=panel('TitleAssignment','show,start,select,save,options,rows,editing',{
    titleRoster:async()=>({items:[person],version:7,hasMore:false}),
    titleCatalog:async()=>({items:[{id:'b',name:'理事',active:true},{id:'c',name:'停用',active:false}],settings:{version:7},hasMore:false}),
    titleAssign:async (group,input)=>{calls.push([group,input])},
  },[],[false,true])
  page.show()
  await vue.nextTick()
  page.start(page.rows.value[0])
  await vue.nextTick()
  assert.deepEqual(page.options.value.map(row=>row.id),['b'])
  page.select(page.options.value[0],true)
  await page.save()
  assert.equal(calls.length,0)
  assert.equal(page.editing.value,true)
  assert.match(messages[0].content,/主要 理事、兼任 会员/)
  await page.save()
  assert.deepEqual(calls,[['group-a',{version:7,ids:['b','a'],targets:[{memberId:'m',revision:8}]}]])
  assert.equal(page.editing.value,false)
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
  const {page,dispose}=panel('WorkPanel','menu,choose,rows',{
    officeWork:()=>new Promise(resolve=>{release=resolve}),
  },['activity.stats','activity.export','fees.review'])
  assert.deepEqual(page.menu.value.flatMap(group=>group.links.map(link=>link.key)),['activity.stats','fees.review'])
  page.choose('fees.review')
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
