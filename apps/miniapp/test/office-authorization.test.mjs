import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL } from 'node:url'
import * as vue from 'vue'
import ts from 'typescript'

function panel(name,variables,api,permissions=[],answers=[]) {
  const file=readFileSync(new URL('../src/pages/community/'+name+'.vue',import.meta.url),'utf8')
  const script=file.match(/<script setup lang="ts">([\s\S]+?)<\/script>/)[1]
  const code=ts.transpileModule(script+'\nexport { '+variables+' }',{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText
  const props=vue.reactive({group:'group-a',bottom:0,permissions})
  let dispose
  const messages=[]
  const deps={vue:{...vue,onUnmounted:fn=>{dispose=fn}},'@/services/api':{api,errorMessage:e=>e.message}}
  const page={}
  new Function('exports','require','defineProps','defineEmits','uni',code)(page,key=>deps[key],()=>props,()=>()=>{},
    {showModal:async options=>{messages.push(options);return {confirm:answers.shift()}}})
  return {page,dispose,messages,props}
}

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
